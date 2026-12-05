import Dexie, { type Table } from 'dexie';
import {
  DEFAULT_SESSION_EXPIRATION_HOURS,
  LOCAL_SCHEMA_VERSION,
} from '../domain/enums';
import { deriveDeviceShortCode } from '../domain/rules';
import type {
  Activity,
  ActivityEquipment,
  ApprovalDecision,
  ApprovalInstance,
  ApprovalWorkflow,
  AppSettings,
  AuditLog,
  CustomRole,
  Equipment,
  MediaAttachment,
  NotificationItem,
  Subactivity,
  SyncConflictRecord,
  SyncQueueItem,
  Team,
  TeamMember,
  User,
  WorkOrder,
  WorkOrderEquipment,
} from '../domain/types';

export class IMSDatabase extends Dexie {
  users!: Table<User, string>;
  teams!: Table<Team, string>;
  teamMembers!: Table<TeamMember, string>;
  customRoles!: Table<CustomRole, string>;
  equipment!: Table<Equipment, string>;
  workOrders!: Table<WorkOrder, string>;
  workOrderEquipment!: Table<WorkOrderEquipment, string>;
  activities!: Table<Activity, string>;
  subactivities!: Table<Subactivity, string>;
  activityEquipment!: Table<ActivityEquipment, string>;
  attachments!: Table<MediaAttachment, string>;
  approvalWorkflows!: Table<ApprovalWorkflow, string>;
  approvalInstances!: Table<ApprovalInstance, string>;
  approvalDecisions!: Table<ApprovalDecision, string>;
  notifications!: Table<NotificationItem, string>;
  syncConflicts!: Table<SyncConflictRecord, string>;
  auditLogs!: Table<AuditLog, string>;
  syncQueue!: Table<SyncQueueItem, string>;
  settings!: Table<AppSettings, string>;

  constructor(name = 'IMS_Stage1_LocalDB') {
    super(name);
    this.version(1).stores({
      users: 'id, employeeId, email, role, status, deletedAt, isDemo',
      equipment: 'id, code, tag, name, productionLine, sector, status, deletedAt, isDemo',
      workOrders:
        'id, provisionalNumber, status, priority, interventionType, requesterId, responsibleId, plannedStart, plannedEnd, deletedAt, isDemo',
      activities:
        'id, workOrderId, responsibleId, priority, status, plannedStart, plannedDeadline, deletedAt, isDemo',
      subactivities:
        'id, activityId, responsibleId, status, plannedDeadline, deletedAt, isDemo',
      activityEquipment:
        'id, activityId, equipmentId, [activityId+equipmentId], deletedAt, isDemo',
      auditLogs: 'id, userId, timestamp, entity, recordId, operation, operationId',
      syncQueue: 'operationId, entity, recordId, operation, createdAt, status, deviceId',
      settings: 'key',
    });

    this.version(2).stores({
      users: 'id, employeeId, email, role, status, deletedAt, isDemo',
      equipment: 'id, code, tag, name, productionLine, sector, status, deletedAt, isDemo',
      workOrders:
        'id, provisionalNumber, status, priority, interventionType, requesterId, responsibleId, plannedStart, plannedEnd, deletedAt, isDemo',
      activities:
        'id, workOrderId, responsibleId, priority, status, plannedStart, plannedDeadline, deletedAt, isDemo',
      subactivities:
        'id, activityId, responsibleId, status, plannedDeadline, deletedAt, isDemo',
      activityEquipment:
        'id, activityId, equipmentId, [activityId+equipmentId], deletedAt, isDemo',
      attachments:
        'id, entityType, recordId, [entityType+recordId], category, deletedAt, isDemo',
      auditLogs: 'id, userId, timestamp, entity, recordId, operation, operationId',
      syncQueue: 'operationId, entity, recordId, operation, createdAt, status, deviceId',
      settings: 'key',
    });

    this.version(3).stores({
      users: 'id, employeeId, email, role, status, deletedAt, isDemo',
      teams: 'id, code, name, unit, sector, leaderId, status, deletedAt, isDemo',
      teamMembers: 'id, teamId, userId, [teamId+userId], deletedAt, isDemo',
      customRoles: 'id, name, status, isSystem, deletedAt, isDemo',
      equipment: 'id, code, tag, name, productionLine, sector, status, deletedAt, isDemo',
      workOrders:
        'id, provisionalNumber, status, priority, interventionType, requesterId, responsibleId, plannedStart, plannedEnd, deletedAt, isDemo',
      workOrderEquipment:
        'id, workOrderId, equipmentId, [workOrderId+equipmentId], deletedAt, isDemo',
      activities:
        'id, workOrderId, responsibleId, priority, status, plannedStart, plannedDeadline, deletedAt, isDemo',
      subactivities:
        'id, activityId, responsibleId, status, plannedDeadline, deletedAt, isDemo',
      activityEquipment:
        'id, activityId, equipmentId, [activityId+equipmentId], deletedAt, isDemo',
      attachments:
        'id, entityType, recordId, [entityType+recordId], category, deletedAt, isDemo',
      approvalWorkflows: 'id, entityType, operation, approverRole, active, deletedAt, isDemo',
      approvalInstances:
        'id, workflowId, entityType, recordId, status, approverRole, requestedBy, deletedAt, isDemo',
      approvalDecisions: 'id, instanceId, workflowId, decidedBy, decidedAt',
      notifications: 'id, userId, category, severity, readAt, createdAt',
      syncConflicts: 'id, operationId, entity, recordId, status, detectedAt',
      auditLogs: 'id, userId, timestamp, entity, recordId, operation, operationId',
      syncQueue: 'operationId, entity, recordId, operation, createdAt, status, deviceId',
      settings: 'key',
    });

    this.version(LOCAL_SCHEMA_VERSION)
      .stores({
        users: 'id, employeeId, email, role, status, deletedAt, isDemo',
        teams: 'id, code, name, unit, sector, leaderId, status, deletedAt, isDemo',
        teamMembers: 'id, teamId, userId, [teamId+userId], deletedAt, isDemo',
        customRoles: 'id, name, status, isSystem, deletedAt, isDemo',
        equipment:
          'id, parentEquipmentId, code, tag, name, productionLine, sector, status, deletedAt, isDemo',
        workOrders:
          'id, provisionalNumber, status, priority, interventionType, requesterId, responsibleId, plannedStart, plannedEnd, deletedAt, isDemo',
        workOrderEquipment:
          'id, workOrderId, equipmentId, [workOrderId+equipmentId], deletedAt, isDemo',
        activities:
          'id, workOrderId, responsibleId, priority, status, plannedStart, plannedDeadline, deletedAt, isDemo',
        subactivities:
          'id, activityId, responsibleId, status, plannedDeadline, deletedAt, isDemo',
        activityEquipment:
          'id, activityId, equipmentId, [activityId+equipmentId], deletedAt, isDemo',
        attachments:
          'id, entityType, recordId, [entityType+recordId], category, deletedAt, isDemo',
        approvalWorkflows: 'id, entityType, operation, approverRole, active, deletedAt, isDemo',
        approvalInstances:
          'id, workflowId, entityType, recordId, status, approverRole, requestedBy, deletedAt, isDemo',
        approvalDecisions: 'id, instanceId, workflowId, decidedBy, decidedAt',
        notifications: 'id, userId, category, severity, readAt, createdAt',
        syncConflicts: 'id, operationId, entity, recordId, status, detectedAt',
        auditLogs: 'id, userId, timestamp, entity, recordId, operation, operationId',
        syncQueue: 'operationId, entity, recordId, operation, createdAt, status, deviceId',
        settings: 'key',
      })
      .upgrade((tx) =>
        tx
          .table('equipment')
          .toCollection()
          .modify((eq: Partial<Equipment>) => {
            if (eq.parentEquipmentId === undefined) {
              eq.parentEquipmentId = null;
            }
          })
      );
  }
}

export const db = new IMSDatabase();

export async function getOrCreateSettings(database: IMSDatabase = db): Promise<AppSettings> {
  const existing = await database.settings.get('singleton');
  if (existing) {
    if (existing.schemaVersion !== LOCAL_SCHEMA_VERSION) {
      const updated = { ...existing, schemaVersion: LOCAL_SCHEMA_VERSION };
      await database.settings.put(updated);
      return updated;
    }
    return existing;
  }
  const deviceId = crypto.randomUUID();
  const initial: AppSettings = {
    key: 'singleton',
    deviceId,
    deviceShortCode: deriveDeviceShortCode(deviceId),
    schemaVersion: LOCAL_SCHEMA_VERSION,
    workOrderCounter: 0,
    sessionExpirationHours: DEFAULT_SESSION_EXPIRATION_HOURS,
    session: null,
    persistentStorage: {
      persisted: null,
      usageBytes: null,
      quotaBytes: null,
      checkedAt: null,
    },
    loginThrottle: {
      consecutiveFailures: 0,
      lockedUntil: null,
    },
  };
  await database.settings.put(initial);
  return initial;
}
