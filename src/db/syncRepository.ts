import { eq } from 'drizzle-orm';
import { sqlDb } from './index.ts';
import {
  imsActivities,
  imsActivityEquipment,
  imsAttachments,
  imsAuditLogs,
  imsEquipment,
  imsSubactivities,
  imsUsers,
  imsWorkOrders,
} from './schema.ts';

export interface CloudUserRecord {
  id: string;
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

export interface CloudEquipmentRecord {
  id: string;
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

export interface CloudWorkOrderRecord {
  id: string;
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

export interface CloudActivityRecord {
  id: string;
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

export interface CloudSubactivityRecord {
  id: string;
  activityId: string;
  title: string;
  description: string;
  responsibleId: string;
  status: string;
  plannedDeadline: string | null;
  progress: number;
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

export interface CloudActivityEquipmentRecord {
  id: string;
  activityId: string;
  equipmentId: string;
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

export interface CloudAttachmentRecord {
  id: string;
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

export interface CloudSyncPayload {
  users: CloudUserRecord[];
  equipment: CloudEquipmentRecord[];
  workOrders: CloudWorkOrderRecord[];
  activities: CloudActivityRecord[];
  subactivities: CloudSubactivityRecord[];
  activityEquipment: CloudActivityEquipmentRecord[];
  attachments: CloudAttachmentRecord[];
  auditLogs: CloudAuditLogRecord[];
}

export interface PushSyncCounts {
  users: number;
  equipment: number;
  workOrders: number;
  activities: number;
  subactivities: number;
  activityEquipment: number;
  attachments: number;
  auditLogs: number;
}

function shouldApplyVersion(
  existingVersions: Map<string, number>,
  id: string,
  incomingVersion: number
): boolean {
  const current = existingVersions.get(id);
  return current === undefined || incomingVersion >= current;
}

export async function pushWorkspaceSnapshot(
  ownerUid: string,
  payload: CloudSyncPayload
): Promise<{ counts: PushSyncCounts; syncedAt: string }> {
  try {
    const counts: PushSyncCounts = {
      users: 0,
      equipment: 0,
      workOrders: 0,
      activities: 0,
      subactivities: 0,
      activityEquipment: 0,
      attachments: 0,
      auditLogs: 0,
    };

    await sqlDb.transaction(async (tx) => {
      const [
        exUsers,
        exEquipment,
        exWorkOrders,
        exActivities,
        exSubactivities,
        exLinks,
        exAttachments,
      ] = await Promise.all([
        tx
          .select({ id: imsUsers.id, version: imsUsers.version })
          .from(imsUsers)
          .where(eq(imsUsers.ownerUid, ownerUid)),
        tx
          .select({ id: imsEquipment.id, version: imsEquipment.version })
          .from(imsEquipment)
          .where(eq(imsEquipment.ownerUid, ownerUid)),
        tx
          .select({ id: imsWorkOrders.id, version: imsWorkOrders.version })
          .from(imsWorkOrders)
          .where(eq(imsWorkOrders.ownerUid, ownerUid)),
        tx
          .select({ id: imsActivities.id, version: imsActivities.version })
          .from(imsActivities)
          .where(eq(imsActivities.ownerUid, ownerUid)),
        tx
          .select({ id: imsSubactivities.id, version: imsSubactivities.version })
          .from(imsSubactivities)
          .where(eq(imsSubactivities.ownerUid, ownerUid)),
        tx
          .select({
            id: imsActivityEquipment.id,
            version: imsActivityEquipment.version,
          })
          .from(imsActivityEquipment)
          .where(eq(imsActivityEquipment.ownerUid, ownerUid)),
        tx
          .select({ id: imsAttachments.id, version: imsAttachments.version })
          .from(imsAttachments)
          .where(eq(imsAttachments.ownerUid, ownerUid)),
      ]);

      const userVer = new Map(exUsers.map((r) => [r.id, r.version]));
      const eqVer = new Map(exEquipment.map((r) => [r.id, r.version]));
      const woVer = new Map(exWorkOrders.map((r) => [r.id, r.version]));
      const actVer = new Map(exActivities.map((r) => [r.id, r.version]));
      const subVer = new Map(exSubactivities.map((r) => [r.id, r.version]));
      const linkVer = new Map(exLinks.map((r) => [r.id, r.version]));
      const attVer = new Map(exAttachments.map((r) => [r.id, r.version]));

      for (const item of payload.users) {
        if (!shouldApplyVersion(userVer, item.id, item.version)) continue;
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

      for (const item of payload.equipment) {
        if (!shouldApplyVersion(eqVer, item.id, item.version)) continue;
        await tx
          .insert(imsEquipment)
          .values({ ownerUid, ...item })
          .onConflictDoUpdate({
            target: [imsEquipment.ownerUid, imsEquipment.id],
            set: {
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

      for (const item of payload.workOrders) {
        if (!shouldApplyVersion(woVer, item.id, item.version)) continue;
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

      for (const item of payload.activities) {
        if (!shouldApplyVersion(actVer, item.id, item.version)) continue;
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

      for (const item of payload.subactivities) {
        if (!shouldApplyVersion(subVer, item.id, item.version)) continue;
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

      for (const item of payload.activityEquipment) {
        if (!shouldApplyVersion(linkVer, item.id, item.version)) continue;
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

      for (const item of payload.attachments) {
        if (!shouldApplyVersion(attVer, item.id, item.version)) continue;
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

      for (const log of payload.auditLogs) {
        await tx
          .insert(imsAuditLogs)
          .values({ ownerUid, ...log })
          .onConflictDoNothing({
            target: [imsAuditLogs.ownerUid, imsAuditLogs.id],
          });
        counts.auditLogs += 1;
      }
    });

    return {
      counts,
      syncedAt: new Date().toISOString(),
    };
  } catch (error) {
    console.error('Database sync push failed:', error);
    throw new Error('Não foi possível enviar os dados para a nuvem. Tente novamente.', {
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
      equipmentRows,
      workOrderRows,
      activityRows,
      subactivityRows,
      linkRows,
      attachmentRows,
      auditRows,
    ] = await Promise.all([
      sqlDb.select().from(imsUsers).where(eq(imsUsers.ownerUid, ownerUid)),
      sqlDb.select().from(imsEquipment).where(eq(imsEquipment.ownerUid, ownerUid)),
      sqlDb.select().from(imsWorkOrders).where(eq(imsWorkOrders.ownerUid, ownerUid)),
      sqlDb.select().from(imsActivities).where(eq(imsActivities.ownerUid, ownerUid)),
      sqlDb.select().from(imsSubactivities).where(eq(imsSubactivities.ownerUid, ownerUid)),
      sqlDb
        .select()
        .from(imsActivityEquipment)
        .where(eq(imsActivityEquipment.ownerUid, ownerUid)),
      sqlDb.select().from(imsAttachments).where(eq(imsAttachments.ownerUid, ownerUid)),
      sqlDb.select().from(imsAuditLogs).where(eq(imsAuditLogs.ownerUid, ownerUid)),
    ]);

    const stripOwner = <T extends { ownerUid: string }>(row: T): Omit<T, 'ownerUid'> => {
      const { ownerUid: _ignored, ...rest } = row;
      return rest;
    };

    return {
      snapshot: {
        users: userRows.map(stripOwner),
        equipment: equipmentRows.map(stripOwner),
        workOrders: workOrderRows.map(stripOwner),
        activities: activityRows.map(stripOwner),
        subactivities: subactivityRows.map(stripOwner),
        activityEquipment: linkRows.map(stripOwner),
        attachments: attachmentRows.map(stripOwner),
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
