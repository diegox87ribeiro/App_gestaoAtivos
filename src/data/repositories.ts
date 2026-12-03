import type { EntityType } from '../domain/enums';
import type {
  Activity,
  ActivityEquipment,
  AppSettings,
  AttachmentEntityType,
  AuditLog,
  Equipment,
  MediaAttachment,
  Subactivity,
  SyncQueueItem,
  User,
  WorkOrder,
} from '../domain/types';
import { db, getOrCreateSettings, type IMSDatabase } from './db';

export const repositories = {
  settings: {
    get: (database: IMSDatabase = db): Promise<AppSettings> => getOrCreateSettings(database),
    save: async (settings: AppSettings, database: IMSDatabase = db): Promise<AppSettings> => {
      await database.settings.put(settings);
      return settings;
    },
  },

  users: {
    listAll: (database: IMSDatabase = db): Promise<User[]> =>
      database.users.filter((u) => !u.deletedAt).toArray(),
    countAll: (database: IMSDatabase = db): Promise<number> =>
      database.users.filter((u) => !u.deletedAt).count(),
    getById: (id: string, database: IMSDatabase = db): Promise<User | undefined> =>
      database.users.get(id),
    findByIdentifier: async (
      identifier: string,
      database: IMSDatabase = db
    ): Promise<User | undefined> => {
      const normalized = identifier.trim().toLowerCase();
      const all = await database.users.filter((u) => !u.deletedAt).toArray();
      return all.find(
        (u) =>
          u.email.trim().toLowerCase() === normalized ||
          u.employeeId.trim().toLowerCase() === normalized
      );
    },
  },

  equipment: {
    listActive: (database: IMSDatabase = db): Promise<Equipment[]> =>
      database.equipment.filter((e) => !e.deletedAt).toArray(),
    getById: (id: string, database: IMSDatabase = db): Promise<Equipment | undefined> =>
      database.equipment.get(id),
    findActiveByCode: async (
      code: string,
      excludeId?: string,
      database: IMSDatabase = db
    ): Promise<Equipment | undefined> => {
      const normalized = code.trim().toLowerCase();
      const all = await database.equipment.filter((e) => !e.deletedAt).toArray();
      return all.find(
        (e) => e.code.trim().toLowerCase() === normalized && e.id !== excludeId
      );
    },
  },

  workOrders: {
    listActive: (database: IMSDatabase = db): Promise<WorkOrder[]> =>
      database.workOrders.filter((w) => !w.deletedAt).toArray(),
    getById: (id: string, database: IMSDatabase = db): Promise<WorkOrder | undefined> =>
      database.workOrders.get(id),
  },

  activities: {
    listActive: (database: IMSDatabase = db): Promise<Activity[]> =>
      database.activities.filter((a) => !a.deletedAt).toArray(),
    listByWorkOrder: (workOrderId: string, database: IMSDatabase = db): Promise<Activity[]> =>
      database.activities
        .where('workOrderId')
        .equals(workOrderId)
        .filter((a) => !a.deletedAt)
        .toArray(),
    getById: (id: string, database: IMSDatabase = db): Promise<Activity | undefined> =>
      database.activities.get(id),
  },

  subactivities: {
    listActive: (database: IMSDatabase = db): Promise<Subactivity[]> =>
      database.subactivities.filter((s) => !s.deletedAt).toArray(),
    listByActivity: (activityId: string, database: IMSDatabase = db): Promise<Subactivity[]> =>
      database.subactivities
        .where('activityId')
        .equals(activityId)
        .filter((s) => !s.deletedAt)
        .toArray(),
    getById: (id: string, database: IMSDatabase = db): Promise<Subactivity | undefined> =>
      database.subactivities.get(id),
  },

  activityEquipment: {
    listActive: (database: IMSDatabase = db): Promise<ActivityEquipment[]> =>
      database.activityEquipment.filter((ae) => !ae.deletedAt).toArray(),
    listActiveByActivity: (
      activityId: string,
      database: IMSDatabase = db
    ): Promise<ActivityEquipment[]> =>
      database.activityEquipment
        .where('activityId')
        .equals(activityId)
        .filter((ae) => !ae.deletedAt)
        .toArray(),
    listActiveByEquipment: (
      equipmentId: string,
      database: IMSDatabase = db
    ): Promise<ActivityEquipment[]> =>
      database.activityEquipment
        .where('equipmentId')
        .equals(equipmentId)
        .filter((ae) => !ae.deletedAt)
        .toArray(),
  },

  attachments: {
    listActive: (database: IMSDatabase = db): Promise<MediaAttachment[]> =>
      database.attachments.filter((a) => !a.deletedAt).toArray(),
    listByRecord: async (
      entityType: AttachmentEntityType,
      recordId: string,
      database: IMSDatabase = db
    ): Promise<MediaAttachment[]> => {
      const items = await database.attachments
        .where('[entityType+recordId]')
        .equals([entityType, recordId])
        .filter((a) => !a.deletedAt)
        .toArray();
      return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    listByEntityType: (
      entityType: AttachmentEntityType,
      database: IMSDatabase = db
    ): Promise<MediaAttachment[]> =>
      database.attachments
        .where('entityType')
        .equals(entityType)
        .filter((a) => !a.deletedAt)
        .toArray(),
    getById: (id: string, database: IMSDatabase = db): Promise<MediaAttachment | undefined> =>
      database.attachments.get(id),
  },

  auditLogs: {
    listAll: (database: IMSDatabase = db): Promise<AuditLog[]> =>
      database.auditLogs.orderBy('timestamp').reverse().toArray(),
    listByRecord: async (
      entity: EntityType,
      recordId: string,
      database: IMSDatabase = db
    ): Promise<AuditLog[]> => {
      const logs = await database.auditLogs
        .where('recordId')
        .equals(recordId)
        .filter((l) => l.entity === entity)
        .toArray();
      return logs.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    },
  },

  syncQueue: {
    listPending: (database: IMSDatabase = db): Promise<SyncQueueItem[]> =>
      database.syncQueue.orderBy('createdAt').toArray(),
    countPending: (database: IMSDatabase = db): Promise<number> =>
      database.syncQueue.count(),
  },

  demo: {
    hasActiveDemoData: async (database: IMSDatabase = db): Promise<boolean> => {
      const [eq, wo, act, sub, links] = await Promise.all([
        database.equipment.filter((r) => r.isDemo && !r.deletedAt).count(),
        database.workOrders.filter((r) => r.isDemo && !r.deletedAt).count(),
        database.activities.filter((r) => r.isDemo && !r.deletedAt).count(),
        database.subactivities.filter((r) => r.isDemo && !r.deletedAt).count(),
        database.activityEquipment.filter((r) => r.isDemo && !r.deletedAt).count(),
      ]);
      return eq + wo + act + sub + links > 0;
    },
  },
};
