import {
  type ActivityStatus,
  type Priority,
  type UserRole,
  type WorkOrderStatus,
} from './enums';
import { canReopenCompletedActivity, hasPermission } from './permissions';
import {
  checkWorkOrderCanComplete,
  computeWorkOrderProgress,
  isActivityDueSoon,
  isActivityOverdue,
} from './rules';
import type { Activity, ActivityEquipment, Equipment, WorkOrder } from './types';

export interface WorkOrderTransitionOption {
  readonly to: WorkOrderStatus;
  readonly label: string;
  readonly intent: 'primary' | 'secondary' | 'danger';
  readonly requiresAllActivitiesClosed?: boolean;
}

export interface ActivityTransitionOption {
  readonly to: ActivityStatus;
  readonly label: string;
  readonly intent: 'primary' | 'secondary' | 'danger';
  readonly requiresReopenJustification?: boolean;
  readonly setsActualStart?: boolean;
  readonly setsComplete100?: boolean;
}

export interface WorkflowStageMeta<TStatus extends string> {
  readonly status: TStatus;
  readonly title: string;
  readonly subtitle: string;
}

export const WORK_ORDER_WORKFLOW_STAGES: readonly WorkflowStageMeta<WorkOrderStatus>[] = [
  {
    status: 'Aberta',
    title: 'Abertas',
    subtitle: 'Triagem, planejamento e alocação de atividades',
  },
  {
    status: 'Em andamento',
    title: 'Em andamento',
    subtitle: 'Intervenção em execução na planta',
  },
  {
    status: 'Concluída',
    title: 'Concluídas',
    subtitle: 'Todas as atividades encerradas e auditadas',
  },
  {
    status: 'Cancelada',
    title: 'Canceladas',
    subtitle: 'Ordens interrompidas com rastreabilidade',
  },
] as const;

export const ACTIVITY_WORKFLOW_STAGES: readonly WorkflowStageMeta<ActivityStatus>[] = [
  {
    status: 'Pendente',
    title: 'Pendentes',
    subtitle: 'Aguardando início da execução técnica',
  },
  {
    status: 'Em andamento',
    title: 'Em andamento',
    subtitle: 'Execução ativa (início real registrado)',
  },
  {
    status: 'Concluída',
    title: 'Concluídas',
    subtitle: '100% finalizadas com conclusão real',
  },
  {
    status: 'Cancelada',
    title: 'Canceladas',
    subtitle: 'Atividades descontinuadas',
  },
] as const;

/**
 * Transições permitidas para Ordens de Trabalho (Seções 5.4 e 6.2).
 */
export function getWorkOrderTransitions(
  currentStatus: WorkOrderStatus,
  role: UserRole | null | undefined
): WorkOrderTransitionOption[] {
  if (!hasPermission(role, 'workOrders', 'edit')) {
    return [];
  }

  switch (currentStatus) {
    case 'Aberta':
      return [
        { to: 'Em andamento', label: 'Iniciar execução', intent: 'primary' },
        { to: 'Cancelada', label: 'Cancelar OT', intent: 'danger' },
      ];
    case 'Em andamento':
      return [
        {
          to: 'Concluída',
          label: 'Concluir OT',
          intent: 'primary',
          requiresAllActivitiesClosed: true,
        },
        { to: 'Aberta', label: 'Voltar para aberta', intent: 'secondary' },
        { to: 'Cancelada', label: 'Cancelar OT', intent: 'danger' },
      ];
    case 'Concluída':
      return [{ to: 'Em andamento', label: 'Reabrir OT', intent: 'secondary' }];
    case 'Cancelada':
      return [{ to: 'Aberta', label: 'Reativar OT', intent: 'secondary' }];
  }
}

/**
 * Transições permitidas para Atividades (Regra 4 + Matriz 6.2).
 */
export function getActivityTransitions(
  currentStatus: ActivityStatus,
  role: UserRole | null | undefined
): ActivityTransitionOption[] {
  if (!hasPermission(role, 'activities', 'edit')) {
    return [];
  }

  switch (currentStatus) {
    case 'Pendente':
      return [
        {
          to: 'Em andamento',
          label: 'Iniciar',
          intent: 'primary',
          setsActualStart: true,
        },
        { to: 'Cancelada', label: 'Cancelar', intent: 'danger' },
      ];
    case 'Em andamento':
      return [
        {
          to: 'Concluída',
          label: 'Concluir 100%',
          intent: 'primary',
          setsComplete100: true,
        },
        { to: 'Pendente', label: 'Pausar', intent: 'secondary' },
        { to: 'Cancelada', label: 'Cancelar', intent: 'danger' },
      ];
    case 'Concluída':
      if (!canReopenCompletedActivity(role)) {
        return [];
      }
      return [
        {
          to: 'Em andamento',
          label: 'Reabrir',
          intent: 'secondary',
          requiresReopenJustification: true,
        },
      ];
    case 'Cancelada':
      return [{ to: 'Pendente', label: 'Reativar', intent: 'secondary' }];
  }
}

export interface WorkflowFilter {
  search?: string;
  priority?: Priority | 'all';
  responsibleId?: string | 'all';
  includeCancelled?: boolean;
}

export interface WorkOrderWorkflowCard {
  workOrder: WorkOrder;
  computedProgress: number;
  totalActivities: number;
  closedActivities: number;
  pendingActivities: Activity[];
  canComplete: boolean;
  linkedEquipmentCodes: string[];
  transitions: WorkOrderTransitionOption[];
}

export interface WorkOrderWorkflowColumn {
  stage: WorkflowStageMeta<WorkOrderStatus>;
  items: WorkOrderWorkflowCard[];
}

export interface ActivityWorkflowCard {
  activity: Activity;
  workOrderNumber: string;
  workOrderTitle: string;
  linkedEquipment: Array<{ id: string; code: string; name: string }>;
  overdue: boolean;
  dueSoon: boolean;
  transitions: ActivityTransitionOption[];
}

export interface ActivityWorkflowColumn {
  stage: WorkflowStageMeta<ActivityStatus>;
  items: ActivityWorkflowCard[];
  overdueCount: number;
}

export interface OperationalLifecycleSummary {
  activeEquipmentCount: number;
  openWorkOrdersCount: number;
  inProgressWorkOrdersCount: number;
  completedWorkOrdersCount: number;
  pendingActivitiesCount: number;
  inProgressActivitiesCount: number;
  completedActivitiesCount: number;
  overdueActivitiesCount: number;
  blockedWorkOrdersCount: number;
}

const PRIORITY_RANK: Record<Priority, number> = {
  Crítica: 0,
  Alta: 1,
  Média: 2,
  Baixa: 3,
};

function matchesText(haystack: string, query: string): boolean {
  if (!query) return true;
  return haystack.toLowerCase().includes(query);
}

/**
 * Constrói o quadro de workflow de Ordens de Trabalho com progresso calculado
 * e avaliação em tempo real da Regra 5 (bloqueio por atividades abertas).
 */
export function buildWorkOrderWorkflowBoard(params: {
  workOrders: ReadonlyArray<WorkOrder>;
  activities: ReadonlyArray<Activity>;
  links: ReadonlyArray<ActivityEquipment>;
  equipment: ReadonlyArray<Equipment>;
  role: UserRole | null | undefined;
  filter?: WorkflowFilter;
}): WorkOrderWorkflowColumn[] {
  const { workOrders, activities, links, equipment, role, filter } = params;
  const search = (filter?.search ?? '').trim().toLowerCase();
  const priorityFilter = filter?.priority ?? 'all';
  const respFilter = filter?.responsibleId ?? 'all';
  const includeCancelled = Boolean(filter?.includeCancelled);

  const equipmentById = new Map<string, Equipment>();
  for (const eq of equipment) {
    if (!eq.deletedAt) equipmentById.set(eq.id, eq);
  }

  const activitiesByWo = new Map<string, Activity[]>();
  for (const act of activities) {
    if (act.deletedAt) continue;
    const list = activitiesByWo.get(act.workOrderId) ?? [];
    list.push(act);
    activitiesByWo.set(act.workOrderId, list);
  }

  const eqIdsByActivity = new Map<string, string[]>();
  for (const link of links) {
    if (link.deletedAt) continue;
    const list = eqIdsByActivity.get(link.activityId) ?? [];
    list.push(link.equipmentId);
    eqIdsByActivity.set(link.activityId, list);
  }

  const cardsByStatus = new Map<WorkOrderStatus, WorkOrderWorkflowCard[]>();
  for (const stage of WORK_ORDER_WORKFLOW_STAGES) {
    cardsByStatus.set(stage.status, []);
  }

  for (const wo of workOrders) {
    if (wo.deletedAt) continue;
    if (!includeCancelled && wo.status === 'Cancelada') continue;
    if (priorityFilter !== 'all' && wo.priority !== priorityFilter) continue;
    if (respFilter !== 'all' && wo.responsibleId !== respFilter) continue;

    const woActivities = activitiesByWo.get(wo.id) ?? [];
    const eqCodesSet = new Set<string>();
    for (const act of woActivities) {
      const eqIds = eqIdsByActivity.get(act.id) ?? [];
      for (const eqId of eqIds) {
        const eq = equipmentById.get(eqId);
        if (eq) eqCodesSet.add(eq.code);
      }
    }
    const linkedEquipmentCodes = Array.from(eqCodesSet).sort();

    const searchable = `${wo.provisionalNumber} ${wo.title} ${wo.interventionType} ${linkedEquipmentCodes.join(' ')}`;
    if (!matchesText(searchable, search)) continue;

    const completion = checkWorkOrderCanComplete(woActivities);
    const closedActivities = woActivities.length - completion.pendingActivities.length;

    const card: WorkOrderWorkflowCard = {
      workOrder: wo,
      computedProgress: computeWorkOrderProgress(woActivities),
      totalActivities: woActivities.length,
      closedActivities,
      pendingActivities: completion.pendingActivities,
      canComplete: completion.canComplete,
      linkedEquipmentCodes,
      transitions: getWorkOrderTransitions(wo.status, role),
    };

    cardsByStatus.get(wo.status)?.push(card);
  }

  const visibleStages = WORK_ORDER_WORKFLOW_STAGES.filter(
    (s) => includeCancelled || s.status !== 'Cancelada'
  );

  return visibleStages.map((stage) => {
    const items = (cardsByStatus.get(stage.status) ?? []).sort((a, b) => {
      const pDiff = PRIORITY_RANK[a.workOrder.priority] - PRIORITY_RANK[b.workOrder.priority];
      if (pDiff !== 0) return pDiff;
      return b.workOrder.updatedAt.localeCompare(a.workOrder.updatedAt);
    });
    return { stage, items };
  });
}

/**
 * Constrói o quadro de workflow de Atividades com atraso calculado (Regra 6),
 * equipamentos vinculados e transições permitidas por perfil (Regra 4 + Seção 6.2).
 */
export function buildActivityWorkflowBoard(params: {
  activities: ReadonlyArray<Activity>;
  workOrders: ReadonlyArray<WorkOrder>;
  links: ReadonlyArray<ActivityEquipment>;
  equipment: ReadonlyArray<Equipment>;
  role: UserRole | null | undefined;
  filter?: WorkflowFilter;
  referenceDate?: Date;
}): ActivityWorkflowColumn[] {
  const {
    activities,
    workOrders,
    links,
    equipment,
    role,
    filter,
    referenceDate = new Date(),
  } = params;

  const search = (filter?.search ?? '').trim().toLowerCase();
  const priorityFilter = filter?.priority ?? 'all';
  const respFilter = filter?.responsibleId ?? 'all';
  const includeCancelled = Boolean(filter?.includeCancelled);

  const woById = new Map<string, WorkOrder>();
  for (const wo of workOrders) {
    if (!wo.deletedAt) woById.set(wo.id, wo);
  }

  const equipmentById = new Map<string, Equipment>();
  for (const eq of equipment) {
    if (!eq.deletedAt) equipmentById.set(eq.id, eq);
  }

  const eqByActivity = new Map<string, Array<{ id: string; code: string; name: string }>>();
  for (const link of links) {
    if (link.deletedAt) continue;
    const eq = equipmentById.get(link.equipmentId);
    if (!eq) continue;
    const list = eqByActivity.get(link.activityId) ?? [];
    list.push({ id: eq.id, code: eq.code, name: eq.name });
    eqByActivity.set(link.activityId, list);
  }

  const cardsByStatus = new Map<ActivityStatus, ActivityWorkflowCard[]>();
  for (const stage of ACTIVITY_WORKFLOW_STAGES) {
    cardsByStatus.set(stage.status, []);
  }

  for (const act of activities) {
    if (act.deletedAt) continue;
    if (!includeCancelled && act.status === 'Cancelada') continue;
    if (priorityFilter !== 'all' && act.priority !== priorityFilter) continue;
    if (respFilter !== 'all' && act.responsibleId !== respFilter) continue;

    const wo = woById.get(act.workOrderId);
    const workOrderNumber = wo?.provisionalNumber ?? '—';
    const workOrderTitle = wo?.title ?? 'OT indisponível';
    const linkedEquipment = (eqByActivity.get(act.id) ?? []).sort((a, b) =>
      a.code.localeCompare(b.code)
    );

    const searchable = `${act.title} ${workOrderNumber} ${workOrderTitle} ${linkedEquipment
      .map((e) => `${e.code} ${e.name}`)
      .join(' ')}`;
    if (!matchesText(searchable, search)) continue;

    const card: ActivityWorkflowCard = {
      activity: act,
      workOrderNumber,
      workOrderTitle,
      linkedEquipment,
      overdue: isActivityOverdue(act, referenceDate),
      dueSoon: isActivityDueSoon(act, referenceDate),
      transitions: getActivityTransitions(act.status, role),
    };

    cardsByStatus.get(act.status)?.push(card);
  }

  const visibleStages = ACTIVITY_WORKFLOW_STAGES.filter(
    (s) => includeCancelled || s.status !== 'Cancelada'
  );

  return visibleStages.map((stage) => {
    const items = (cardsByStatus.get(stage.status) ?? []).sort((a, b) => {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
      const pDiff = PRIORITY_RANK[a.activity.priority] - PRIORITY_RANK[b.activity.priority];
      if (pDiff !== 0) return pDiff;
      return b.activity.updatedAt.localeCompare(a.activity.updatedAt);
    });
    const overdueCount = items.filter((item) => item.overdue).length;
    return { stage, items, overdueCount };
  });
}

/**
 * Sumário do ciclo operacional de ponta a ponta (Equipamentos -> OTs -> Atividades -> Encerramento).
 */
export function computeOperationalLifecycleSummary(params: {
  equipment: ReadonlyArray<Equipment>;
  workOrders: ReadonlyArray<WorkOrder>;
  activities: ReadonlyArray<Activity>;
  referenceDate?: Date;
}): OperationalLifecycleSummary {
  const { equipment, workOrders, activities, referenceDate = new Date() } = params;

  const activeEquipmentCount = equipment.filter(
    (e) => !e.deletedAt && e.status === 'Ativo'
  ).length;
  const activeWos = workOrders.filter((w) => !w.deletedAt);
  const activeActs = activities.filter((a) => !a.deletedAt);

  const actsByWo = new Map<string, Activity[]>();
  for (const act of activeActs) {
    const list = actsByWo.get(act.workOrderId) ?? [];
    list.push(act);
    actsByWo.set(act.workOrderId, list);
  }

  let blockedWorkOrdersCount = 0;
  for (const wo of activeWos) {
    if (wo.status === 'Aberta' || wo.status === 'Em andamento') {
      const check = checkWorkOrderCanComplete(actsByWo.get(wo.id) ?? []);
      if (!check.canComplete) blockedWorkOrdersCount += 1;
    }
  }

  return {
    activeEquipmentCount,
    openWorkOrdersCount: activeWos.filter((w) => w.status === 'Aberta').length,
    inProgressWorkOrdersCount: activeWos.filter((w) => w.status === 'Em andamento').length,
    completedWorkOrdersCount: activeWos.filter((w) => w.status === 'Concluída').length,
    pendingActivitiesCount: activeActs.filter((a) => a.status === 'Pendente').length,
    inProgressActivitiesCount: activeActs.filter((a) => a.status === 'Em andamento').length,
    completedActivitiesCount: activeActs.filter((a) => a.status === 'Concluída').length,
    overdueActivitiesCount: activeActs.filter((a) => isActivityOverdue(a, referenceDate)).length,
    blockedWorkOrdersCount,
  };
}
