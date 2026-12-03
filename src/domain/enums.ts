export const APP_VERSION = '1.1.0-ocr-fotos';
export const LOCAL_SCHEMA_VERSION = 2;
export const PBKDF2_ITERATIONS = 210_000;
export const DEFAULT_SESSION_EXPIRATION_HOURS = 12;
export const UPCOMING_DEADLINE_DAYS = 7;

export const USER_ROLES = [
  'Administrador',
  'Gestor',
  'Técnico',
  'Compras',
  'Consulta',
] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ['Ativo', 'Inativo'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const EQUIPMENT_STATUSES = ['Ativo', 'Inativo', 'Em manutenção'] as const;
export type EquipmentStatus = (typeof EQUIPMENT_STATUSES)[number];

export interface ConfigurableOption<T extends string = string> {
  readonly code: string;
  readonly label: T;
  readonly active: boolean;
}

export const INTERVENTION_TYPE_OPTIONS: readonly ConfigurableOption[] = [
  { code: 'MANUTENCAO_CORRETIVA', label: 'Manutenção corretiva', active: true },
  { code: 'MANUTENCAO_PREVENTIVA', label: 'Manutenção preventiva', active: true },
  { code: 'ATUALIZACAO_PROGRAMACAO', label: 'Atualização de programação', active: true },
  { code: 'INSTALACAO_COMPONENTES', label: 'Instalação de componentes', active: true },
  { code: 'MELHORIA_PROCESSO', label: 'Melhoria de processo', active: true },
  { code: 'DESENVOLVIMENTO_NOVO_MODELO', label: 'Desenvolvimento de novo modelo', active: true },
  { code: 'MODIFICACAO_EQUIPAMENTO', label: 'Modificação de equipamento', active: true },
  { code: 'INSPECAO_TECNICA', label: 'Inspeção técnica', active: true },
  { code: 'TESTE_FUNCIONAL', label: 'Teste funcional', active: true },
  { code: 'OUTROS', label: 'Outros', active: true },
] as const;

export const INTERVENTION_TYPES = [
  'Manutenção corretiva',
  'Manutenção preventiva',
  'Atualização de programação',
  'Instalação de componentes',
  'Melhoria de processo',
  'Desenvolvimento de novo modelo',
  'Modificação de equipamento',
  'Inspeção técnica',
  'Teste funcional',
  'Outros',
] as const;
export type InterventionType = (typeof INTERVENTION_TYPES)[number];

export const PRIORITIES = ['Baixa', 'Média', 'Alta', 'Crítica'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const WORK_ORDER_STATUSES = [
  'Aberta',
  'Em andamento',
  'Concluída',
  'Cancelada',
] as const;
export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

export const ACTIVITY_STATUSES = [
  'Pendente',
  'Em andamento',
  'Concluída',
  'Cancelada',
] as const;
export type ActivityStatus = (typeof ACTIVITY_STATUSES)[number];

export const ATTACHMENT_CATEGORIES = [
  'equipment_ocr',
  'equipment_photo',
  'activity_before',
  'activity_during',
  'activity_after',
  'activity_evidence',
] as const;
export type AttachmentCategory = (typeof ATTACHMENT_CATEGORIES)[number];

export const ATTACHMENT_CATEGORY_LABELS: Record<AttachmentCategory, string> = {
  equipment_ocr: 'Placa / OCR',
  equipment_photo: 'Foto do equipamento',
  activity_before: 'Antes',
  activity_during: 'Durante',
  activity_after: 'Depois',
  activity_evidence: 'Evidência',
};

export const ACTIVITY_PHOTO_CATEGORIES: readonly AttachmentCategory[] = [
  'activity_before',
  'activity_during',
  'activity_after',
  'activity_evidence',
] as const;

export const EQUIPMENT_PHOTO_CATEGORIES: readonly AttachmentCategory[] = [
  'equipment_ocr',
  'equipment_photo',
] as const;

export const SYNC_STATUSES = [
  'synced',
  'pending',
  'syncing',
  'failed',
  'conflict',
] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];

export const AUDIT_OPERATIONS = [
  'create',
  'update',
  'delete',
  'status_change',
] as const;
export type AuditOperation = (typeof AUDIT_OPERATIONS)[number];

export const ENTITY_TYPES = [
  'users',
  'equipment',
  'workOrders',
  'activities',
  'subactivities',
  'activityEquipment',
  'attachments',
] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export const ENTITY_LABELS: Record<EntityType, string> = {
  users: 'Usuários',
  equipment: 'Equipamentos',
  workOrders: 'Ordens de trabalho',
  activities: 'Atividades',
  subactivities: 'Subatividades',
  activityEquipment: 'Vínculo Atividade-Equipamento',
  attachments: 'Fotos e anexos',
};

export const OPERATION_LABELS: Record<AuditOperation, string> = {
  create: 'Criação',
  update: 'Alteração',
  delete: 'Exclusão lógica',
  status_change: 'Mudança de status',
};

export interface NavModuleDefinition {
  id: string;
  label: string;
  path?: string;
  enabled: boolean;
  stageLabel?: string;
  permissionModule?: PermissionModule;
}

export type PermissionModule =
  | 'dashboard'
  | 'equipment'
  | 'workOrders'
  | 'activities'
  | 'history'
  | 'users'
  | 'settings';

export const ACTIVE_MODULES: readonly NavModuleDefinition[] = [
  { id: 'dashboard', label: 'Dashboard', path: '/', enabled: true, permissionModule: 'dashboard' },
  { id: 'equipment', label: 'Equipamentos', path: '/equipment', enabled: true, permissionModule: 'equipment' },
  { id: 'work-orders', label: 'Ordens de trabalho', path: '/work-orders', enabled: true, permissionModule: 'workOrders' },
  { id: 'activities', label: 'Atividades', path: '/activities', enabled: true, permissionModule: 'activities' },
  { id: 'workflow', label: 'Workflow', path: '/workflow', enabled: true, permissionModule: 'activities' },
  { id: 'history', label: 'Histórico', path: '/history', enabled: true, permissionModule: 'history' },
  { id: 'users', label: 'Usuários', path: '/users', enabled: true, permissionModule: 'users' },
  { id: 'settings', label: 'Configurações', path: '/settings', enabled: true, permissionModule: 'settings' },
] as const;

export const FUTURE_MODULES: readonly NavModuleDefinition[] = [
  { id: 'requisitions', label: 'Requisições', enabled: false, stageLabel: 'Etapa 4' },
  { id: 'materials', label: 'Materiais', enabled: false, stageLabel: 'Etapa 4' },
  { id: 'purchases', label: 'Compras e pedidos', enabled: false, stageLabel: 'Etapa 4' },
  { id: 'machine-programs', label: 'Programação de máquinas', enabled: false, stageLabel: 'Etapa 4' },
  { id: 'gantt', label: 'Cronograma Gantt', enabled: false, stageLabel: 'Etapa 5' },
  { id: 'reports', label: 'Relatórios e indicadores', enabled: false, stageLabel: 'Etapa 5' },
  { id: 'export-integration', label: 'Exportação e integração', enabled: false, stageLabel: 'Etapa 6' },
] as const;
