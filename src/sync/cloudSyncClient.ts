import { db, getOrCreateSettings, type IMSDatabase } from '../data/db';
import { getEntityTable } from '../data/commitChange';
import type { EntityType } from '../domain/enums';
import { canResolveSyncConflict, PermissionError } from '../domain/permissions';
import type {
  Activity,
  ActivityEquipment,
  ApprovalDecision,
  ApprovalInstance,
  ApprovalWorkflow,
  AuditLog,
  BaseEntity,
  CustomRole,
  Equipment,
  LocalSession,
  MediaAttachment,
  NotificationItem,
  Subactivity,
  SyncConflictRecord,
  Team,
  TeamMember,
  User,
  WorkOrder,
  WorkOrderEquipment,
} from '../domain/types';

export interface SyncSnapshotDTO {
  users: Array<Omit<User, 'syncStatus'>>;
  teams?: Array<Omit<Team, 'syncStatus'>>;
  teamMembers?: Array<Omit<TeamMember, 'syncStatus'>>;
  customRoles?: Array<Omit<CustomRole, 'syncStatus'>>;
  equipment: Array<Omit<Equipment, 'syncStatus'>>;
  workOrders: Array<Omit<WorkOrder, 'syncStatus'>>;
  workOrderEquipment?: Array<Omit<WorkOrderEquipment, 'syncStatus'>>;
  activities: Array<Omit<Activity, 'syncStatus'>>;
  subactivities: Array<Omit<Subactivity, 'syncStatus'>>;
  activityEquipment: Array<Omit<ActivityEquipment, 'syncStatus'>>;
  attachments: Array<Omit<MediaAttachment, 'syncStatus'>>;
  approvalWorkflows?: Array<Omit<ApprovalWorkflow, 'syncStatus'>>;
  approvalInstances?: Array<Omit<ApprovalInstance, 'syncStatus'>>;
  approvalDecisions?: ApprovalDecision[];
  notifications?: NotificationItem[];
  auditLogs: AuditLog[];
}

export interface CloudSyncSummary {
  pushedOperations: number;
  duplicateOperations: number;
  conflictsDetected: number;
  pulledRecords: number;
  syncedAt: string;
}

interface PushResponseDTO {
  syncedAt?: string;
  appliedOperationIds?: string[];
  duplicateOperationIds?: string[];
  conflicts?: Array<{
    operationId: string;
    entity: EntityType;
    recordId: string;
    localVersion: number;
    serverVersion: number;
    localPayload: string;
    serverPayload: string;
    reason: string;
  }>;
}

/**
 * Mescla registros remotos com locais de forma determinística (função pura para testes):
 * - Insere registros ausentes localmente
 * - Atualiza registros locais quando a versão remota é maior e o registro não possui edição local pendente
 * - Nunca sobrescreve um registro com alteração pendente ou em conflito na fila local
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
    teams,
    teamMembers,
    customRoles,
    equipment,
    workOrders,
    workOrderEquipment,
    activities,
    subactivities,
    activityEquipment,
    attachments,
    approvalWorkflows,
    approvalInstances,
    approvalDecisions,
    notifications,
    auditLogs,
  ] = await Promise.all([
    database.users.toArray(),
    database.teams.toArray(),
    database.teamMembers.toArray(),
    database.customRoles.toArray(),
    database.equipment.toArray(),
    database.workOrders.toArray(),
    database.workOrderEquipment.toArray(),
    database.activities.toArray(),
    database.subactivities.toArray(),
    database.activityEquipment.toArray(),
    database.attachments.toArray(),
    database.approvalWorkflows.toArray(),
    database.approvalInstances.toArray(),
    database.approvalDecisions.toArray(),
    database.notifications.toArray(),
    database.auditLogs.toArray(),
  ]);

  return {
    users: users.map(stripSyncStatus),
    teams: teams.map(stripSyncStatus),
    teamMembers: teamMembers.map(stripSyncStatus),
    customRoles: customRoles.map(stripSyncStatus),
    equipment: equipment.map(stripSyncStatus),
    workOrders: workOrders.map(stripSyncStatus),
    workOrderEquipment: workOrderEquipment.map(stripSyncStatus),
    activities: activities.map(stripSyncStatus),
    subactivities: subactivities.map(stripSyncStatus),
    activityEquipment: activityEquipment.map(stripSyncStatus),
    attachments: attachments.map(stripSyncStatus),
    approvalWorkflows: approvalWorkflows.map(stripSyncStatus),
    approvalInstances: approvalInstances.map(stripSyncStatus),
    approvalDecisions,
    notifications,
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
      database.teams,
      database.teamMembers,
      database.customRoles,
      database.equipment,
      database.workOrders,
      database.workOrderEquipment,
      database.activities,
      database.subactivities,
      database.activityEquipment,
      database.attachments,
      database.approvalWorkflows,
      database.approvalInstances,
      database.approvalDecisions,
      database.notifications,
      database.auditLogs,
      database.syncQueue,
    ],
    async () => {
      const pendingOps = await database.syncQueue
        .filter((op) => op.status !== 'synced')
        .toArray();
      const pendingRecordIds = new Set(pendingOps.map((op) => op.recordId));

      const [
        localUsers,
        localTeams,
        localTeamMembers,
        localCustomRoles,
        localEquipment,
        localWorkOrders,
        localWorkOrderEq,
        localActivities,
        localSubactivities,
        localLinks,
        localAttachments,
        localWorkflows,
        localInstances,
        localDecisions,
        localNotifications,
        localAudits,
      ] = await Promise.all([
        database.users.toArray(),
        database.teams.toArray(),
        database.teamMembers.toArray(),
        database.customRoles.toArray(),
        database.equipment.toArray(),
        database.workOrders.toArray(),
        database.workOrderEquipment.toArray(),
        database.activities.toArray(),
        database.subactivities.toArray(),
        database.activityEquipment.toArray(),
        database.attachments.toArray(),
        database.approvalWorkflows.toArray(),
        database.approvalInstances.toArray(),
        database.approvalDecisions.toArray(),
        database.notifications.toArray(),
        database.auditLogs.toArray(),
      ]);

      const usersToPut = selectRecordsToUpsertLocally(
        localUsers,
        snapshot.users.map(withSyncedStatus) as User[],
        pendingRecordIds
      );
      const teamsToPut = selectRecordsToUpsertLocally(
        localTeams,
        (snapshot.teams ?? []).map(withSyncedStatus) as Team[],
        pendingRecordIds
      );
      const teamMembersToPut = selectRecordsToUpsertLocally(
        localTeamMembers,
        (snapshot.teamMembers ?? []).map(withSyncedStatus) as TeamMember[],
        pendingRecordIds
      );
      const customRolesToPut = selectRecordsToUpsertLocally(
        localCustomRoles,
        (snapshot.customRoles ?? []).map(withSyncedStatus) as CustomRole[],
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
      const woEqToPut = selectRecordsToUpsertLocally(
        localWorkOrderEq,
        (snapshot.workOrderEquipment ?? []).map(withSyncedStatus) as WorkOrderEquipment[],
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
      const wfToPut = selectRecordsToUpsertLocally(
        localWorkflows,
        (snapshot.approvalWorkflows ?? []).map(withSyncedStatus) as ApprovalWorkflow[],
        pendingRecordIds
      );
      const instToPut = selectRecordsToUpsertLocally(
        localInstances,
        (snapshot.approvalInstances ?? []).map(withSyncedStatus) as ApprovalInstance[],
        pendingRecordIds
      );

      const existingDecisionIds = new Set(localDecisions.map((d) => d.id));
      const newDecisions = (snapshot.approvalDecisions ?? []).filter(
        (d) => !existingDecisionIds.has(d.id)
      );

      const existingNotifMap = new Map(localNotifications.map((n) => [n.id, n]));
      const notifsToPut: NotificationItem[] = [];
      for (const remoteNotif of snapshot.notifications ?? []) {
        const localNotif = existingNotifMap.get(remoteNotif.id);
        if (!localNotif || (!localNotif.readAt && remoteNotif.readAt)) {
          notifsToPut.push(remoteNotif);
        }
      }

      const existingAuditIds = new Set(localAudits.map((l) => l.id));
      const newAudits = snapshot.auditLogs.filter((l) => !existingAuditIds.has(l.id));

      if (usersToPut.length > 0) await database.users.bulkPut(usersToPut);
      if (teamsToPut.length > 0) await database.teams.bulkPut(teamsToPut);
      if (teamMembersToPut.length > 0) await database.teamMembers.bulkPut(teamMembersToPut);
      if (customRolesToPut.length > 0) await database.customRoles.bulkPut(customRolesToPut);
      if (eqToPut.length > 0) await database.equipment.bulkPut(eqToPut);
      if (woToPut.length > 0) await database.workOrders.bulkPut(woToPut);
      if (woEqToPut.length > 0) await database.workOrderEquipment.bulkPut(woEqToPut);
      if (actToPut.length > 0) await database.activities.bulkPut(actToPut);
      if (subToPut.length > 0) await database.subactivities.bulkPut(subToPut);
      if (linkToPut.length > 0) await database.activityEquipment.bulkPut(linkToPut);
      if (attToPut.length > 0) await database.attachments.bulkPut(attToPut);
      if (wfToPut.length > 0) await database.approvalWorkflows.bulkPut(wfToPut);
      if (instToPut.length > 0) await database.approvalInstances.bulkPut(instToPut);
      if (newDecisions.length > 0) await database.approvalDecisions.bulkPut(newDecisions);
      if (notifsToPut.length > 0) await database.notifications.bulkPut(notifsToPut);
      if (newAudits.length > 0) await database.auditLogs.bulkPut(newAudits);

      mergedCount =
        usersToPut.length +
        teamsToPut.length +
        teamMembersToPut.length +
        customRolesToPut.length +
        eqToPut.length +
        woToPut.length +
        woEqToPut.length +
        actToPut.length +
        subToPut.length +
        linkToPut.length +
        attToPut.length +
        wfToPut.length +
        instToPut.length +
        newDecisions.length +
        notifsToPut.length +
        newAudits.length;
    }
  );

  return mergedCount;
}

/**
 * Executa sincronização bidirecional completa com controle de estados na fila,
 * idempotência por operationId e detecção de conflitos entre dispositivos.
 */
export async function runFullCloudSync(
  getIdToken: () => Promise<string>,
  database: IMSDatabase = db,
  actorUserId?: string
): Promise<CloudSyncSummary> {
  const token = await getIdToken();
  const headers: HeadersInit = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  const attemptTimestamp = new Date().toISOString();

  // 1. Seleciona operações elegíveis (pendente ou falha) e marca como processing
  const queuedBeforePush = await database.syncQueue
    .filter((op) => op.status === 'pending' || op.status === 'failed')
    .toArray();
  const queuedOpIds = queuedBeforePush.map((op) => op.operationId);

  if (queuedBeforePush.length > 0) {
    await database.syncQueue.bulkPut(
      queuedBeforePush.map((op) => ({
        ...op,
        status: 'processing' as const,
        attempts: op.attempts + 1,
        lastAttemptAt: attemptTimestamp,
        lastError: null,
      }))
    );
  }

  const localPayload = await collectLocalSyncPayload(database);
  const hasLocalData =
    localPayload.users.length > 0 ||
    (localPayload.teams?.length ?? 0) > 0 ||
    localPayload.equipment.length > 0 ||
    localPayload.workOrders.length > 0 ||
    localPayload.activities.length > 0 ||
    localPayload.attachments.length > 0 ||
    queuedOpIds.length > 0;

  let syncedAt = attemptTimestamp;
  let pushedCount = 0;
  let duplicateCount = 0;
  let conflictsDetected = 0;

  if (hasLocalData) {
    try {
      const pushRes = await fetch('/api/sync/push', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...localPayload,
          actorUserId,
          operations: queuedBeforePush.map((op) => ({
            operationId: op.operationId,
            entity: op.entity,
            recordId: op.recordId,
            operation: op.operation,
            baseVersion: op.baseVersion,
            userId: op.userId,
            deviceId: op.deviceId,
            createdAt: op.createdAt,
          })),
        }),
      });

      if (!pushRes.ok) {
        const errBody = (await pushRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Falha ao enviar dados locais para a nuvem.');
      }

      const pushJson = (await pushRes.json()) as PushResponseDTO;
      if (pushJson.syncedAt) syncedAt = pushJson.syncedAt;

      const appliedSet = new Set(pushJson.appliedOperationIds ?? []);
      const duplicateSet = new Set(pushJson.duplicateOperationIds ?? []);
      const conflicts = pushJson.conflicts ?? [];
      const conflictByOpId = new Map(conflicts.map((c) => [c.operationId, c]));

      pushedCount = appliedSet.size;
      duplicateCount = duplicateSet.size;
      conflictsDetected = conflicts.length;

      await database.transaction(
        'rw',
        [database.syncQueue, database.syncConflicts, database.notifications],
        async () => {
          for (const op of queuedBeforePush) {
            const conflict = conflictByOpId.get(op.operationId);
            if (conflict) {
              await database.syncQueue.put({
                ...op,
                status: 'conflict',
                attempts: op.attempts + 1,
                lastAttemptAt: attemptTimestamp,
                lastError: conflict.reason,
              });
            } else if (appliedSet.has(op.operationId) || duplicateSet.has(op.operationId) || conflicts.length === 0) {
              await database.syncQueue.put({
                ...op,
                status: 'synced',
                attempts: op.attempts + 1,
                lastAttemptAt: attemptTimestamp,
                lastError: null,
              });
            }
          }

          for (const conflict of conflicts) {
            const existingConflict = await database.syncConflicts
              .where('operationId')
              .equals(conflict.operationId)
              .first();

            const conflictRecord: SyncConflictRecord = {
              id: existingConflict?.id ?? crypto.randomUUID(),
              operationId: conflict.operationId,
              entity: conflict.entity,
              recordId: conflict.recordId,
              localVersion: conflict.localVersion,
              serverVersion: conflict.serverVersion,
              localPayload: conflict.localPayload,
              serverPayload: conflict.serverPayload,
              reason: conflict.reason,
              detectedAt: syncedAt,
              status: 'open',
              resolvedBy: null,
              resolvedAt: null,
              justification: null,
            };
            await database.syncConflicts.put(conflictRecord);

            await database.notifications.put({
              id: crypto.randomUUID(),
              userId: '*',
              title: 'Conflito de sincronização detectado',
              message: `O registro ${conflict.recordId.slice(0, 8)} possui alteração concorrente (v${conflict.localVersion} local vs v${conflict.serverVersion} servidor).`,
              category: 'sync',
              severity: 'warning',
              entityType: conflict.entity,
              recordId: conflict.recordId,
              actionPath: '/sync',
              readAt: null,
              createdAt: syncedAt,
            });
          }
        }
      );
    } catch (error) {
      const errMsg =
        error instanceof Error ? error.message : 'Falha na comunicação com o servidor.';
      if (queuedBeforePush.length > 0) {
        await database.syncQueue.bulkPut(
          queuedBeforePush.map((op) => ({
            ...op,
            status: 'failed' as const,
            attempts: op.attempts + 1,
            lastAttemptAt: attemptTimestamp,
            lastError: errMsg,
          }))
        );
      }
      throw error;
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
    pushedOperations: pushedCount,
    duplicateOperations: duplicateCount,
    conflictsDetected,
    pulledRecords,
    syncedAt,
  };
}

export async function retryQueueOperation(
  operationId: string,
  database: IMSDatabase = db
): Promise<void> {
  const existing = await database.syncQueue.get(operationId);
  if (!existing) return;
  await database.syncQueue.put({
    ...existing,
    status: 'pending',
    lastError: null,
  });
}

export async function clearSyncedQueueHistory(database: IMSDatabase = db): Promise<number> {
  const synced = await database.syncQueue.where('status').equals('synced').toArray();
  if (synced.length === 0) return 0;
  await database.syncQueue.bulkDelete(synced.map((s) => s.operationId));
  return synced.length;
}

export interface ResolveSyncConflictInput {
  session: LocalSession;
  conflictId: string;
  resolution: 'keep_server' | 'keep_local';
  justification: string;
  getIdToken?: () => Promise<string>;
  database?: IMSDatabase;
}

/**
 * Resolve conflito de sincronização com validação de perfil (Administrador/Gestor),
 * justificativa obrigatória, auditoria completa e atualização opcional na nuvem.
 */
export async function resolveSyncConflict(
  input: ResolveSyncConflictInput
): Promise<SyncConflictRecord> {
  const database = input.database ?? db;
  if (!canResolveSyncConflict(input.session.role)) {
    throw new PermissionError(input.session.role, 'sync', 'edit');
  }

  const cleanJustification = input.justification.trim();
  if (cleanJustification.length < 5) {
    throw new Error('Informe uma justificativa com pelo menos 5 caracteres para resolver o conflito.');
  }

  const conflict = await database.syncConflicts.get(input.conflictId);
  if (!conflict) {
    throw new Error('Conflito de sincronização não encontrado.');
  }
  if (conflict.status === 'resolved') {
    throw new Error('Este conflito já foi resolvido anteriormente.');
  }

  const settings = await getOrCreateSettings(database);
  const nowIso = new Date().toISOString();

  const chosenRaw =
    input.resolution === 'keep_server'
      ? (JSON.parse(conflict.serverPayload) as BaseEntity)
      : (JSON.parse(conflict.localPayload) as BaseEntity);

  const nextVersion = Math.max(conflict.localVersion, conflict.serverVersion) + 1;
  const resolvedRecord: BaseEntity =
    input.resolution === 'keep_server'
      ? {
          ...chosenRaw,
          syncStatus: 'synced',
        }
      : {
          ...chosenRaw,
          version: nextVersion,
          updatedAt: nowIso,
          updatedBy: input.session.userId,
          deviceId: settings.deviceId,
          syncStatus: input.getIdToken ? 'synced' : 'pending',
        };

  if (input.getIdToken) {
    const token = await input.getIdToken();
    const { syncStatus: _omit, ...cleanForServer } = resolvedRecord;
    const response = await fetch('/api/sync/resolve-conflict', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        operationId: conflict.operationId,
        entity: conflict.entity,
        recordId: conflict.recordId,
        resolution: input.resolution,
        justification: cleanJustification,
        actorUserId: input.session.userId,
        deviceId: settings.deviceId,
        resolvedRecordJson:
          input.resolution === 'keep_local' ? JSON.stringify(cleanForServer) : undefined,
      }),
    });

    if (!response.ok) {
      const errBody = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error || 'Falha ao confirmar resolução do conflito na nuvem.');
    }
  }

  const updatedConflict: SyncConflictRecord = {
    ...conflict,
    status: 'resolved',
    resolution: input.resolution,
    resolvedBy: input.session.userId,
    resolvedAt: nowIso,
    justification: cleanJustification,
  };

  const entityTable = getEntityTable(database, conflict.entity);

  await database.transaction(
    'rw',
    [entityTable, database.syncConflicts, database.syncQueue, database.auditLogs],
    async () => {
      await entityTable.put(resolvedRecord as never);
      await database.syncConflicts.put(updatedConflict);

      const queueItem = await database.syncQueue.get(conflict.operationId);
      if (queueItem) {
        await database.syncQueue.put({
          ...queueItem,
          status: input.resolution === 'keep_local' && !input.getIdToken ? 'pending' : 'synced',
          baseVersion: conflict.serverVersion,
          payload: JSON.stringify(resolvedRecord),
          lastError: null,
          lastAttemptAt: nowIso,
        });
      }

      await database.auditLogs.add({
        id: crypto.randomUUID(),
        userId: input.session.userId,
        timestamp: nowIso,
        entity: conflict.entity,
        recordId: conflict.recordId,
        operation: 'update',
        before: conflict.serverPayload,
        after: JSON.stringify(resolvedRecord),
        justification: `Resolução de conflito (${input.resolution === 'keep_server' ? 'Versão do servidor' : 'Versão local'}): ${cleanJustification}`,
        origin: input.getIdToken ? 'cloud' : 'local',
        operationId: crypto.randomUUID(),
      });
    }
  );

  return updatedConflict;
}
