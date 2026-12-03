import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Plus,
  Search,
} from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { EmptyState, LoadingState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import { PriorityText } from '../../components/ui/StatusDisplay';
import { useToast } from '../../components/ui/ToastProvider';
import {
  PRIORITIES,
  type ActivityStatus,
  type Priority,
} from '../../domain/enums';
import { hasPermission } from '../../domain/permissions';
import { formatDateBR } from '../../domain/rules';
import type { Activity, WorkOrder } from '../../domain/types';
import {
  buildActivityWorkflowBoard,
  buildWorkOrderWorkflowBoard,
  computeOperationalLifecycleSummary,
  type ActivityTransitionOption,
  type WorkOrderTransitionOption,
} from '../../domain/workflow';
import { activityService } from '../../services/ActivityService';
import {
  useActivitiesList,
  useActivityLinksList,
  useEquipmentList,
  useUserDirectory,
  useWorkOrderList,
} from '../../services/queries';
import {
  WorkOrderCompletionBlockedError,
  workOrderService,
} from '../../services/WorkOrderService';
import { WorkflowRulesDiagram } from './WorkflowRulesDiagram';

type WorkflowTab = 'activities' | 'workOrders' | 'rules';

function transitionButtonClass(intent: 'primary' | 'secondary' | 'danger'): string {
  switch (intent) {
    case 'primary':
      return 'border-[#0E5A6D] bg-[#0E5A6D] text-white hover:bg-[#0B4A5B]';
    case 'danger':
      return 'border-red-200 bg-white text-red-700 hover:bg-red-50';
    default:
      return 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50';
  }
}

export const WorkflowPage: React.FC = () => {
  const { session } = useAuth();
  const { showToast } = useToast();

  const equipment = useEquipmentList(session);
  const workOrders = useWorkOrderList(session);
  const activities = useActivitiesList(session);
  const links = useActivityLinksList(session);
  const users = useUserDirectory() ?? [];

  const [activeTab, setActiveTab] = useState<WorkflowTab>('activities');
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<Priority | 'all'>('all');
  const [responsibleFilter, setResponsibleFilter] = useState<string>('all');
  const [includeCancelled, setIncludeCancelled] = useState(false);

  // Estado de execução em andamento para evitar cliques duplicados
  const [busyRecordId, setBusyRecordId] = useState<string | null>(null);

  // Modal de justificativa para reabrir atividade concluída (Regra 4)
  const [reopenTarget, setReopenTarget] = useState<{
    activity: Activity;
    nextStatus: ActivityStatus;
  } | null>(null);
  const [reopenJustification, setReopenJustification] = useState('');
  const [reopenError, setReopenError] = useState<string | null>(null);

  // Alerta de bloqueio de conclusão de OT (Regra 5)
  const [blockedWoAlert, setBlockedWoAlert] = useState<{
    workOrder: WorkOrder;
    message: string;
    pendingActivities: Activity[];
  } | null>(null);

  const userNameMap = useMemo(
    () => new Map(users.map((u) => [u.id, u.fullName])),
    [users]
  );

  const filterObj = useMemo(
    () => ({
      search,
      priority: priorityFilter,
      responsibleId: responsibleFilter,
      includeCancelled,
    }),
    [search, priorityFilter, responsibleFilter, includeCancelled]
  );

  const lifecycleSummary = useMemo(
    () =>
      computeOperationalLifecycleSummary({
        equipment: equipment ?? [],
        workOrders: workOrders ?? [],
        activities: activities ?? [],
      }),
    [equipment, workOrders, activities]
  );

  const activityColumns = useMemo(
    () =>
      buildActivityWorkflowBoard({
        activities: activities ?? [],
        workOrders: workOrders ?? [],
        links: links ?? [],
        equipment: equipment ?? [],
        role: session?.role,
        filter: filterObj,
      }),
    [activities, workOrders, links, equipment, session?.role, filterObj]
  );

  const workOrderColumns = useMemo(
    () =>
      buildWorkOrderWorkflowBoard({
        workOrders: workOrders ?? [],
        activities: activities ?? [],
        links: links ?? [],
        equipment: equipment ?? [],
        role: session?.role,
        filter: filterObj,
      }),
    [workOrders, activities, links, equipment, session?.role, filterObj]
  );

  if (!session) return null;
  if (
    equipment === undefined ||
    workOrders === undefined ||
    activities === undefined ||
    links === undefined
  ) {
    return <LoadingState label="Carregando workflow operacional..." />;
  }

  const canCreateWO = hasPermission(session.role, 'workOrders', 'create');
  const canCreateActivity = hasPermission(session.role, 'activities', 'create');
  const hasActiveFilters =
    Boolean(search.trim()) ||
    priorityFilter !== 'all' ||
    responsibleFilter !== 'all' ||
    includeCancelled;

  const clearFilters = () => {
    setSearch('');
    setPriorityFilter('all');
    setResponsibleFilter('all');
    setIncludeCancelled(false);
  };

  const handleActivityTransition = async (
    activity: Activity,
    option: ActivityTransitionOption
  ) => {
    if (option.requiresReopenJustification) {
      setReopenTarget({ activity, nextStatus: option.to });
      setReopenJustification('');
      setReopenError(null);
      return;
    }

    setBusyRecordId(activity.id);
    try {
      await activityService.quickUpdateProgressAndStatus(session, activity.id, {
        status: option.to,
      });
      showToast(`Atividade "${activity.title}" movida para "${option.to}".`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao atualizar status da atividade.',
        'error'
      );
    } finally {
      setBusyRecordId(null);
    }
  };

  const handleConfirmReopen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reopenTarget) return;
    if (reopenJustification.trim().length < 5) {
      setReopenError('Informe uma justificativa com pelo menos 5 caracteres.');
      return;
    }

    setBusyRecordId(reopenTarget.activity.id);
    setReopenError(null);
    try {
      await activityService.quickUpdateProgressAndStatus(
        session,
        reopenTarget.activity.id,
        {
          status: reopenTarget.nextStatus,
          justification: reopenJustification.trim(),
        }
      );
      showToast(
        `Atividade "${reopenTarget.activity.title}" reaberta com justificativa auditada.`,
        'success'
      );
      setReopenTarget(null);
      setReopenJustification('');
    } catch (err) {
      setReopenError(err instanceof Error ? err.message : 'Erro ao reabrir atividade.');
    } finally {
      setBusyRecordId(null);
    }
  };

  const handleWorkOrderTransition = async (
    workOrder: WorkOrder,
    option: WorkOrderTransitionOption
  ) => {
    setBlockedWoAlert(null);
    setBusyRecordId(workOrder.id);
    try {
      await workOrderService.changeStatus(session, workOrder.id, option.to);
      showToast(
        `OT ${workOrder.provisionalNumber} movida para "${option.to}".`,
        'success'
      );
    } catch (err) {
      if (err instanceof WorkOrderCompletionBlockedError) {
        setBlockedWoAlert({
          workOrder,
          message: err.message,
          pendingActivities: err.pendingActivities,
        });
      } else {
        showToast(
          err instanceof Error ? err.message : 'Erro ao atualizar status da OT.',
          'error'
        );
      }
    } finally {
      setBusyRecordId(null);
    }
  };

  const totalVisibleActivities = activityColumns.reduce(
    (acc, col) => acc + col.items.length,
    0
  );
  const totalVisibleWorkOrders = workOrderColumns.reduce(
    (acc, col) => acc + col.items.length,
    0
  );

  return (
    <div className="space-y-6">
      {/* Cabeçalho da tela */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Workflow Operacional
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Execute transições de estado de Atividades e Ordens de Trabalho com validação local e
            auditoria automática.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canCreateActivity && (
            <Link
              to="/activities/new"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 whitespace-nowrap hover:bg-slate-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nova atividade</span>
            </Link>
          )}
          {canCreateWO && (
            <Link
              to="/work-orders/new"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white whitespace-nowrap hover:bg-[#0B4A5B]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nova OT</span>
            </Link>
          )}
        </div>
      </div>

      {/* Faixa do ciclo operacional ponta a ponta */}
      <section
        aria-label="Resumo do fluxo operacional"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Link
          to="/equipment"
          className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5 transition-colors hover:border-[#0E5A6D]/40"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">01. Equipamentos ativos</p>
            <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
              {lifecycleSummary.activeEquipmentCount}
            </p>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
        </Link>

        <button
          type="button"
          onClick={() => {
            setBlockedWoAlert(null);
            setActiveTab('workOrders');
          }}
          className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-left transition-colors hover:border-[#0E5A6D]/40"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">02. OTs em fluxo</p>
            <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
              {lifecycleSummary.openWorkOrdersCount + lifecycleSummary.inProgressWorkOrdersCount}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              {lifecycleSummary.openWorkOrdersCount} abertas ·{' '}
              {lifecycleSummary.inProgressWorkOrdersCount} em andamento
            </p>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => {
            setBlockedWoAlert(null);
            setActiveTab('activities');
          }}
          className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-left transition-colors hover:border-[#0E5A6D]/40"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">03. Atividades em aberto</p>
            <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
              {lifecycleSummary.pendingActivitiesCount +
                lifecycleSummary.inProgressActivitiesCount}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              {lifecycleSummary.overdueActivitiesCount > 0 ? (
                <span className="font-semibold text-red-700">
                  {lifecycleSummary.overdueActivitiesCount} atrasada(s)
                </span>
              ) : (
                'Sem atrasos'
              )}
            </p>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => {
            setBlockedWoAlert(null);
            setActiveTab('workOrders');
          }}
          className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-left transition-colors hover:border-[#0E5A6D]/40"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">04. Encerramento auditado</p>
            <p className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
              {lifecycleSummary.completedWorkOrdersCount}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              {lifecycleSummary.blockedWorkOrdersCount > 0
                ? `${lifecycleSummary.blockedWorkOrdersCount} OT(s) aguardando atividades`
                : 'Nenhuma OT bloqueada'}
            </p>
          </div>
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
        </button>
      </section>

      {/* Navegação por abas (segmented control) + Filtros */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="tablist"
            aria-label="Modos do Workflow"
            className="inline-flex w-full flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 sm:w-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'activities'}
              onClick={() => {
                setBlockedWoAlert(null);
                setActiveTab('activities');
              }}
              className={`min-h-[40px] flex-1 rounded-md px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors sm:flex-none ${
                activeTab === 'activities'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Atividades ({activities.filter((a) => !a.deletedAt).length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'workOrders'}
              onClick={() => {
                setBlockedWoAlert(null);
                setActiveTab('workOrders');
              }}
              className={`min-h-[40px] flex-1 rounded-md px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors sm:flex-none ${
                activeTab === 'workOrders'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Ordens de Trabalho ({workOrders.filter((w) => !w.deletedAt).length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'rules'}
              onClick={() => {
                setBlockedWoAlert(null);
                setActiveTab('rules');
              }}
              className={`min-h-[40px] flex-1 rounded-md px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors sm:flex-none ${
                activeTab === 'rules'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Regras do Fluxo
            </button>
          </div>

          {activeTab !== 'rules' && (
            <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 select-none">
              <input
                type="checkbox"
                checked={includeCancelled}
                onChange={(e) => setIncludeCancelled(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#0E5A6D] focus:ring-[#0E5A6D]"
              />
              <span>Mostrar coluna Canceladas</span>
            </label>
          )}
        </div>

        {activeTab !== 'rules' && (
          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar título, OT ou MQ..."
                aria-label="Filtrar itens do workflow"
                className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <select
              aria-label="Filtrar por prioridade"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as Priority | 'all')}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
            >
              <option value="all">Todas as prioridades</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  Prioridade: {p}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por responsável"
              value={responsibleFilter}
              onChange={(e) => setResponsibleFilter(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
            >
              <option value="all">Todos os responsáveis</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={clearFilters}
              disabled={!hasActiveFilters}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Limpar filtros
            </button>
          </div>
        )}
      </div>

      {/* Alerta da Regra 5 quando usuário tenta concluir OT com atividades abertas */}
      {blockedWoAlert && (
        <div
          role="alert"
          data-testid="workflow-rule5-alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-950 space-y-2"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2 font-semibold">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-red-700"
                aria-hidden="true"
              />
              <span>
                Conclusão bloqueada ({blockedWoAlert.workOrder.provisionalNumber}):{' '}
                {blockedWoAlert.message}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setBlockedWoAlert(null)}
              className="shrink-0 text-xs font-semibold text-red-800 underline"
            >
              Dispensar
            </button>
          </div>
          {blockedWoAlert.pendingActivities.length > 0 && (
            <ul className="list-disc space-y-1 pl-6 text-xs text-red-900">
              {blockedWoAlert.pendingActivities.map((act) => (
                <li key={act.id}>
                  <Link
                    to={`/activities/${act.id}`}
                    className="font-semibold underline hover:text-red-700"
                  >
                    {act.title}
                  </Link>{' '}
                  — {act.status} ({act.progress}%)
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Conteúdo das abas */}
      {activeTab === 'rules' ? (
        <WorkflowRulesDiagram />
      ) : activeTab === 'activities' ? (
        totalVisibleActivities === 0 ? (
          <EmptyState
            title={
              hasActiveFilters
                ? 'Nenhuma atividade corresponde aos filtros'
                : 'Nenhuma atividade cadastrada para o workflow'
            }
            description={
              hasActiveFilters
                ? 'Limpe ou ajuste os filtros acima para visualizar os cartões no quadro.'
                : 'Cadastre uma Ordem de Trabalho e suas atividades, ou carregue o cenário demonstrativo em Configurações.'
            }
            action={
              hasActiveFilters ? (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex min-h-[44px] items-center rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white"
                >
                  Limpar filtros
                </button>
              ) : canCreateActivity ? (
                <Link
                  to="/activities/new"
                  className="inline-flex min-h-[44px] items-center rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white"
                >
                  Criar primeira atividade
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div
            data-testid="workflow-activities-board"
            className={`grid grid-cols-1 gap-4 ${
              includeCancelled ? 'lg:grid-cols-2 2xl:grid-cols-4' : 'lg:grid-cols-3'
            }`}
          >
            {activityColumns.map((col) => (
              <section
                key={col.stage.status}
                data-testid={`workflow-col-${col.stage.status}`}
                aria-label={`Etapa ${col.stage.title}`}
                className="flex flex-col rounded-xl border border-slate-200 bg-white"
              >
                <header className="flex items-start justify-between gap-2 border-b border-slate-200 px-4 py-3.5">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      {col.stage.title}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">{col.stage.subtitle}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono text-base font-bold text-[#0E5A6D] tabular-nums">
                      {col.items.length}
                    </span>
                    {col.overdueCount > 0 && (
                      <p className="text-[11px] font-semibold text-red-700 tabular-nums">
                        {col.overdueCount} atras.
                      </p>
                    )}
                  </div>
                </header>

                <div className="flex-1 divide-y divide-slate-100">
                  {col.items.length === 0 ? (
                    <p className="px-4 py-8 text-center text-xs text-slate-400">
                      Nenhuma atividade nesta etapa.
                    </p>
                  ) : (
                    col.items.map((card) => {
                      const isBusy = busyRecordId === card.activity.id;
                      return (
                        <article
                          key={card.activity.id}
                          data-testid={`workflow-act-card-${card.activity.id}`}
                          className="p-4 space-y-3 hover:bg-slate-50/70 transition-colors"
                        >
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <Link
                              to={`/work-orders/${card.activity.workOrderId}`}
                              className="font-mono font-semibold text-[#0E5A6D] hover:underline"
                            >
                              {card.workOrderNumber}
                            </Link>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <PriorityText priority={card.activity.priority} />
                            {card.overdue && (
                              <>
                                <span className="text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                <span className="font-semibold text-red-700">Atrasada</span>
                              </>
                            )}
                            {!card.overdue && card.dueSoon && (
                              <>
                                <span className="text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                <span className="font-semibold text-amber-700">
                                  Vence em breve
                                </span>
                              </>
                            )}
                          </div>

                          <div>
                            <Link
                              to={`/activities/${card.activity.id}`}
                              className="text-sm font-semibold text-slate-900 hover:text-[#0E5A6D] hover:underline"
                            >
                              {card.activity.title}
                            </Link>
                            <p className="mt-1 text-xs text-slate-500">
                              Resp.: {userNameMap.get(card.activity.responsibleId) ?? '—'}
                              <span className="mx-1.5 text-slate-300" aria-hidden="true">
                                ·
                              </span>
                              Prazo:{' '}
                              <span className="font-mono tabular-nums">
                                {formatDateBR(card.activity.plannedDeadline)}
                              </span>
                            </p>
                            {card.linkedEquipment.length > 0 && (
                              <p className="mt-1 truncate text-xs text-slate-600">
                                Equip.:{' '}
                                <span className="font-mono text-slate-800">
                                  {card.linkedEquipment.map((e) => e.code).join(' · ')}
                                </span>
                              </p>
                            )}
                          </div>

                          {/* Barra de progresso */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-slate-500">
                              <span>Progresso</span>
                              <span className="font-mono font-semibold text-slate-800 tabular-nums">
                                {card.activity.progress}%
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full bg-[#0E5A6D] transition-all"
                                style={{ width: `${card.activity.progress}%` }}
                              />
                            </div>
                          </div>

                          {/* Ações de transição permitidas */}
                          {card.transitions.length > 0 && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              {card.transitions.map((opt) => (
                                <button
                                  key={opt.to}
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleActivityTransition(card.activity, opt)
                                  }
                                  aria-label={`${opt.label} — ${card.activity.title}`}
                                  className={`inline-flex min-h-[38px] items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-40 ${transitionButtonClass(
                                    opt.intent
                                  )}`}
                                >
                                  <span>{opt.label}</span>
                                  {opt.intent === 'primary' && (
                                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            ))}
          </div>
        )
      ) : totalVisibleWorkOrders === 0 ? (
        <EmptyState
          title={
            hasActiveFilters
              ? 'Nenhuma OT corresponde aos filtros'
              : 'Nenhuma Ordem de Trabalho cadastrada'
          }
          description={
            hasActiveFilters
              ? 'Limpe ou ajuste os filtros acima para visualizar as OTs no fluxo.'
              : 'Crie uma Ordem de Trabalho ou carregue os dados demonstrativos em Configurações.'
          }
          action={
            hasActiveFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex min-h-[44px] items-center rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white"
              >
                Limpar filtros
              </button>
            ) : canCreateWO ? (
              <Link
                to="/work-orders/new"
                className="inline-flex min-h-[44px] items-center rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white"
              >
                Nova OT
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div
          data-testid="workflow-workorders-board"
          className={`grid grid-cols-1 gap-4 ${
            includeCancelled ? 'lg:grid-cols-2 2xl:grid-cols-4' : 'lg:grid-cols-3'
          }`}
        >
          {workOrderColumns.map((col) => (
            <section
              key={col.stage.status}
              data-testid={`workflow-wo-col-${col.stage.status}`}
              aria-label={`Etapa OT ${col.stage.title}`}
              className="flex flex-col rounded-xl border border-slate-200 bg-white"
            >
              <header className="flex items-start justify-between gap-2 border-b border-slate-200 px-4 py-3.5">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">{col.stage.title}</h2>
                  <p className="mt-0.5 text-xs text-slate-500">{col.stage.subtitle}</p>
                </div>
                <span className="font-mono text-base font-bold text-[#0E5A6D] tabular-nums">
                  {col.items.length}
                </span>
              </header>

              <div className="flex-1 divide-y divide-slate-100">
                {col.items.length === 0 ? (
                  <p className="px-4 py-8 text-center text-xs text-slate-400">
                    Nenhuma OT nesta etapa.
                  </p>
                ) : (
                  col.items.map((card) => {
                    const isBusy = busyRecordId === card.workOrder.id;
                    return (
                      <article
                        key={card.workOrder.id}
                        data-testid={`workflow-wo-card-${card.workOrder.id}`}
                        className="p-4 space-y-3 hover:bg-slate-50/70 transition-colors"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-mono font-bold text-[#0E5A6D]">
                            {card.workOrder.provisionalNumber}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <PriorityText priority={card.workOrder.priority} />
                        </div>

                        <div>
                          <Link
                            to={`/work-orders/${card.workOrder.id}`}
                            className="text-sm font-semibold text-slate-900 hover:text-[#0E5A6D] hover:underline"
                          >
                            {card.workOrder.title}
                          </Link>
                          <p className="mt-1 text-xs text-slate-500">
                            {card.workOrder.interventionType}
                            <span className="mx-1.5 text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            Resp.: {userNameMap.get(card.workOrder.responsibleId) ?? '—'}
                          </p>
                          {card.linkedEquipmentCodes.length > 0 && (
                            <p className="mt-1 truncate text-xs text-slate-600">
                              Equip.:{' '}
                              <span className="font-mono text-slate-800">
                                {card.linkedEquipmentCodes.join(' · ')}
                              </span>
                            </p>
                          )}
                        </div>

                        {/* Progresso e prontidão da Regra 5 */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span className="tabular-nums">
                              Atividades: {card.closedActivities}/{card.totalActivities}
                            </span>
                            <span className="font-mono font-semibold text-slate-800 tabular-nums">
                              {card.computedProgress}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-[#0E5A6D] transition-all"
                              style={{ width: `${card.computedProgress}%` }}
                            />
                          </div>
                          {!card.canComplete && card.workOrder.status === 'Em andamento' && (
                            <p className="text-[11px] font-medium text-amber-800 tabular-nums">
                              Regra 5: {card.pendingActivities.length} atividade(s) aberta(s)
                              bloqueando conclusão
                            </p>
                          )}
                        </div>

                        {/* Ações de transição de OT */}
                        {card.transitions.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {card.transitions.map((opt) => (
                              <button
                                key={opt.to}
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleWorkOrderTransition(card.workOrder, opt)
                                }
                                aria-label={`${opt.label} — ${card.workOrder.provisionalNumber}`}
                                className={`inline-flex min-h-[38px] items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-40 ${transitionButtonClass(
                                  opt.intent
                                )}`}
                              >
                                <span>{opt.label}</span>
                                {opt.intent === 'primary' && (
                                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                      </article>
                    );
                  })
                )}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Modal de justificativa obrigatória para reabrir atividade concluída (Regra 4) */}
      <Modal
        open={Boolean(reopenTarget)}
        onClose={() => {
          setReopenTarget(null);
          setReopenError(null);
        }}
        title="Reabrir atividade concluída (Regra 4)"
      >
        <form onSubmit={handleConfirmReopen} className="space-y-4">
          <p className="text-sm text-slate-600">
            Você está reabrindo a atividade{' '}
            <span className="font-semibold text-slate-900">
              {reopenTarget?.activity.title}
            </span>{' '}
            para o status{' '}
            <span className="font-semibold text-[#0E5A6D]">{reopenTarget?.nextStatus}</span>.
            A justificativa ficará registrada no histórico de auditoria local.
          </p>

          {reopenError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
            >
              {reopenError}
            </div>
          )}

          <div>
            <label
              htmlFor="workflow-reopen-just"
              className="block text-sm font-medium text-slate-700"
            >
              Justificativa obrigatória *
            </label>
            <textarea
              id="workflow-reopen-just"
              required
              minLength={5}
              rows={3}
              value={reopenJustification}
              onChange={(e) => setReopenJustification(e.target.value)}
              placeholder="Descreva o motivo técnico da reabertura (mínimo 5 caracteres)..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReopenTarget(null)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busyRecordId !== null}
              className="min-h-[44px] rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
            >
              Confirmar reabertura
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
