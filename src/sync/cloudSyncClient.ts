import { db, type IMSDatabase } from '../data/db';
import type {
  Activity,
  ActivityEquipment,
  AuditLog,
  BaseEntity,
  Equipment,
  MediaAttachment,
  Subactivity,
  User,
  WorkOrder,
} from '../domain/types';

export interface SyncSnapshotDTO {
  users: Array<Omit<User, 'syncStatus'>>;
  equipment: Array<Omit<Equipment, 'syncStatus'>>;
  workOrders: Array<Omit<WorkOrder, 'syncStatus'>>;
  activities: Array<Omit<Activity, 'syncStatus'>>;
  subactivities: Array<Omit<Subactivity, 'syncStatus'>>;
  activityEquipment: Array<Omit<ActivityEquipment, 'syncStatus'>>;
  attachments: Array<Omit<MediaAttachment, 'syncStatus'>>;
  auditLogs: AuditLog[];
}

export interface CloudSyncSummary {
  pushedOperations: number;
  pulledRecords: number;
  syncedAt: string;
}

/**
 * Mescla registros remotos com locais de forma determinística (função pura para testes):
 * - Insere registros ausentes localmente
 * - Atualiza registros locais quando a versão remota é maior e o registro não possui edição local pendente
 * - Nunca sobrescreve um registro com alteração pendente na fila local
 */
export function selectRecordsToUpsertLocally<T extends { id: string; version: number }>(
  localRecords: readonly T[],
  remoteRecords: readonly T[],
  pendingRecordIds: ReadonlySet<string>
): T[] {
  const localById = new Map(localRecords.map((item) => [item.id, item]));
  const toUpsert: T[] = [];

  for (const remote of remoteRecords) {
    if (pendingRecordIds.has(remote.id)) {
      continue;
    }
    const local = localById.get(remote.id);
    if (!local || remote.version > local.version) {
      toUpsert.push(remote);
    }
  }

  return toUpsert;
}

function stripSyncStatus<T extends BaseEntity>(item: T): Omit<T, 'syncStatus'> {
  const { syncStatus: _ignored, ...rest } = item;
  return rest;
}

function withSyncedStatus<T extends Omit<BaseEntity, 'syncStatus'>>(
  item: T
): T & { syncStatus: 'synced' } {
  return {
    ...item,
    syncStatus: 'synced',
  };
}

export async function collectLocalSyncPayload(
  database: IMSDatabase = db
): Promise<SyncSnapshotDTO> {
  const [
    users,
    equipment,
    workOrders,
    activities,
    subactivities,
    activityEquipment,
    attachments,
    auditLogs,
  ] = await Promise.all([
    database.users.toArray(),
    database.equipment.toArray(),
    database.workOrders.toArray(),
    database.activities.toArray(),
    database.subactivities.toArray(),
    database.activityEquipment.toArray(),
    database.attachments.toArray(),
    database.auditLogs.toArray(),
  ]);

  return {
    users: users.map(stripSyncStatus),
    equipment: equipment.map(stripSyncStatus),
    workOrders: workOrders.map(stripSyncStatus),
    activities: activities.map(stripSyncStatus),
    subactivities: subactivities.map(stripSyncStatus),
    activityEquipment: activityEquipment.map(stripSyncStatus),
    attachments: attachments.map(stripSyncStatus),
    auditLogs,
  };
}

export async function mergeRemoteSnapshotLocally(
  snapshot: SyncSnapshotDTO,
  database: IMSDatabase = db
): Promise<number> {
  let mergedCount = 0;

  await database.transaction(
    'rw',
    [
      database.users,
      database.equipment,
      database.workOrders,
      database.activities,
      database.subactivities,
      database.activityEquipment,
      database.attachments,
      database.auditLogs,
      database.syncQueue,
    ],
    async () => {
      const pendingOps = await database.syncQueue.toArray();
      const pendingRecordIds = new Set(pendingOps.map((op) => op.recordId));

      const [
        localUsers,
        localEquipment,
        localWorkOrders,
        localActivities,
        localSubactivities,
        localLinks,
        localAttachments,
        localAudits,
      ] = await Promise.all([
        database.users.toArray(),
        database.equipment.toArray(),
        database.workOrders.toArray(),
        database.activities.toArray(),
        database.subactivities.toArray(),
        database.activityEquipment.toArray(),
        database.attachments.toArray(),
        database.auditLogs.toArray(),
      ]);

      const usersToPut = selectRecordsToUpsertLocally(
        localUsers,
        snapshot.users.map(withSyncedStatus) as User[],
        pendingRecordIds
      );
      const eqToPut = selectRecordsToUpsertLocally(
        localEquipment,
        snapshot.equipment.map(withSyncedStatus) as Equipment[],
        pendingRecordIds
      );
      const woToPut = selectRecordsToUpsertLocally(
        localWorkOrders,
        snapshot.workOrders.map(withSyncedStatus) as WorkOrder[],
        pendingRecordIds
      );
      const actToPut = selectRecordsToUpsertLocally(
        localActivities,
        snapshot.activities.map(withSyncedStatus) as Activity[],
        pendingRecordIds
      );
      const subToPut = selectRecordsToUpsertLocally(
        localSubactivities,
        snapshot.subactivities.map(withSyncedStatus) as Subactivity[],
        pendingRecordIds
      );
      const linkToPut = selectRecordsToUpsertLocally(
        localLinks,
        snapshot.activityEquipment.map(withSyncedStatus) as ActivityEquipment[],
        pendingRecordIds
      );
      const attToPut = selectRecordsToUpsertLocally(
        localAttachments,
        snapshot.attachments.map(withSyncedStatus) as MediaAttachment[],
        pendingRecordIds
      );

      const existingAuditIds = new Set(localAudits.map((l) => l.id));
      const newAudits = snapshot.auditLogs.filter((l) => !existingAuditIds.has(l.id));

      if (usersToPut.length > 0) await database.users.bulkPut(usersToPut);
      if (eqToPut.length > 0) await database.equipment.bulkPut(eqToPut);
      if (woToPut.length > 0) await database.workOrders.bulkPut(woToPut);
      if (actToPut.length > 0) await database.activities.bulkPut(actToPut);
      if (subToPut.length > 0) await database.subactivities.bulkPut(subToPut);
      if (linkToPut.length > 0) await database.activityEquipment.bulkPut(linkToPut);
      if (attToPut.length > 0) await database.attachments.bulkPut(attToPut);
      if (newAudits.length > 0) await database.auditLogs.bulkPut(newAudits);

      mergedCount =
        usersToPut.length +
        eqToPut.length +
        woToPut.length +
        actToPut.length +
        subToPut.length +
        linkToPut.length +
        attToPut.length +
        newAudits.length;
    }
  );

  return mergedCount;
}

/**
 * Executa sincronização bidirecional completa (Push de alterações locais + Pull da nuvem).
 */
export async function runFullCloudSync(
  getIdToken: () => Promise<string>,
  database: IMSDatabase = db
): Promise<CloudSyncSummary> {
  const token = await getIdToken();
  const headers: HeadersInit = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  // 1. Captura operações pendentes e snapshot atual do dispositivo
  const pendingBeforePush = await database.syncQueue.toArray();
  const pendingOpIds = pendingBeforePush.map((op) => op.operationId);
  const localPayload = await collectLocalSyncPayload(database);

  const hasLocalData =
    localPayload.users.length > 0 ||
    localPayload.equipment.length > 0 ||
    localPayload.workOrders.length > 0 ||
    localPayload.activities.length > 0 ||
    localPayload.attachments.length > 0 ||
    pendingOpIds.length > 0;

  let syncedAt = new Date().toISOString();

  if (hasLocalData) {
    const pushRes = await fetch('/api/sync/push', {
      method: 'POST',
      headers,
      body: JSON.stringify(localPayload),
    });
    if (!pushRes.ok) {
      const errBody = (await pushRes.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error || 'Falha ao enviar dados locais para a nuvem.');
    }
    const pushJson = (await pushRes.json()) as { syncedAt?: string };
    if (pushJson.syncedAt) syncedAt = pushJson.syncedAt;

    // Remove da fila somente as operações que já existiam antes do push
    if (pendingOpIds.length > 0) {
      await database.syncQueue.bulkDelete(pendingOpIds);
    }
  }

  // 2. Pull do snapshot mais recente da nuvem e mescla local segura
  const pullRes = await fetch('/api/sync/pull', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!pullRes.ok) {
    const errBody = (await pullRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || 'Falha ao buscar dados sincronizados da nuvem.');
  }
  const pullJson = (await pullRes.json()) as {
    snapshot: SyncSnapshotDTO;
    syncedAt?: string;
  };
  if (pullJson.syncedAt) syncedAt = pullJson.syncedAt;

  const pulledRecords = await mergeRemoteSnapshotLocally(pullJson.snapshot, database);

  return {
    pushedOperations: pendingOpIds.length,
    pulledRecords,
    syncedAt,
  };
}
