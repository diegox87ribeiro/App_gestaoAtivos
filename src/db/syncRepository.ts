import { and, desc, eq } from 'drizzle-orm';
import type { AuditOperation, EntityType, UserRole } from '../domain/enums.ts';
import {
  evaluateConflictResolutionPermission,
  evaluateIncomingOperation,
  evaluateServerOperationPermission,
} from '../domain/syncConflictRules.ts';
import { sqlDb } from './index.ts';
import {
  imsActivities,
  imsActivityEquipment,
  imsApprovalDecisions,
  imsApprovalInstances,
  imsApprovalWorkflows,
  imsAttachments,
  imsAuditLogs,
  imsCustomRoles,
  imsEquipment,
  imsNotifications,
  imsSubactivities,
  imsSyncOperations,
  imsTeamMembers,
  imsTeams,
  imsUsers,
  imsWorkOrderEquipment,
  imsWorkOrders,
} from './schema.ts';

export interface CloudBaseRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
  version: number;
  deletedAt: string | null;
  deletedBy: string | null;
  deviceId: string;
  isDemo: boolean;
}

export interface CloudUserRecord extends CloudBaseRecord {
  fullName: string;
  employeeId: string;
  email: string;
  department: string;
  jobTitle: string;
  role: string;
  status: string;
  passwordHash: string;
  passwordSalt: string;
  iterations: number;
}

export interface CloudTeamRecord extends CloudBaseRecord {
  code: string;
  name: string;
  description: string;
  unit: string;
  sector: string;
  leaderId: string | null;
  status: string;
}

export interface CloudTeamMemberRecord extends CloudBaseRecord {
  teamId: string;
  userId: string;
  roleInTeam: string;
}

export interface CloudCustomRoleRecord extends CloudBaseRecord {
  name: string;
  description: string;
  scopeUnit: string;
  scopeSector: string;
  permissionsJson: string;
  isSystem: boolean;
  status: string;
}

export interface CloudEquipmentRecord extends CloudBaseRecord {
  parentEquipmentId?: string | null;
  code: string;
  tag: string;
  name: string;
  description: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  productionLine: string;
  sector: string;
  location: string;
  ipAddress: string;
  operatingSystem: string;
  status: string;
}

export interface CloudWorkOrderRecord extends CloudBaseRecord {
  provisionalNumber: string;
  number: string | null;
  title: string;
  description: string;
  interventionType: string;
  priority: string;
  requesterId: string;
  responsibleId: string;
  openedAt: string;
  plannedStart: string | null;
  plannedEnd: string | null;
  actualEnd: string | null;
  status: string;
}

export interface CloudWorkOrderEquipmentRecord extends CloudBaseRecord {
  workOrderId: string;
  equipmentId: string;
}

export interface CloudActivityRecord extends CloudBaseRecord {
  workOrderId: string;
  title: string;
  description: string;
  responsibleId: string;
  priority: string;
  status: string;
  plannedStart: string | null;
  plannedDeadline: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  progress: number;
}

export interface CloudSubactivityRecord extends CloudBaseRecord {
  activityId: string;
  title: string;
  description: string;
  responsibleId: string;
  status: string;
  plannedDeadline: string | null;
  progress: number;
}

export interface CloudActivityEquipmentRecord extends CloudBaseRecord {
  activityId: string;
  equipmentId: string;
}

export interface CloudAttachmentRecord extends CloudBaseRecord {
  entityType: string;
  recordId: string;
  category: string;
  caption: string;
  fileName: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  dataUrl: string;
  thumbnailUrl: string;
  ocrText: string | null;
  ocrConfidence: number | null;
}

export interface CloudApprovalWorkflowRecord extends CloudBaseRecord {
  name: string;
  entityType: string;
  operation: string;
  approverRole: string;
  approverUserId: string | null;
  stepOrder: number;
  minValueLimit: number | null;
  conditionDescription: string;
  requireJustification: boolean;
  active: boolean;
}

export interface CloudApprovalInstanceRecord extends CloudBaseRecord {
  workflowId: string;
  entityType: string;
  recordId: string;
  recordTitle: string;
  operation: string;
  requestedBy: string;
  requestedAt: string;
  approverRole: string;
  approverUserId: string | null;
  status: string;
  requestNotes: string;
  decidedAt: string | null;
  decidedBy: string | null;
}

export interface CloudApprovalDecisionRecord {
  id: string;
  instanceId: string;
  workflowId: string;
  decision: string;
  decidedBy: string;
  decidedAt: string;
  justification: string;
  deviceId: string;
}

export interface CloudNotificationRecord {
  id: string;
  userId: string;
  title: string;
  message: string;
  category: string;
  severity: string;
  entityType: string | null;
  recordId: string | null;
  actionPath: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface CloudAuditLogRecord {
  id: string;
  userId: string;
  timestamp: string;
  entity: string;
  recordId: string;
  operation: string;
  before: string | null;
  after: string | null;
  justification: string | null;
  origin: string;
  operationId: string;
}

export interface IncomingSyncOperationMeta {
  operationId: string;
  entity: EntityType;
  recordId: string;
  operation: AuditOperation;
  baseVersion: number;
  userId: string;
  deviceId: string;
  createdAt: string;
}

export interface CloudSyncPayload {
  users: CloudUserRecord[];
  teams?: CloudTeamRecord[];
  teamMembers?: CloudTeamMemberRecord[];
  customRoles?: CloudCustomRoleRecord[];
  equipment: CloudEquipmentRecord[];
  workOrders: CloudWorkOrderRecord[];
  workOrderEquipment?: CloudWorkOrderEquipmentRecord[];
  activities: CloudActivityRecord[];
  subactivities: CloudSubactivityRecord[];
  activityEquipment: CloudActivityEquipmentRecord[];
  attachments: CloudAttachmentRecord[];
  approvalWorkflows?: CloudApprovalWorkflowRecord[];
  approvalInstances?: CloudApprovalInstanceRecord[];
  approvalDecisions?: CloudApprovalDecisionRecord[];
  notifications?: CloudNotificationRecord[];
  auditLogs: CloudAuditLogRecord[];
  operations?: IncomingSyncOperationMeta[];
  actorUserId?: string;
}

export interface ServerConflictItem {
  operationId: string;
  entity: EntityType;
  recordId: string;
  localVersion: number;
  serverVersion: number;
  localPayload: string;
  serverPayload: string;
  reason: string;
}

export interface PushSyncCounts {
  users: number;
  teams: number;
  teamMembers: number;
  customRoles: number;
  equipment: number;
  workOrders: number;
  workOrderEquipment: number;
  activities: number;
  subactivities: number;
  activityEquipment: number;
  attachments: number;
  approvalWorkflows: number;
  approvalInstances: number;
  approvalDecisions: number;
  notifications: number;
  auditLogs: number;
}

export class ServerRbacError extends Error {
  public readonly statusCode = 403;
  constructor(message: string) {
    super(message);
    this.name = 'ServerRbacError';
  }
}

export interface PushWorkspaceResult {
  counts: PushSyncCounts;
  appliedOperationIds: string[];
  duplicateOperationIds: string[];
  conflicts: ServerConflictItem[];
  syncedAt: string;
}

function getLatestOpForRecord(
  ops: readonly IncomingSyncOperationMeta[],
  entity: EntityType,
  recordId: string
): IncomingSyncOperationMeta | undefined {
  let match: IncomingSyncOperationMeta | undefined;
  for (const op of ops) {
    if (op.entity === entity && op.recordId === recordId) {
      match = op;
    }
  }
  return match;
}

export async function pushWorkspaceSnapshot(
  ownerUid: string,
  payload: CloudSyncPayload
): Promise<PushWorkspaceResult> {
  try {
    const counts: PushSyncCounts = {
      users: 0,
      teams: 0,
      teamMembers: 0,
      customRoles: 0,
      equipment: 0,
      workOrders: 0,
      workOrderEquipment: 0,
      activities: 0,
      subactivities: 0,
      activityEquipment: 0,
      attachments: 0,
      approvalWorkflows: 0,
      approvalInstances: 0,
      approvalDecisions: 0,
      notifications: 0,
      auditLogs: 0,
    };

    const incomingOps = payload.operations ?? [];
    const appliedOperationIds: string[] = [];
    const duplicateOperationIds: string[] = [];
    const conflicts: ServerConflictItem[] = [];
    const nowIso = new Date().toISOString();

    await sqlDb.transaction(async (tx) => {
      const [
        exUsers,
        exTeams,
        exTeamMembers,
        exCustomRoles,
        exEquipment,
        exWorkOrders,
        exWorkOrderEquipment,
        exActivities,
        exSubactivities,
        exLinks,
        exAttachments,
        exWorkflows,
        exInstances,
        exSyncOps,
      ] = await Promise.all([
        tx.select().from(imsUsers).where(eq(imsUsers.ownerUid, ownerUid)),
        tx.select().from(imsTeams).where(eq(imsTeams.ownerUid, ownerUid)),
        tx.select().from(imsTeamMembers).where(eq(imsTeamMembers.ownerUid, ownerUid)),
        tx.select().from(imsCustomRoles).where(eq(imsCustomRoles.ownerUid, ownerUid)),
        tx.select().from(imsEquipment).where(eq(imsEquipment.ownerUid, ownerUid)),
        tx.select().from(imsWorkOrders).where(eq(imsWorkOrders.ownerUid, ownerUid)),
        tx.select().from(imsWorkOrderEquipment).where(eq(imsWorkOrderEquipment.ownerUid, ownerUid)),
        tx.select().from(imsActivities).where(eq(imsActivities.ownerUid, ownerUid)),
        tx.select().from(imsSubactivities).where(eq(imsSubactivities.ownerUid, ownerUid)),
        tx.select().from(imsActivityEquipment).where(eq(imsActivityEquipment.ownerUid, ownerUid)),
        tx.select().from(imsAttachments).where(eq(imsAttachments.ownerUid, ownerUid)),
        tx.select().from(imsApprovalWorkflows).where(eq(imsApprovalWorkflows.ownerUid, ownerUid)),
        tx.select().from(imsApprovalInstances).where(eq(imsApprovalInstances.ownerUid, ownerUid)),
        tx
          .select({ operationId: imsSyncOperations.operationId })
          .from(imsSyncOperations)
          .where(eq(imsSyncOperations.ownerUid, ownerUid)),
      ]);

      const processedOpIds = new Set(exSyncOps.map((r) => r.operationId));

      // Validação RBAC no servidor: verifica o perfil ativo do operador autenticado
      const isInitialBootstrap = exUsers.length === 0;
      const actorRecord = payload.actorUserId
        ? exUsers.find((u) => u.id === payload.actorUserId && !u.deletedAt) ??
          payload.users.find((u) => u.id === payload.actorUserId && !u.deletedAt)
        : undefined;

      if (!isInitialBootstrap && incomingOps.length > 0 && actorRecord) {
        for (const op of incomingOps) {
          if (processedOpIds.has(op.operationId)) {
            continue;
          }
          const rbac = evaluateServerOperationPermission({
            actorRole: actorRecord.role as UserRole,
            actorStatus: actorRecord.status,
            entity: op.entity,
            operation: op.operation,
            isInitialBootstrap: false,
          });
          if (!rbac.allowed) {
            throw new ServerRbacError(
              rbac.reason ?? 'Operação bloqueada pela política de permissões do servidor.'
            );
          }
        }
      }

      const toMap = <T extends { id: string }>(rows: T[]) =>
        new Map(rows.map((r) => [r.id, r]));

      const userMap = toMap(exUsers);
      const teamMap = toMap(exTeams);
      const teamMemberMap = toMap(exTeamMembers);
      const customRoleMap = toMap(exCustomRoles);
      const eqMap = toMap(exEquipment);
      const woMap = toMap(exWorkOrders);
      const woEqMap = toMap(exWorkOrderEquipment);
      const actMap = toMap(exActivities);
      const subMap = toMap(exSubactivities);
      const linkMap = toMap(exLinks);
      const attMap = toMap(exAttachments);
      const wfMap = toMap(exWorkflows);
      const instMap = toMap(exInstances);

      const recordConflictOrSkip = async <T extends CloudBaseRecord>(
        entity: EntityType,
        item: T,
        existing: (T & { ownerUid?: string }) | undefined
      ): Promise<boolean> => {
        const meta = getLatestOpForRecord(incomingOps, entity, item.id);
        const opId = meta?.operationId ?? `snapshot-${entity}-${item.id}-v${item.version}`;

        const decision = evaluateIncomingOperation({
          operationId: opId,
          entity,
          recordId: item.id,
          baseVersion: meta?.baseVersion ?? Math.max(0, item.version - 1),
          incomingVersion: item.version,
          incomingDeviceId: item.deviceId,
          incomingUpdatedAt: item.updatedAt,
          existingRecord: existing
            ? {
                version: existing.version,
                deviceId: existing.deviceId,
                updatedAt: existing.updatedAt,
              }
            : null,
          processedOperationIds: processedOpIds,
        });

        if (decision.action === 'duplicate') {
          if (meta) duplicateOperationIds.push(meta.operationId);
          return false;
        }

        if (decision.action === 'conflict' && existing) {
          const { ownerUid: _omit, ...serverClean } = existing;
          conflicts.push({
            operationId: opId,
            entity,
            recordId: item.id,
            localVersion: item.version,
            serverVersion: existing.version,
            localPayload: JSON.stringify(item),
            serverPayload: JSON.stringify(serverClean),
            reason: decision.reason,
          });
          if (meta) {
            await tx
              .insert(imsSyncOperations)
              .values({
                ownerUid,
                operationId: meta.operationId,
                entity: meta.entity,
                recordId: meta.recordId,
                operation: meta.operation,
                baseVersion: meta.baseVersion,
                appliedVersion: existing.version,
                deviceId: meta.deviceId,
                userId: meta.userId,
                status: 'conflict',
                conflictReason: decision.reason,
                createdAt: meta.createdAt,
                processedAt: nowIso,
              })
              .onConflictDoNothing({
                target: [imsSyncOperations.ownerUid, imsSyncOperations.operationId],
              });
          }
          return false;
        }

        return true;
      };

      // 1. Users
      for (const item of payload.users) {
        if (!(await recordConflictOrSkip('users', item, userMap.get(item.id)))) continue;
        await tx
          .insert(imsUsers)
          .values({ ownerUid, ...item })
          .onConflictDoUpdate({
            target: [imsUsers.ownerUid, imsUsers.id],
            set: {
              fullName: item.fullName,
              employeeId: item.employeeId,
              email: item.email,
              department: item.department,
              jobTitle: item.jobTitle,
              role: item.role,
              status: item.status,
              passwordHash: item.passwordHash,
              passwordSalt: item.passwordSalt,
              iterations: item.iterations,
              updatedAt: item.updatedAt,
              updatedBy: item.updatedBy,
              version: item.version,
              deletedAt: item.deletedAt,
              deletedBy: item.deletedBy,
              deviceId: item.deviceId,
              isDemo: item.isDemo,
            },
          });
        counts.users += 1;
      }

      // 2. Teams
      for (const item of payload.teams ?? []) {
        if (!(await recordConflictOrSkip('teams', item, teamMap.get(item.id)))) continue;
        await tx
          .insert(imsTeams)
          .values({ ownerUid, ...item })
          .onConflictDoUpdate({
            target: [imsTeams.ownerUid, imsTeams.id],
            set: {
              code: item.code,
              name: item.name,
              description: item.description,
              unit: item.unit,
              sector: item.sector,
              leaderId: item.leaderId,
              status: item.status,
              updatedAt: item.updatedAt,
              updatedBy: item.updatedBy,
              version: item.version,
              deletedAt: item.deletedAt,
              deletedBy: item.deletedBy,
              deviceId: item.deviceId,
              isDemo: item.isDemo,
            },
          });
        counts.teams += 1;
      }

      // 3. Team Members
      for (const item of payload.teamMembers ?? []) {
        if (!(await recordConflictOrSkip('teamMembers', item, teamMemberMap.get(item.id)))) {
          continue;
        }
        await tx
          .insert(imsTeamMembers)
          .values({ ownerUid, ...item })
          .onConflictDoUpdate({
            target: [imsTeamMembers.ownerUid, imsTeamMembers.id],
            set: {
              teamId: item.teamId,
              userId: item.userId,
              roleInTeam: item.roleInTeam,
              updatedAt: item.updatedAt,
              updatedBy: item.updatedBy,
              version: item.version,
              deletedAt: item.deletedAt,
              deletedBy: item.deletedBy,
              deviceId: item.deviceId,
              isDemo: item.isDemo,
            },
          });
        counts.teamMembers += 1;
      }

      // 4. Custom Roles
      for (const item of payload.customRoles ?? []) {
        if (!(await recordConflictOrSkip('customRoles', item, customRoleMap.get(item.id)))) {
          continue;
        }
        await tx
          .insert(imsCustomRoles)
          .values({ ownerUid, ...item })
          .onConflictDoUpdate({
            target: [imsCustomRoles.ownerUid, imsCustomRoles.id],
            set: {
              name: item.name,
              description: item.description,
              scopeUnit: item.scopeUnit,
              scopeSector: item.scopeSector,
              permissionsJson: item.permissionsJson,
              isSystem: item.isSystem,
              status: item.status,
              updatedAt: item.updatedAt,
              updatedBy: item.updatedBy,
              version: item.version,
              deletedAt: item.deletedAt,
              deletedBy: item.deletedBy,
              deviceId: item.deviceId,
              isDemo: item.isDemo,
            },
          });
        counts.customRoles += 1;
      }

      // 5. Equipment
      for (const item of payload.equipment) {
        if (!(await recordConflictOrSkip('equipment', item, eqMap.get(item.id)))) continue;
        await tx
          .insert(imsEquipment)
          .values({
            ownerUid,
            ...item,
            parentEquipmentId: item.parentEquipmentId ?? null,
          })
          .onConflictDoUpdate({
            target: [imsEquipment.ownerUid, imsEquipment.id],
            set: {
              parentEquipmentId: item.parentEquipmentId ?? null,
              code: item.code,
              tag: item.tag,
              name: item.name,
              description: item.description,
              manufacturer: item.manufacturer,
              model: item.model,
              serialNumber: item.serialNumber,
              productionLine: item.productionLine,
              sector: item.sector,
              location: item.location,
              ipAddress: item.ipAddress,
              operatingSystem: item.operatingSystem,
              status: item.status,
              updatedAt: item.updatedAt,
              updatedBy: item.updatedBy,
              version: item.version,
              deletedAt: item.deletedAt,
              deletedBy: item.deletedBy,
              deviceId: item.deviceId,
              isDemo: item.isDemo,
            },
          });
        counts.equipment += 1;
      }

      // 6. Work Orders
      for (const item of payload.workOrders) {
        if (!(await recordConflictOrSkip('workOrders', item, woMap.get(item.id)))) continue;
        await tx
          .insert(imsWorkOrders)
          .values({ ownerUid, ...item })
          .onConflictDoUpdate({
            target: [imsWorkOrders.ownerUid, imsWorkOrders.id],
            set: {
              provisionalNumber: item.provisionalNumber,
              number: item.number,
              title: item.title,
              description: item.description,
              interventionType: item.interventionType,
              priority: item.priority,
              requesterId: item.requesterId,
              responsibleId: item.responsibleId,
              openedAt: item.openedAt,
              plannedStart: item.plannedStart,
              plannedEnd: item.plannedEnd,
              actualEnd: item.actualEnd,
              status: item.status,
              updatedAt: item.updatedAt,
              updatedBy: item.updatedBy,
              version: item.version,
              deletedAt: item.deletedAt,
              deletedBy: item.deletedBy,
              deviceId: item.deviceId,
              isDemo: item.isDemo,
            },
          });
        counts.workOrders += 1;
      }

      // 7. Work Order Equipment links
      for (const item of payload.workOrderEquipment ?? []) {
        if (!(await recordConflictOrSkip('workOrderEquipment', item, woEqMap.get(item.id)))) {
          continue;
        }
        await tx
          .insert(imsWorkOrderEquipment)
          .values({ ownerUid, ...item })
          .onConflictDoUpdate({
            target: [imsWorkOrderEquipment.ownerUid, imsWorkOrderEquipment.id],
            set: {
              workOrderId: item.workOrderId,
              equipmentId: item.equipmentId,
              updatedAt: item.updatedAt,
              updatedBy: item.updatedBy,
              version: item.version,
              deletedAt: item.deletedAt,
              deletedBy: item.deletedBy,
              deviceId: item.deviceId,
              isDemo: item.isDemo,
            },
          });
        counts.workOrderEquipment += 1;
      }

      // 8. Activities
      for (const item of payload.activities) {
        if (!(await recordConflictOrSkip('activities', item, actMap.get(item.id)))) continue;
        await tx
          .insert(imsActivities)
          .values({ ownerUid, ...item })
          .onConflictDoUpdate({
            target: [imsActivities.ownerUid, imsActivities.id],
            set: {
              workOrderId: item.workOrderId,
              title: item.title,
              description: item.description,
              responsibleId: item.responsibleId,
              priority: item.priority,
              status: item.status,
              plannedStart: item.plannedStart,
              plannedDeadline: item.plannedDeadline,
              actualStart: item.actualStart,
              actualEnd: item.actualEnd,
              progress: item.progress,
              updatedAt: item.updatedAt,
              updatedBy: item.updatedBy,
              version: item.version,
              deletedAt: item.deletedAt,
              deletedBy: item.deletedBy,
              deviceId: item.deviceId,
              isDemo: item.isDemo,
            },
          });
        counts.activities += 1;
      }

      // 9. Subactivities
      for (const item of payload.subactivities) {
        if (!(await recordConflictOrSkip('subactivities', item, subMap.get(item.id)))) continue;
        await tx
          .insert(imsSubactivities)
          .values({ ownerUid, ...item })
          .onConflictDoUpdate({
            target: [imsSubactivities.ownerUid, imsSubactivities.id],
            set: {
              activityId: item.activityId,
              title: item.title,
              description: item.description,
              responsibleId: item.responsibleId,
              status: item.status,
              plannedDeadline: item.plannedDeadline,
              progress: item.progress,
              updatedAt: item.updatedAt,
              updatedBy: item.updatedBy,
              version: item.version,
              deletedAt: item.deletedAt,
              deletedBy: item.deletedBy,
              deviceId: item.deviceId,
              isDemo: item.isDemo,
            },
          });
        counts.subactivities += 1;
      }

      // 10. Activity-Equipment links
      for (const item of payload.activityEquipment) {
        if (!(await recordConflictOrSkip('activityEquipment', item, linkMap.get(item.id)))) {
          continue;
        }
        await tx
          .insert(imsActivityEquipment)
          .values({ ownerUid, ...item })
          .onConflictDoUpdate({
            target: [imsActivityEquipment.ownerUid, imsActivityEquipment.id],
            set: {
              activityId: item.activityId,
              equipmentId: item.equipmentId,
              updatedAt: item.updatedAt,
              updatedBy: item.updatedBy,
              version: item.version,
              deletedAt: item.deletedAt,
              deletedBy: item.deletedBy,
              deviceId: item.deviceId,
              isDemo: item.isDemo,
            },
          });
        counts.activityEquipment += 1;
      }

      // 11. Attachments
      for (const item of payload.attachments) {
        if (!(await recordConflictOrSkip('attachments', item, attMap.get(item.id)))) continue;
        await tx
          .insert(imsAttachments)
          .values({ ownerUid, ...item })
          .onConflictDoUpdate({
            target: [imsAttachments.ownerUid, imsAttachments.id],
            set: {
              entityType: item.entityType,
              recordId: item.recordId,
              category: item.category,
              caption: item.caption,
              fileName: item.fileName,
              mimeType: item.mimeType,
              width: item.width,
              height: item.height,
              sizeBytes: item.sizeBytes,
              dataUrl: item.dataUrl,
              thumbnailUrl: item.thumbnailUrl,
              ocrText: item.ocrText,
              ocrConfidence: item.ocrConfidence,
              updatedAt: item.updatedAt,
              updatedBy: item.updatedBy,
              version: item.version,
              deletedAt: item.deletedAt,
              deletedBy: item.deletedBy,
              deviceId: item.deviceId,
              isDemo: item.isDemo,
            },
          });
        counts.attachments += 1;
      }

      // 12. Approval Workflows
      for (const item of payload.approvalWorkflows ?? []) {
        if (!(await recordConflictOrSkip('approvalWorkflows', item, wfMap.get(item.id)))) {
          continue;
        }
        await tx
          .insert(imsApprovalWorkflows)
          .values({ ownerUid, ...item })
          .onConflictDoUpdate({
            target: [imsApprovalWorkflows.ownerUid, imsApprovalWorkflows.id],
            set: {
              name: item.name,
              entityType: item.entityType,
              operation: item.operation,
              approverRole: item.approverRole,
              approverUserId: item.approverUserId,
              stepOrder: item.stepOrder,
              minValueLimit: item.minValueLimit,
              conditionDescription: item.conditionDescription,
              requireJustification: item.requireJustification,
              active: item.active,
              updatedAt: item.updatedAt,
              updatedBy: item.updatedBy,
              version: item.version,
              deletedAt: item.deletedAt,
              deletedBy: item.deletedBy,
              deviceId: item.deviceId,
              isDemo: item.isDemo,
            },
          });
        counts.approvalWorkflows += 1;
      }

      // 13. Approval Instances
      for (const item of payload.approvalInstances ?? []) {
        if (!(await recordConflictOrSkip('approvalInstances', item, instMap.get(item.id)))) {
          continue;
        }
        await tx
          .insert(imsApprovalInstances)
          .values({ ownerUid, ...item })
          .onConflictDoUpdate({
            target: [imsApprovalInstances.ownerUid, imsApprovalInstances.id],
            set: {
              workflowId: item.workflowId,
              entityType: item.entityType,
              recordId: item.recordId,
              recordTitle: item.recordTitle,
              operation: item.operation,
              requestedBy: item.requestedBy,
              requestedAt: item.requestedAt,
              approverRole: item.approverRole,
              approverUserId: item.approverUserId,
              status: item.status,
              requestNotes: item.requestNotes,
              decidedAt: item.decidedAt,
              decidedBy: item.decidedBy,
              updatedAt: item.updatedAt,
              updatedBy: item.updatedBy,
              version: item.version,
              deletedAt: item.deletedAt,
              deletedBy: item.deletedBy,
              deviceId: item.deviceId,
              isDemo: item.isDemo,
            },
          });
        counts.approvalInstances += 1;
      }

      // 14. Approval Decisions (append-only)
      for (const dec of payload.approvalDecisions ?? []) {
        await tx
          .insert(imsApprovalDecisions)
          .values({ ownerUid, ...dec })
          .onConflictDoNothing({
            target: [imsApprovalDecisions.ownerUid, imsApprovalDecisions.id],
          });
        counts.approvalDecisions += 1;
      }

      // 15. Notifications
      for (const notif of payload.notifications ?? []) {
        await tx
          .insert(imsNotifications)
          .values({ ownerUid, ...notif })
          .onConflictDoUpdate({
            target: [imsNotifications.ownerUid, imsNotifications.id],
            set: {
              readAt: notif.readAt,
            },
          });
        counts.notifications += 1;
      }

      // 16. Audit Logs (append-only)
      for (const log of payload.auditLogs) {
        await tx
          .insert(imsAuditLogs)
          .values({ ownerUid, ...log })
          .onConflictDoNothing({
            target: [imsAuditLogs.ownerUid, imsAuditLogs.id],
          });
        counts.auditLogs += 1;
      }

      // 17. Persist applied sync operations for strict idempotency
      const conflictedOpIds = new Set(conflicts.map((c) => c.operationId));
      const duplicateOpSet = new Set(duplicateOperationIds);
      for (const op of incomingOps) {
        if (conflictedOpIds.has(op.operationId) || duplicateOpSet.has(op.operationId)) {
          continue;
        }
        await tx
          .insert(imsSyncOperations)
          .values({
            ownerUid,
            operationId: op.operationId,
            entity: op.entity,
            recordId: op.recordId,
            operation: op.operation,
            baseVersion: op.baseVersion,
            appliedVersion: op.baseVersion + 1,
            deviceId: op.deviceId,
            userId: op.userId,
            status: 'applied',
            conflictReason: null,
            createdAt: op.createdAt,
            processedAt: nowIso,
          })
          .onConflictDoNothing({
            target: [imsSyncOperations.ownerUid, imsSyncOperations.operationId],
          });
        appliedOperationIds.push(op.operationId);
      }
    });

    return {
      counts,
      appliedOperationIds,
      duplicateOperationIds,
      conflicts,
      syncedAt: nowIso,
    };
  } catch (error) {
    if (error instanceof ServerRbacError) {
      throw error;
    }
    console.error('Database sync push failed:', error);
    throw new Error('Não foi possível enviar os dados para a nuvem. Tente novamente.', {
      cause: error,
    });
  }
}

export interface ResolveConflictServerInput {
  operationId: string;
  entity: EntityType;
  recordId: string;
  resolution: 'keep_server' | 'keep_local';
  justification: string;
  actorUserId: string;
  deviceId: string;
  resolvedRecordJson?: string;
}

export async function resolveConflictOnServer(
  ownerUid: string,
  input: ResolveConflictServerInput
): Promise<{ resolvedAt: string }> {
  try {
    const nowIso = new Date().toISOString();

    await sqlDb.transaction(async (tx) => {
      const actors = await tx
        .select()
        .from(imsUsers)
        .where(and(eq(imsUsers.ownerUid, ownerUid), eq(imsUsers.id, input.actorUserId)));
      const actor = actors[0];

      const rbac = evaluateConflictResolutionPermission(
        (actor?.role as UserRole | undefined) ?? null,
        actor?.status ?? null
      );
      if (!rbac.allowed) {
        throw new ServerRbacError(rbac.reason ?? 'Sem permissão para resolver conflito.');
      }

      if (input.resolution === 'keep_local' && input.resolvedRecordJson) {
        const parsed = JSON.parse(input.resolvedRecordJson) as Record<string, unknown>;
        if (input.entity === 'equipment') {
          const rec = parsed as unknown as CloudEquipmentRecord;
          await tx
            .insert(imsEquipment)
            .values({
              ownerUid,
              ...rec,
              parentEquipmentId: rec.parentEquipmentId ?? null,
            })
            .onConflictDoUpdate({
              target: [imsEquipment.ownerUid, imsEquipment.id],
              set: {
                parentEquipmentId: rec.parentEquipmentId ?? null,
                code: rec.code,
                tag: rec.tag,
                name: rec.name,
                description: rec.description,
                manufacturer: rec.manufacturer,
                model: rec.model,
                serialNumber: rec.serialNumber,
                productionLine: rec.productionLine,
                sector: rec.sector,
                location: rec.location,
                ipAddress: rec.ipAddress,
                operatingSystem: rec.operatingSystem,
                status: rec.status,
                updatedAt: nowIso,
                updatedBy: input.actorUserId,
                version: rec.version,
                deletedAt: rec.deletedAt,
                deletedBy: rec.deletedBy,
                deviceId: input.deviceId,
              },
            });
        } else if (input.entity === 'workOrders') {
          const rec = parsed as unknown as CloudWorkOrderRecord;
          await tx
            .insert(imsWorkOrders)
            .values({ ownerUid, ...rec })
            .onConflictDoUpdate({
              target: [imsWorkOrders.ownerUid, imsWorkOrders.id],
              set: {
                title: rec.title,
                description: rec.description,
                interventionType: rec.interventionType,
                priority: rec.priority,
                responsibleId: rec.responsibleId,
                plannedStart: rec.plannedStart,
                plannedEnd: rec.plannedEnd,
                actualEnd: rec.actualEnd,
                status: rec.status,
                updatedAt: nowIso,
                updatedBy: input.actorUserId,
                version: rec.version,
                deletedAt: rec.deletedAt,
                deletedBy: rec.deletedBy,
                deviceId: input.deviceId,
              },
            });
        } else if (input.entity === 'activities') {
          const rec = parsed as unknown as CloudActivityRecord;
          await tx
            .insert(imsActivities)
            .values({ ownerUid, ...rec })
            .onConflictDoUpdate({
              target: [imsActivities.ownerUid, imsActivities.id],
              set: {
                title: rec.title,
                description: rec.description,
                responsibleId: rec.responsibleId,
                priority: rec.priority,
                status: rec.status,
                plannedStart: rec.plannedStart,
                plannedDeadline: rec.plannedDeadline,
                actualStart: rec.actualStart,
                actualEnd: rec.actualEnd,
                progress: rec.progress,
                updatedAt: nowIso,
                updatedBy: input.actorUserId,
                version: rec.version,
                deletedAt: rec.deletedAt,
                deletedBy: rec.deletedBy,
                deviceId: input.deviceId,
              },
            });
        }
      }

      await tx
        .insert(imsAuditLogs)
        .values({
          ownerUid,
          id: crypto.randomUUID(),
          userId: input.actorUserId,
          timestamp: nowIso,
          entity: input.entity,
          recordId: input.recordId,
          operation: 'update',
          before: null,
          after: JSON.stringify({
            conflictResolution: input.resolution,
            operationId: input.operationId,
          }),
          justification: input.justification,
          origin: 'cloud',
          operationId: crypto.randomUUID(),
        })
        .onConflictDoNothing({
          target: [imsAuditLogs.ownerUid, imsAuditLogs.id],
        });

      await tx
        .update(imsSyncOperations)
        .set({
          status: 'applied',
          conflictReason: `Resolvido (${input.resolution}): ${input.justification}`,
          processedAt: nowIso,
        })
        .where(
          and(
            eq(imsSyncOperations.ownerUid, ownerUid),
            eq(imsSyncOperations.operationId, input.operationId)
          )
        );
    });

    return { resolvedAt: nowIso };
  } catch (error) {
    if (error instanceof ServerRbacError) {
      throw error;
    }
    console.error('Database conflict resolution failed:', error);
    throw new Error('Não foi possível registrar a resolução do conflito.', {
      cause: error,
    });
  }
}

export async function listRecentSyncOperations(ownerUid: string) {
  try {
    return await sqlDb
      .select()
      .from(imsSyncOperations)
      .where(eq(imsSyncOperations.ownerUid, ownerUid))
      .orderBy(desc(imsSyncOperations.processedAt))
      .limit(100);
  } catch (error) {
    console.error('Database sync operations list failed:', error);
    throw new Error('Não foi possível consultar o histórico de operações sincronizadas.', {
      cause: error,
    });
  }
}

export async function pullWorkspaceSnapshot(
  ownerUid: string
): Promise<{ snapshot: CloudSyncPayload; syncedAt: string }> {
  try {
    const [
      userRows,
      teamRows,
      teamMemberRows,
      customRoleRows,
      equipmentRows,
      workOrderRows,
      workOrderEqRows,
      activityRows,
      subactivityRows,
      linkRows,
      attachmentRows,
      workflowRows,
      instanceRows,
      decisionRows,
      notificationRows,
      auditRows,
    ] = await Promise.all([
      sqlDb.select().from(imsUsers).where(eq(imsUsers.ownerUid, ownerUid)),
      sqlDb.select().from(imsTeams).where(eq(imsTeams.ownerUid, ownerUid)),
      sqlDb.select().from(imsTeamMembers).where(eq(imsTeamMembers.ownerUid, ownerUid)),
      sqlDb.select().from(imsCustomRoles).where(eq(imsCustomRoles.ownerUid, ownerUid)),
      sqlDb.select().from(imsEquipment).where(eq(imsEquipment.ownerUid, ownerUid)),
      sqlDb.select().from(imsWorkOrders).where(eq(imsWorkOrders.ownerUid, ownerUid)),
      sqlDb
        .select()
        .from(imsWorkOrderEquipment)
        .where(eq(imsWorkOrderEquipment.ownerUid, ownerUid)),
      sqlDb.select().from(imsActivities).where(eq(imsActivities.ownerUid, ownerUid)),
      sqlDb.select().from(imsSubactivities).where(eq(imsSubactivities.ownerUid, ownerUid)),
      sqlDb
        .select()
        .from(imsActivityEquipment)
        .where(eq(imsActivityEquipment.ownerUid, ownerUid)),
      sqlDb.select().from(imsAttachments).where(eq(imsAttachments.ownerUid, ownerUid)),
      sqlDb
        .select()
        .from(imsApprovalWorkflows)
        .where(eq(imsApprovalWorkflows.ownerUid, ownerUid)),
      sqlDb
        .select()
        .from(imsApprovalInstances)
        .where(eq(imsApprovalInstances.ownerUid, ownerUid)),
      sqlDb
        .select()
        .from(imsApprovalDecisions)
        .where(eq(imsApprovalDecisions.ownerUid, ownerUid)),
      sqlDb.select().from(imsNotifications).where(eq(imsNotifications.ownerUid, ownerUid)),
      sqlDb.select().from(imsAuditLogs).where(eq(imsAuditLogs.ownerUid, ownerUid)),
    ]);

    const stripOwner = <T extends { ownerUid: string }>(row: T): Omit<T, 'ownerUid'> => {
      const { ownerUid: _ignored, ...rest } = row;
      return rest;
    };

    return {
      snapshot: {
        users: userRows.map(stripOwner),
        teams: teamRows.map(stripOwner),
        teamMembers: teamMemberRows.map(stripOwner),
        customRoles: customRoleRows.map(stripOwner),
        equipment: equipmentRows.map(stripOwner),
        workOrders: workOrderRows.map(stripOwner),
        workOrderEquipment: workOrderEqRows.map(stripOwner),
        activities: activityRows.map(stripOwner),
        subactivities: subactivityRows.map(stripOwner),
        activityEquipment: linkRows.map(stripOwner),
        attachments: attachmentRows.map(stripOwner),
        approvalWorkflows: workflowRows.map(stripOwner),
        approvalInstances: instanceRows.map(stripOwner),
        approvalDecisions: decisionRows.map(stripOwner),
        notifications: notificationRows.map(stripOwner),
        auditLogs: auditRows.map(stripOwner),
      },
      syncedAt: new Date().toISOString(),
    };
  } catch (error) {
    console.error('Database sync pull failed:', error);
    throw new Error('Não foi possível consultar os dados na nuvem. Tente novamente.', {
      cause: error,
    });
  }
}
