import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Edit3, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { ReportExportActions } from '../../components/shared/ReportExportActions';
import { EmptyState, LoadingState } from '../../components/ui/EmptyState';
import { ConfirmDeleteModal } from '../../components/ui/Modal';
import {
  ActivityStatusText,
  PriorityText,
  WorkOrderStatusText,
} from '../../components/ui/StatusDisplay';
import { useToast } from '../../components/ui/ToastProvider';
import {
  OPERATION_LABELS,
  WORK_ORDER_STATUSES,
  type WorkOrderStatus,
} from '../../domain/enums';
import { hasPermission } from '../../domain/permissions';
import { buildActivitiesReportDataset } from '../../domain/reportFormatters';
import {
  formatDateBR,
  formatDateTimeBR,
  isActivityDueSoon,
  isActivityOverdue,
} from '../../domain/rules';
import type { Activity } from '../../domain/types';
import { useUserDirectory, useWorkOrderDetail } from '../../services/queries';
import {
  emitterFromSession,
  exportTableToCsv,
  exportWorkOrderDetailPdf,
} from '../../services/reportExportService';
import {
  WorkOrderCompletionBlockedError,
  workOrderService,
} from '../../services/WorkOrderService';

export const WorkOrderDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const detail = useWorkOrderDetail(session, id);
  const users = useUserDirectory() ?? [];
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [blockingActivities, setBlockingActivities] = useState<Activity[]>([]);

  const userNameMap = useMemo(
    () => new Map(users.map((u) => [u.id, u.fullName])),
    [users]
  );

  if (!session) return null;
  if (detail === undefined) return <LoadingState label="Carregando ordem de trabalho..." />;
  if (!detail) {
    return (
      <EmptyState
        title="Ordem de trabalho não encontrada"
        description="Esta OT não existe ou foi excluída logicamente."
        action={
          <Link
            to="/work-orders"
            className="inline-flex min-h-[44px] items-center rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-medium text-white"
          >
            Voltar às OTs
          </Link>
        }
      />
    );
  }

  const { workOrder, activities, computedProgress, auditHistory } = detail;
  const canEdit = hasPermission(session.role, 'workOrders', 'edit');
  const canDelete = hasPermission(session.role, 'workOrders', 'delete');
  const canCreateActivity = hasPermission(session.role, 'activities', 'create');

  const handleStatusChange = async (nextStatus: WorkOrderStatus) => {
    if (nextStatus === workOrder.status) return;
    setStatusError(null);
    setBlockingActivities([]);
    try {
      await workOrderService.changeStatus(session, workOrder.id, nextStatus);
      showToast(`Status da OT alterado para "${nextStatus}".`, 'success');
    } catch (err) {
      if (err instanceof WorkOrderCompletionBlockedError) {
        setStatusError(err.message);
        setBlockingActivities(err.pendingActivities);
      } else {
        setStatusError(err instanceof Error ? err.message : 'Erro ao alterar status.');
      }
    }
  };

  const handleConfirmDelete = async (justification: string) => {
    const res = await workOrderService.softDelete(session, workOrder.id, justification);
    showToast(
      `OT excluída logicamente (${res.deletedActivities} atividade(s) e ${res.deletedLinks} vínculo(s) em cascata).`,
      'success'
    );
    navigate('/work-orders');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Link
            to="/work-orders"
            aria-label="Voltar para ordens de trabalho"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-[#0E5A6D]">
                {workOrder.provisionalNumber}
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <WorkOrderStatusText status={workOrder.status} />
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <PriorityText priority={workOrder.priority} />
            </div>
            <h1 className="mt-1 text-xl font-bold text-slate-900">{workOrder.title}</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              {workOrder.interventionType} · Número oficial: aguardando servidor (Etapa 3)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ReportExportActions
            testIdPrefix="work-order-detail-export"
            csvLabel="CSV Atividades"
            pdfLabel="Relatório PDF"
            onExportCsv={
              activities.length > 0
                ? async () => {
                    try {
                      const woLookup = new Map([[workOrder.id, workOrder]]);
                      const ds = buildActivitiesReportDataset(
                        activities,
                        woLookup,
                        userNameMap,
                        new Map(),
                        {
                          appliedFilters: [
                            { label: 'OT', value: workOrder.provisionalNumber },
                          ],
                        },
                      );
                      const res = await exportTableToCsv(ds);
                      showToast(
                        `CSV ${res.fileName} salvo na ${res.savedLocation} (${res.rowCount} atividade(s)).`,
                        'success',
                      );
                    } catch (err) {
                      showToast(
                        err instanceof Error
                          ? err.message
                          : 'Erro ao salvar CSV de atividades na pasta Downloads.',
                        'error',
                      );
                    }
                  }
                : undefined
            }
            onExportPdf={async () => {
              try {
                const res = await exportWorkOrderDetailPdf(
                  {
                    workOrder,
                    activities,
                    computedProgress,
                    auditHistory,
                    userNameMap,
                  },
                  emitterFromSession(session),
                );
                showToast(
                  `Relatório da OT ${res.fileName} salvo na ${res.savedLocation}.`,
                  'success',
                );
              } catch (err) {
                showToast(
                  err instanceof Error ? err.message : 'Erro ao salvar relatório PDF na pasta Downloads.',
                  'error',
                );
              }
            }}
          />
          {canCreateActivity && (
            <Link
              to={`/activities/new?workOrderId=${encodeURIComponent(workOrder.id)}`}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nova atividade</span>
            </Link>
          )}
          {canEdit && (
            <Link
              to={`/work-orders/${workOrder.id}/edit`}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              <Edit3 className="h-4 w-4" aria-hidden="true" />
              <span>Editar</span>
            </Link>
          )}
          {canDelete && (
            <button
              type="button"
              onClick={() => setDeleteOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-100"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Excluir</span>
            </button>
          )}
        </div>
      </div>

      {statusError && (
        <div
          role="alert"
          className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"
        >
          <div className="flex items-start gap-2 font-semibold">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
            <span>{statusError}</span>
          </div>
          {blockingActivities.length > 0 && (
            <ul className="list-disc space-y-1 pl-6 text-xs text-red-800">
              {blockingActivities.map((act) => (
                <li key={act.id}>
                  <Link to={`/activities/${act.id}`} className="font-semibold underline">
                    {act.title}
                  </Link>{' '}
                  — {act.status} ({act.progress}%)
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Resumo e progresso calculado */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex-1">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Progresso calculado da OT (média das atividades ativas)</span>
              <span className="font-mono text-sm text-[#0E5A6D] tabular-nums">
                {computedProgress}%
              </span>
            </div>
            <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#0E5A6D] transition-all"
                style={{ width: `${computedProgress}%` }}
              />
            </div>
          </div>

          {canEdit && (
            <div className="sm:w-56">
              <label
                htmlFor="wo-quick-status"
                className="block text-xs font-medium text-slate-600"
              >
                Alterar status da OT
              </label>
              <select
                id="wo-quick-status"
                value={workOrder.status}
                onChange={(e) => void handleStatusChange(e.target.value as WorkOrderStatus)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              >
                {WORK_ORDER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {workOrder.description && (
          <p className="text-sm text-slate-700">{workOrder.description}</p>
        )}

        <dl className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs text-slate-500">Solicitante</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {userNameMap.get(workOrder.requesterId) ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Responsável</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {userNameMap.get(workOrder.responsibleId) ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Período planejado</dt>
            <dd className="mt-0.5 font-mono text-xs font-medium text-slate-900 tabular-nums">
              {formatDateBR(workOrder.plannedStart)} → {formatDateBR(workOrder.plannedEnd)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Abertura / Encerramento real</dt>
            <dd className="mt-0.5 font-mono text-xs font-medium text-slate-900 tabular-nums">
              {formatDateBR(workOrder.openedAt)} / {formatDateBR(workOrder.actualEnd)}
            </dd>
          </div>
        </dl>
      </section>

      {/* Atividades da OT */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Atividades da OT ({activities.length})
          </h2>
          {canCreateActivity && (
            <Link
              to={`/activities/new?workOrderId=${encodeURIComponent(workOrder.id)}`}
              className="text-xs font-semibold text-[#0E5A6D] hover:underline"
            >
              + Adicionar atividade nesta OT
            </Link>
          )}
        </div>

        {activities.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">
            Nenhuma atividade cadastrada para esta ordem de trabalho.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {activities.map((act) => (
              <li key={act.id}>
                <Link
                  to={`/activities/${act.id}`}
                  className="flex flex-col gap-2 px-5 py-4 hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900">{act.title}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <ActivityStatusText
                        status={act.status}
                        overdue={isActivityOverdue(act)}
                        dueSoon={isActivityDueSoon(act)}
                      />
                      <span aria-hidden="true">·</span>
                      <span>{userNameMap.get(act.responsibleId) ?? '—'}</span>
                      {act.plannedDeadline && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            Prazo: {formatDateBR(act.plannedDeadline)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <PriorityText priority={act.priority} />
                    <span className="font-mono text-sm font-bold text-[#0E5A6D] tabular-nums">
                      {act.progress}%
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Histórico da OT */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Histórico de alterações da OT ({auditHistory.length})
          </h2>
        </div>
        <ul className="divide-y divide-slate-100 text-xs">
          {auditHistory.map((log) => (
            <li
              key={log.id}
              className="flex flex-wrap items-center justify-between gap-2 px-5 py-3"
            >
              <div>
                <span className="font-semibold text-slate-900">
                  {OPERATION_LABELS[log.operation]}
                </span>
                <span className="mx-2 text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-600">
                  {userNameMap.get(log.userId) ?? log.userId.slice(0, 8)}
                </span>
                {log.justification && (
                  <p className="mt-0.5 text-slate-500">
                    Justificativa: {log.justification}
                  </p>
                )}
              </div>
              <span className="font-mono text-slate-500 tabular-nums">
                {formatDateTimeBR(log.timestamp)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <ConfirmDeleteModal
        open={deleteOpen}
        title={`Excluir OT ${workOrder.provisionalNumber}`}
        description="Esta exclusão lógica também excluirá logicamente todas as atividades, subatividades e vínculos com equipamentos desta OT na mesma transação atômica."
        affectedLabel="Atividades que serão excluídas logicamente em cascata:"
        affectedItems={activities.map((a) => `${a.title} (${a.status})`)}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteOpen(false)}
      />
    </div>
  );
};
