import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

/**
 * Usuários autenticados via Firebase Auth (Google Sign-In).
 * Cada usuário autenticado isola sua base operacional sincronizada no Cloud SQL.
 */
export const users = pgTable('users', {
  uid: text('uid').primaryKey(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const imsUsers = pgTable(
  'ims_users',
  {
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    fullName: text('full_name').notNull(),
    employeeId: text('employee_id').notNull(),
    email: text('email').notNull(),
    department: text('department').notNull().default(''),
    jobTitle: text('job_title').notNull().default(''),
    role: text('role').notNull(),
    status: text('status').notNull(),
    passwordHash: text('password_hash').notNull(),
    passwordSalt: text('password_salt').notNull(),
    iterations: integer('iterations').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    createdBy: text('created_by').notNull(),
    updatedBy: text('updated_by').notNull(),
    version: integer('version').notNull().default(1),
    deletedAt: text('deleted_at'),
    deletedBy: text('deleted_by'),
    deviceId: text('device_id').notNull(),
    isDemo: boolean('is_demo').notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.ownerUid, table.id] })]
);

export const imsEquipment = pgTable(
  'ims_equipment',
  {
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    code: text('code').notNull(),
    tag: text('tag').notNull().default(''),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    manufacturer: text('manufacturer').notNull().default(''),
    model: text('model').notNull().default(''),
    serialNumber: text('serial_number').notNull().default(''),
    productionLine: text('production_line').notNull().default(''),
    sector: text('sector').notNull().default(''),
    location: text('location').notNull().default(''),
    ipAddress: text('ip_address').notNull().default(''),
    operatingSystem: text('operating_system').notNull().default(''),
    status: text('status').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    createdBy: text('created_by').notNull(),
    updatedBy: text('updated_by').notNull(),
    version: integer('version').notNull().default(1),
    deletedAt: text('deleted_at'),
    deletedBy: text('deleted_by'),
    deviceId: text('device_id').notNull(),
    isDemo: boolean('is_demo').notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.ownerUid, table.id] }),
    index('idx_ims_equipment_owner_code').on(table.ownerUid, table.code),
  ]
);

export const imsWorkOrders = pgTable(
  'ims_work_orders',
  {
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    provisionalNumber: text('provisional_number').notNull(),
    number: text('number'),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    interventionType: text('intervention_type').notNull(),
    priority: text('priority').notNull(),
    requesterId: text('requester_id').notNull(),
    responsibleId: text('responsible_id').notNull(),
    openedAt: text('opened_at').notNull(),
    plannedStart: text('planned_start'),
    plannedEnd: text('planned_end'),
    actualEnd: text('actual_end'),
    status: text('status').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    createdBy: text('created_by').notNull(),
    updatedBy: text('updated_by').notNull(),
    version: integer('version').notNull().default(1),
    deletedAt: text('deleted_at'),
    deletedBy: text('deleted_by'),
    deviceId: text('device_id').notNull(),
    isDemo: boolean('is_demo').notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.ownerUid, table.id] }),
    index('idx_ims_work_orders_owner_status').on(table.ownerUid, table.status),
  ]
);

export const imsActivities = pgTable(
  'ims_activities',
  {
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    workOrderId: text('work_order_id').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    responsibleId: text('responsible_id').notNull(),
    priority: text('priority').notNull(),
    status: text('status').notNull(),
    plannedStart: text('planned_start'),
    plannedDeadline: text('planned_deadline'),
    actualStart: text('actual_start'),
    actualEnd: text('actual_end'),
    progress: integer('progress').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    createdBy: text('created_by').notNull(),
    updatedBy: text('updated_by').notNull(),
    version: integer('version').notNull().default(1),
    deletedAt: text('deleted_at'),
    deletedBy: text('deleted_by'),
    deviceId: text('device_id').notNull(),
    isDemo: boolean('is_demo').notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.ownerUid, table.id] }),
    index('idx_ims_activities_owner_wo').on(table.ownerUid, table.workOrderId),
  ]
);

export const imsSubactivities = pgTable(
  'ims_subactivities',
  {
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    activityId: text('activity_id').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    responsibleId: text('responsible_id').notNull(),
    status: text('status').notNull(),
    plannedDeadline: text('planned_deadline'),
    progress: integer('progress').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    createdBy: text('created_by').notNull(),
    updatedBy: text('updated_by').notNull(),
    version: integer('version').notNull().default(1),
    deletedAt: text('deleted_at'),
    deletedBy: text('deleted_by'),
    deviceId: text('device_id').notNull(),
    isDemo: boolean('is_demo').notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.ownerUid, table.id] }),
    index('idx_ims_subactivities_owner_act').on(table.ownerUid, table.activityId),
  ]
);

export const imsActivityEquipment = pgTable(
  'ims_activity_equipment',
  {
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    activityId: text('activity_id').notNull(),
    equipmentId: text('equipment_id').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    createdBy: text('created_by').notNull(),
    updatedBy: text('updated_by').notNull(),
    version: integer('version').notNull().default(1),
    deletedAt: text('deleted_at'),
    deletedBy: text('deleted_by'),
    deviceId: text('device_id').notNull(),
    isDemo: boolean('is_demo').notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.ownerUid, table.id] }),
    index('idx_ims_act_eq_owner_act').on(table.ownerUid, table.activityId),
  ]
);

export const imsAttachments = pgTable(
  'ims_attachments',
  {
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    entityType: text('entity_type').notNull(),
    recordId: text('record_id').notNull(),
    category: text('category').notNull(),
    caption: text('caption').notNull().default(''),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    width: integer('width').notNull().default(0),
    height: integer('height').notNull().default(0),
    sizeBytes: integer('size_bytes').notNull().default(0),
    dataUrl: text('data_url').notNull(),
    thumbnailUrl: text('thumbnail_url').notNull(),
    ocrText: text('ocr_text'),
    ocrConfidence: integer('ocr_confidence'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    createdBy: text('created_by').notNull(),
    updatedBy: text('updated_by').notNull(),
    version: integer('version').notNull().default(1),
    deletedAt: text('deleted_at'),
    deletedBy: text('deleted_by'),
    deviceId: text('device_id').notNull(),
    isDemo: boolean('is_demo').notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.ownerUid, table.id] }),
    index('idx_ims_attachments_owner_rec').on(table.ownerUid, table.entityType, table.recordId),
  ]
);

export const imsAuditLogs = pgTable(
  'ims_audit_logs',
  {
    ownerUid: text('owner_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    userId: text('user_id').notNull(),
    timestamp: text('timestamp').notNull(),
    entity: text('entity').notNull(),
    recordId: text('record_id').notNull(),
    operation: text('operation').notNull(),
    before: text('before'),
    after: text('after'),
    justification: text('justification'),
    origin: text('origin').notNull().default('local'),
    operationId: text('operation_id').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ownerUid, table.id] }),
    index('idx_ims_audit_owner_ts').on(table.ownerUid, table.timestamp),
  ]
);

export const usersRelations = relations(users, ({ many }) => ({
  imsUsers: many(imsUsers),
  equipment: many(imsEquipment),
  workOrders: many(imsWorkOrders),
  activities: many(imsActivities),
  subactivities: many(imsSubactivities),
  activityEquipment: many(imsActivityEquipment),
  attachments: many(imsAttachments),
  auditLogs: many(imsAuditLogs),
}));
