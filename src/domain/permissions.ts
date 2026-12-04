import type { AuditOperation, EntityType, PermissionModule, UserRole } from './enums';

export type PermissionAction =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'approve'
  | 'reject'
  | 'export'
  | 'deactivate'
  | 'viewDevice'
  | 'manageAll';

export type RolePermissionsMap = Record<PermissionModule, readonly PermissionAction[]>;

/**
 * Matriz de permissões IMS FULL — fonte única de verdade compartilhada entre frontend e backend.
 */
export const PERMISSIONS_MATRIX: Record<UserRole, RolePermissionsMap> = {
  Administrador: {
    dashboard: ['view', 'export'],
    equipment: ['view', 'create', 'edit', 'delete', 'export'],
    workOrders: ['view', 'create', 'edit', 'delete', 'approve', 'reject', 'export'],
    activities: ['view', 'create', 'edit', 'delete', 'export'],
    approvals: ['view', 'create', 'edit', 'delete', 'approve', 'reject', 'manageAll'],
    teams: ['view', 'create', 'edit', 'delete', 'manageAll'],
    sync: ['view', 'create', 'edit', 'manageAll'],
    history: ['view', 'export'],
    users: ['view', 'create', 'edit', 'deactivate', 'manageAll'],
    settings: ['view', 'viewDevice', 'manageAll'],
  },
  Gestor: {
    dashboard: ['view', 'export'],
    equipment: ['view', 'create', 'edit', 'export'],
    workOrders: ['view', 'create', 'edit', 'approve', 'reject', 'export'],
    activities: ['view', 'create', 'edit', 'export'],
    approvals: ['view', 'create', 'edit', 'approve', 'reject'],
    teams: ['view', 'create', 'edit'],
    sync: ['view', 'create', 'edit'],
    history: ['view', 'export'],
    users: ['view'],
    settings: ['view', 'viewDevice'],
  },
  Técnico: {
    dashboard: ['view'],
    equipment: ['view', 'create', 'edit'],
    workOrders: ['view'],
    activities: ['view', 'create', 'edit'],
    approvals: ['view', 'create'],
    teams: ['view'],
    sync: ['view', 'create'],
    history: [],
    users: [],
    settings: ['view', 'viewDevice'],
  },
  Compras: {
    dashboard: ['view'],
    equipment: ['view'],
    workOrders: ['view'],
    activities: ['view'],
    approvals: ['view', 'create', 'approve', 'reject'],
    teams: ['view'],
    sync: ['view', 'create'],
    history: [],
    users: [],
    settings: ['view', 'viewDevice'],
  },
  Consulta: {
    dashboard: ['view'],
    equipment: ['view'],
    workOrders: ['view'],
    activities: ['view'],
    approvals: ['view'],
    teams: ['view'],
    sync: ['view'],
    history: [],
    users: [],
    settings: ['view', 'viewDevice'],
  },
};

export function hasPermission(
  role: UserRole | null | undefined,
  module: PermissionModule,
  action: PermissionAction
): boolean {
  if (!role) return false;
  const modulePerms = PERMISSIONS_MATRIX[role]?.[module];
  if (!modulePerms) return false;
  return modulePerms.includes(action);
}

export class PermissionError extends Error {
  public readonly module: PermissionModule;
  public readonly action: PermissionAction;
  public readonly role: UserRole;

  constructor(role: UserRole, module: PermissionModule, action: PermissionAction) {
    super(`Permissão negada: perfil "${role}" não possui acesso "${action}" no módulo "${module}".`);
    this.name = 'PermissionError';
    this.role = role;
    this.module = module;
    this.action = action;
  }
}

export function assertPermission(
  role: UserRole | null | undefined,
  module: PermissionModule,
  action: PermissionAction
): void {
  if (!role || !hasPermission(role, module, action)) {
    throw new PermissionError(role ?? 'Consulta', module, action);
  }
}

export function canReopenCompletedActivity(role: UserRole | null | undefined): boolean {
  return role === 'Administrador' || role === 'Gestor';
}

export function canResolveSyncConflict(role: UserRole | null | undefined): boolean {
  return role === 'Administrador' || role === 'Gestor';
}

export function getPermissionModuleForEntity(entity: EntityType): PermissionModule {
  switch (entity) {
    case 'users':
      return 'users';
    case 'teams':
    case 'teamMembers':
    case 'customRoles':
      return 'teams';
    case 'equipment':
      return 'equipment';
    case 'workOrders':
    case 'workOrderEquipment':
      return 'workOrders';
    case 'activities':
    case 'subactivities':
    case 'activityEquipment':
    case 'attachments':
      return 'activities';
    case 'approvalWorkflows':
    case 'approvalInstances':
      return 'approvals';
  }
}

export function getPermissionActionForOperation(op: AuditOperation): PermissionAction {
  switch (op) {
    case 'create':
      return 'create';
    case 'delete':
      return 'delete';
    case 'update':
    case 'status_change':
      return 'edit';
  }
}
