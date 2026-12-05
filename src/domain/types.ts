import type {
  ActivityStatus,
  ApprovalDecisionType,
  ApprovalEntityType,
  ApprovalStatus,
  AttachmentCategory,
  AuditOperation,
  EntityType,
  EquipmentStatus,
  InterventionType,
  NotificationCategory,
  NotificationSeverity,
  Priority,
  SyncQueueStatus,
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

export interface Team extends BaseEntity {
  code: string;
  name: string;
  description: string;
  unit: string;
  sector: string;
  leaderId: string | null;
  status: UserStatus;
}

export interface TeamMember extends BaseEntity {
  teamId: string;
  userId: string;
  roleInTeam: string;
}

export interface CustomRole extends BaseEntity {
  name: string;
  description: string;
  scopeUnit: string;
  scopeSector: string;
  permissionsJson: string;
  isSystem: boolean;
  status: UserStatus;
}

export interface Equipment extends BaseEntity {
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

export interface WorkOrderEquipment extends BaseEntity {
  workOrderId: string;
  equipmentId: string;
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

export interface ApprovalWorkflow extends BaseEntity {
  name: string;
  entityType: ApprovalEntityType;
  operation: AuditOperation;
  approverRole: UserRole;
  approverUserId: string | null;
  stepOrder: number;
  minValueLimit: number | null;
  conditionDescription: string;
  requireJustification: boolean;
  active: boolean;
}

export interface ApprovalInstance extends BaseEntity {
  workflowId: string;
  entityType: ApprovalEntityType;
  recordId: string;
  recordTitle: string;
  operation: AuditOperation;
  requestedBy: string;
  requestedAt: string;
  approverRole: UserRole;
  approverUserId: string | null;
  status: ApprovalStatus;
  requestNotes: string;
  decidedAt: string | null;
  decidedBy: string | null;
}

export interface ApprovalDecision {
  id: string;
  instanceId: string;
  workflowId: string;
  decision: ApprovalDecisionType;
  decidedBy: string;
  decidedAt: string;
  justification: string;
  deviceId: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  category: NotificationCategory;
  severity: NotificationSeverity;
  entityType: string | null;
  recordId: string | null;
  actionPath: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface SyncConflictRecord {
  id: string;
  operationId: string;
  entity: EntityType;
  recordId: string;
  localVersion: number;
  serverVersion: number;
  localPayload: string;
  serverPayload: string;
  reason: string;
  detectedAt: string;
  status: 'open' | 'resolved';
  resolution?: 'keep_server' | 'keep_local';
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  justification?: string | null;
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
  origin: 'local' | 'cloud';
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
  status: SyncQueueStatus;
  attempts: number;
  lastError?: string | null;
  lastAttemptAt?: string | null;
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
