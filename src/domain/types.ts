import type {
  ActivityStatus,
  AttachmentCategory,
  AuditOperation,
  EntityType,
  EquipmentStatus,
  InterventionType,
  Priority,
  SyncStatus,
  UserRole,
  UserStatus,
  WorkOrderStatus,
} from './enums';

export interface BaseEntity {
  id: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
  version: number;
  deletedAt: string | null;
  deletedBy: string | null;
  deviceId: string;
  syncStatus: SyncStatus;
  isDemo: boolean;
}

export interface User extends BaseEntity {
  fullName: string;
  employeeId: string;
  email: string;
  department: string;
  jobTitle: string;
  role: UserRole;
  status: UserStatus;
  passwordHash: string;
  passwordSalt: string;
  iterations: number;
}

export type PublicUser = Omit<User, 'passwordHash' | 'passwordSalt' | 'iterations'>;

export interface Equipment extends BaseEntity {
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
  status: EquipmentStatus;
}

export interface WorkOrder extends BaseEntity {
  provisionalNumber: string;
  number: string | null;
  title: string;
  description: string;
  interventionType: InterventionType;
  priority: Priority;
  requesterId: string;
  responsibleId: string;
  openedAt: string;
  plannedStart: string | null;
  plannedEnd: string | null;
  actualEnd: string | null;
  status: WorkOrderStatus;
}

export interface Activity extends BaseEntity {
  workOrderId: string;
  title: string;
  description: string;
  responsibleId: string;
  priority: Priority;
  status: ActivityStatus;
  plannedStart: string | null;
  plannedDeadline: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  progress: number;
}

export interface Subactivity extends BaseEntity {
  activityId: string;
  title: string;
  description: string;
  responsibleId: string;
  status: ActivityStatus;
  plannedDeadline: string | null;
  progress: number;
}

export interface ActivityEquipment extends BaseEntity {
  activityId: string;
  equipmentId: string;
}

export type AttachmentEntityType = 'equipment' | 'activities';

export interface MediaAttachment extends BaseEntity {
  entityType: AttachmentEntityType;
  recordId: string;
  category: AttachmentCategory;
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

export interface AuditLog {
  id: string;
  userId: string;
  timestamp: string;
  entity: EntityType;
  recordId: string;
  operation: AuditOperation;
  before: string | null;
  after: string | null;
  justification: string | null;
  origin: 'local';
  operationId: string;
}

export interface SyncQueueItem {
  operationId: string;
  entity: EntityType;
  recordId: string;
  operation: AuditOperation;
  payload: string;
  baseVersion: number;
  userId: string;
  deviceId: string;
  createdAt: string;
  status: 'pending';
  attempts: number;
}

export interface LocalSession {
  userId: string;
  role: UserRole;
  fullName: string;
  employeeId: string;
  email: string;
  createdAt: string;
  expiresAt: string;
}

export interface PersistentStorageInfo {
  persisted: boolean | null;
  usageBytes: number | null;
  quotaBytes: number | null;
  checkedAt: string | null;
}

export interface LoginThrottleState {
  consecutiveFailures: number;
  lockedUntil: string | null;
}

export interface AppSettings {
  key: 'singleton';
  deviceId: string;
  deviceShortCode: string;
  schemaVersion: number;
  workOrderCounter: number;
  sessionExpirationHours: number;
  session: LocalSession | null;
  persistentStorage: PersistentStorageInfo;
  loginThrottle: LoginThrottleState;
}

export interface DashboardMetrics {
  totalActiveEquipment: number;
  openWorkOrders: number;
  inProgressWorkOrders: number;
  completedWorkOrders: number;
  overdueActivities: number;
  dueSoonActivities: number;
  totalActivities: number;
  activitiesByResponsible: Array<{
    userId: string;
    userName: string;
    total: number;
    pending: number;
    inProgress: number;
    completed: number;
    overdue: number;
  }>;
  topEquipmentByActivities: Array<{
    equipmentId: string;
    code: string;
    name: string;
    tag: string;
    activityCount: number;
  }>;
  pendingSyncCount: number;
  hasAnyBusinessData: boolean;
}

export interface GlobalSearchResult {
  equipment: Equipment[];
  workOrders: WorkOrder[];
  activities: Activity[];
}
