import type { Table } from 'dexie';
import type { AuditOperation, EntityType } from '../domain/enums';
import { sanitizeUserForAudit } from '../domain/rules';
import type {
  Activity,
  ActivityEquipment,
  ApprovalInstance,
  ApprovalWorkflow,
  AuditLog,
  BaseEntity,
  CustomRole,
  Equipment,
  MediaAttachment,
  Subactivity,
  SyncQueueItem,
  Team,
  TeamMember,
  User,
  WorkOrder,
  WorkOrderEquipment,
} from '../domain/types';
import { db, getOrCreateSettings, type IMSDatabase } from './db';

export type EntityRecordMap = {
  users: User;
  teams: Team;
  teamMembers: TeamMember;
  customRoles: CustomRole;
  equipment: Equipment;
  workOrders: WorkOrder;
  workOrderEquipment: WorkOrderEquipment;
  activities: Activity;
  subactivities: Subactivity;
  activityEquipment: ActivityEquipment;
  attachments: MediaAttachment;
  approvalWorkflows: ApprovalWorkflow;
  approvalInstances: ApprovalInstance;
};

export interface CommitChangeParams<E extends EntityType = EntityType> {
  entity: E;
  operation: AuditOperation;
  record: EntityRecordMap[E];
  before: EntityRecordMap[E] | null;
  userId: string;
  justification?: string | null;
}

export interface CommitChangeHooks {
  /** Executado dentro da mesma transação antes das gravações (ex.: validações ou contador sequencial). */
  beforeWriteInTx?: (database: IMSDatabase) => Promise<void>;
  /** Hook interno para testes de atomicidade (simulação de falha controlada). */
  onAfterRecordWrite?: () => void;
  onAfterAuditWrite?: () => void;
}

export interface CommitChangeResult<T extends BaseEntity = BaseEntity> {
  record: T;
  auditLog: AuditLog;
  syncQueueItem: SyncQueueItem;
}

export function getEntityTable<E extends EntityType>(
  database: IMSDatabase,
  entity: E
): Table<EntityRecordMap[E], string> {
  switch (entity) {
    case 'users':
      return database.users as unknown as Table<EntityRecordMap[E], string>;
    case 'teams':
      return database.teams as unknown as Table<EntityRecordMap[E], string>;
    case 'teamMembers':
      return database.teamMembers as unknown as Table<EntityRecordMap[E], string>;
    case 'customRoles':
      return database.customRoles as unknown as Table<EntityRecordMap[E], string>;
    case 'equipment':
      return database.equipment as unknown as Table<EntityRecordMap[E], string>;
    case 'workOrders':
      return database.workOrders as unknown as Table<EntityRecordMap[E], string>;
    case 'workOrderEquipment':
      return database.workOrderEquipment as unknown as Table<EntityRecordMap[E], string>;
    case 'activities':
      return database.activities as unknown as Table<EntityRecordMap[E], string>;
    case 'subactivities':
      return database.subactivities as unknown as Table<EntityRecordMap[E], string>;
    case 'activityEquipment':
      return database.activityEquipment as unknown as Table<EntityRecordMap[E], string>;
    case 'attachments':
      return database.attachments as unknown as Table<EntityRecordMap[E], string>;
    case 'approvalWorkflows':
      return database.approvalWorkflows as unknown as Table<EntityRecordMap[E], string>;
    case 'approvalInstances':
      return database.approvalInstances as unknown as Table<EntityRecordMap[E], string>;
  }
}

function sanitizeAttachmentForLog(att: MediaAttachment): Record<string, unknown> {
  const { dataUrl: _dataUrl, thumbnailUrl: _thumbUrl, ...meta } = att;
  return {
    ...meta,
    hasImageData: Boolean(_dataUrl),
  };
}

function serializeForAudit(entity: EntityType, value: BaseEntity | null): string | null {
  if (!value) return null;
  if (entity === 'users') {
    return JSON.stringify(sanitizeUserForAudit(value as User));
  }
  if (entity === 'attachments') {
    return JSON.stringify(sanitizeAttachmentForLog(value as MediaAttachment));
  }
  return JSON.stringify(value);
}

function serializeForQueue(entity: EntityType, value: BaseEntity): string {
  if (entity === 'users') {
    return JSON.stringify(sanitizeUserForAudit(value as User));
  }
  if (entity === 'attachments') {
    return JSON.stringify(sanitizeAttachmentForLog(value as MediaAttachment));
  }
  return JSON.stringify(value);
}

/**
 * Função única e atômica de escrita (Seção 4.2).
 * Em UMA ÚNICA transação Dexie grava:
 *  (a) o registro na store da entidade,
 *  (b) a entrada somente inserção em auditLogs,
 *  (c) a operação pendente em syncQueue.
 * Se qualquer etapa falhar, o Dexie reverte toda a transação e nada é gravado.
 */
export async function commitChange<E extends EntityType>(
  params: CommitChangeParams<E>,
  database: IMSDatabase = db,
  hooks?: CommitChangeHooks
): Promise<CommitChangeResult<EntityRecordMap[E]>> {
  const results = await commitChangeBatch([params], database, hooks);
  return results[0] as CommitChangeResult<EntityRecordMap[E]>;
}

/**
 * Executa múltiplas escritas (ex.: cascata de exclusão lógica ou diff de vínculos N:N)
 * em UMA ÚNICA transação atômica do Dexie, garantindo registro + auditoria + fila para cada item.
 */
export async function commitChangeBatch(
  items: ReadonlyArray<CommitChangeParams>,
  database: IMSDatabase = db,
  hooks?: CommitChangeHooks
): Promise<CommitChangeResult[]> {
  if (items.length === 0) {
    return [];
  }

  return database.transaction(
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
      database.auditLogs,
      database.syncQueue,
      database.settings,
    ],
    async () => {
      const settings = await getOrCreateSettings(database);

      if (hooks?.beforeWriteInTx) {
        await hooks.beforeWriteInTx(database);
      }

      const results: CommitChangeResult[] = [];
      const nowIso = new Date().toISOString();

      for (const item of items) {
        const table = getEntityTable(database, item.entity);
        const operationId = crypto.randomUUID();

        const recordToSave: EntityRecordMap[typeof item.entity] = {
          ...item.record,
          deviceId: item.record.deviceId || settings.deviceId,
          syncStatus: 'pending',
        };

        // (a) Grava o registro
        await table.put(recordToSave);
        hooks?.onAfterRecordWrite?.();

        // (b) Grava a entrada de auditoria (somente inserção)
        const auditLog: AuditLog = {
          id: crypto.randomUUID(),
          userId: item.userId,
          timestamp: nowIso,
          entity: item.entity,
          recordId: recordToSave.id,
          operation: item.operation,
          before: serializeForAudit(item.entity, item.before),
          after: serializeForAudit(item.entity, recordToSave),
          justification: item.justification?.trim() || null,
          origin: 'local',
          operationId,
        };
        await database.auditLogs.add(auditLog);
        hooks?.onAfterAuditWrite?.();

        // (c) Grava a operação na fila local de sincronização
        const baseVersion = item.before ? item.before.version : 0;
        const syncQueueItem: SyncQueueItem = {
          operationId,
          entity: item.entity,
          recordId: recordToSave.id,
          operation: item.operation,
          payload: serializeForQueue(item.entity, recordToSave),
          baseVersion,
          userId: item.userId,
          deviceId: recordToSave.deviceId,
          createdAt: nowIso,
          status: 'pending',
          attempts: 0,
          lastError: null,
          lastAttemptAt: null,
        };
        await database.syncQueue.add(syncQueueItem);

        results.push({
          record: recordToSave,
          auditLog,
          syncQueueItem,
        });
      }

      return results;
    }
  );
}
