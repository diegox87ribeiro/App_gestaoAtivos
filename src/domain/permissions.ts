import type { PermissionModule, UserRole } from './enums';

export type PermissionAction =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'deactivate'
  | 'viewDevice'
  | 'manageAll';

export type RolePermissionsMap = Record<PermissionModule, readonly PermissionAction[]>;

/**
 * Matriz de permissões (Seção 6.2) — fonte única de verdade.
 * Aplicada nos serviços e refletida na interface.
 */
export const PERMISSIONS_MATRIX: Record<UserRole, RolePermissionsMap> = {
  Administrador: {
    dashboard: ['view'],
    equipment: ['view', 'create', 'edit', 'delete'],
    workOrders: ['view', 'create', 'edit', 'delete'],
    activities: ['view', 'create', 'edit', 'delete'],
    history: ['view'],
    users: ['view', 'create', 'edit', 'deactivate'],
    settings: ['view', 'viewDevice', 'manageAll'],
  },
  Gestor: {
    dashboard: ['view'],
    equipment: ['view', 'create', 'edit'],
    workOrders: ['view', 'create', 'edit'],
    activities: ['view', 'create', 'edit'],
    history: ['view'],
    users: ['view'],
    settings: ['view', 'viewDevice'],
  },
  Técnico: {
    dashboard: ['view'],
    equipment: ['view', 'create', 'edit'],
    workOrders: ['view'],
    activities: ['view', 'create', 'edit'],
    history: [],
    users: [],
    settings: ['view', 'viewDevice'],
  },
  Compras: {
    dashboard: ['view'],
    equipment: ['view'],
    workOrders: ['view'],
    activities: ['view'],
    history: [],
    users: [],
    settings: ['view', 'viewDevice'],
  },
  Consulta: {
    dashboard: ['view'],
    equipment: ['view'],
    workOrders: ['view'],
    activities: ['view'],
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
