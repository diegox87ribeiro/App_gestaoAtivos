import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { ReportExportActions } from '../../components/shared/ReportExportActions';
import { EmptyState, LoadingState } from '../../components/ui/EmptyState';
import { PriorityText, WorkOrderStatusText } from '../../components/ui/StatusDisplay';
import { useToast } from '../../components/ui/ToastProvider';
import {
  INTERVENTION_TYPES,
  PRIORITIES,
  WORK_ORDER_STATUSES,
} from '../../domain/enums';
import { hasPermission } from '../../domain/permissions';
import { buildWorkOrdersReportDataset } from '../../domain/reportFormatters';
import {
  computeWorkOrderProgress,
  formatDateBR,
  toDateOnlyString,
} from '../../domain/rules';
import {
  useActivitiesList,
  useUserDirectory,
  useWorkOrderList,
} from '../../services/queries';
import {
  emitterFromSession,
  exportTableToCsv,
  exportTableToPdf,
} from '../../services/reportExportService';

export const WorkOrderListPage: React.FC = () => {
  const { session } = useAuth();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') ?? '');
  const [priorityFilter, setPriorityFilter] = useState(searchParams.get('priority') ?? '');
  const [typeFilter, setTypeFilter] = useState(searchParams.get('type') ?? '');
  const [responsibleFilter, setResponsibleFilter] = useState(
    searchParams.get('responsibleId') ?? ''
  );
  const [dateFrom, setDateFrom] = useState(searchParams.get('dateFrom') ?? '');
  const [dateTo, setDateTo] = useState(searchParams.get('dateTo') ?? '');

  const workOrders = useWorkOrderList(session);
  const activities = useActivitiesList(session) ?? [];
  const users = useUserDirectory() ?? [];

  const userNameMap = useMemo(
    () => new Map(users.map((u) => [u.id, u.fullName])),
    [users]
  );

  const progressByWorkOrder = useMemo(() => {
    const map = new Map<string, { progress: number; count: number }>();
    const grouped = new Map<string, typeof activities>();
    for (const act of activities) {
      const list = grouped.get(act.workOrderId) ?? [];
      list.push(act);
      grouped.set(act.workOrderId, list);
    }
    for (const [woId, list] of grouped.entries()) {
      map.set(woId, {
        progress: computeWorkOrderProgress(list),
        count: list.length,
      });
    }
    return map;
  }, [activities]);

  const filtered = useMemo(() => {
    return (workOrders ?? []).filter((wo) => {
      if (statusFilter && wo.status !== statusFilter) return false;
      if (priorityFilter && wo.priority !== priorityFilter) return false;
      if (typeFilter && wo.interventionType !== typeFilter) return false;
      if (responsibleFilter && wo.responsibleId !== responsibleFilter) return false;
      if (dateFrom || dateTo) {
        const refDay =
          toDateOnlyString(wo.plannedEnd) ||
          toDateOnlyString(wo.plannedStart) ||
          toDateOnlyString(wo.openedAt);
        if (!refDay) return false;
        if (dateFrom && refDay < dateFrom) return false;
        if (dateTo && refDay > dateTo) return false;
      }
      return true;
    });
  }, [
    workOrders,
    statusFilter,
    priorityFilter,
    typeFilter,
    responsibleFilter,
    dateFrom,
    dateTo,
  ]);

  if (!session) return null;
  if (workOrders === undefined) {
    return <LoadingState label="Carregando ordens de trabalho..." />;
  }

  const canCreate = hasPermission(session.role, 'workOrders', 'create');

  const clearFilters = () => {
    setStatusFilter('');
    setPriorityFilter('');
    setTypeFilter('');
    setResponsibleFilter('');
    setDateFrom('');
    setDateTo('');
    setSearchParams({});
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Ordens de trabalho
          </h1>
          <p className="mt-0.5 text-sm text-slate-600 tabular-nums">
            {filtered.length} OT(s) exibida(s) de {workOrders.length} ativa(s).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ReportExportActions
            testIdPrefix="work-orders-export"
            disabled={filtered.length === 0}
            onExportCsv={async () => {
              try {
                const filters: Array<{ label: string; value: string }> = [];
                if (statusFilter) filters.push({ label: 'Status', value: statusFilter });
                if (priorityFilter) filters.push({ label: 'Prioridade', value: priorityFilter });
                if (typeFilter) filters.push({ label: 'Tipo', value: typeFilter });
                if (responsibleFilter) {
                  filters.push({
                    label: 'Responsável',
                    value: userNameMap.get(responsibleFilter) ?? responsibleFilter,
                  });
                }
                const ds = buildWorkOrdersReportDataset(filtered, activities, userNameMap, {
                  appliedFilters: filters,
                });
                const res = await exportTableToCsv(ds);
                showToast(
                  `CSV ${res.fileName} salvo na ${res.savedLocation} (${res.rowCount} OT(s)).`,
                  'success',
                );
              } catch (err) {
                showToast(
                  err instanceof Error ? err.message : 'Erro ao salvar CSV na pasta Downloads.',
                  'error',
                );
              }
            }}
            onExportPdf={async () => {
              try {
                const filters: Array<{ label: string; value: string }> = [];
                if (statusFilter) filters.push({ label: 'Status', value: statusFilter });
                if (priorityFilter) filters.push({ label: 'Prioridade', value: priorityFilter });
                if (typeFilter) filters.push({ label: 'Tipo', value: typeFilter });
                if (responsibleFilter) {
                  filters.push({
                    label: 'Responsável',
                    value: userNameMap.get(responsibleFilter) ?? responsibleFilter,
                  });
                }
                const ds = buildWorkOrdersReportDataset(filtered, activities, userNameMap, {
                  appliedFilters: filters,
                });
                const res = await exportTableToPdf(ds, emitterFromSession(session));
                showToast(`PDF ${res.fileName} salvo na ${res.savedLocation}.`, 'success');
              } catch (err) {
                showToast(
                  err instanceof Error ? err.message : 'Erro ao salvar PDF na pasta Downloads.',
                  'error',
                );
              }
            }}
          />

          {canCreate && (
            <Link
              to="/work-orders/new"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nova OT</span>
            </Link>
          )}
        </div>
      </div>

      {/* Filtros */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filtrar por status da OT"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
          >
            <option value="">Todos os status</option>
            {WORK_ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            aria-label="Filtrar por prioridade"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
          >
            <option value="">Todas as prioridades</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filtrar por tipo de intervenção"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
          >
            <option value="">Todos os tipos</option>
            {INTERVENTION_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            value={responsibleFilter}
            onChange={(e) => setResponsibleFilter(e.target.value)}
            aria-label="Filtrar por responsável"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
          >
            <option value="">Todos os responsáveis</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Período inicial"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
          />

          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Período final"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
          />
        </div>

        {(statusFilter ||
          priorityFilter ||
          typeFilter ||
          responsibleFilter ||
          dateFrom ||
          dateTo) && (
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-[#0E5A6D] hover:underline"
            >
              Limpar filtros
            </button>
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Nenhuma ordem de trabalho encontrada"
          description={
            workOrders.length === 0
              ? 'Crie a primeira Ordem de Trabalho para organizar atividades técnicas e vincular equipamentos.'
              : 'Ajuste os filtros aplicados para visualizar outras OTs.'
          }
          action={
            canCreate && workOrders.length === 0 ? (
              <Link
                to="/work-orders/new"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Criar primeira OT</span>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Tabela Desktop */}
          <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Nº provisório</th>
                  <th className="px-4 py-3">Título / Intervenção</th>
                  <th className="px-4 py-3">Responsável</th>
                  <th className="px-4 py-3">Prioridade</th>
                  <th className="px-4 py-3">Prazo</th>
                  <th className="px-4 py-3">Progresso</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((wo) => {
                  const prog = progressByWorkOrder.get(wo.id) ?? { progress: 0, count: 0 };
                  return (
                    <tr key={wo.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#0E5A6D] whitespace-nowrap">
                        <Link to={`/work-orders/${wo.id}`} className="hover:underline">
                          {wo.provisionalNumber}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          to={`/work-orders/${wo.id}`}
                          className="font-medium text-slate-900 hover:text-[#0E5A6D]"
                        >
                          {wo.title}
                        </Link>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {wo.interventionType}
                          {wo.isDemo && ' · Demonstrativo'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {userNameMap.get(wo.responsibleId) ?? '—'}
                      </td>
                      <td className="px-4 py-3">
                        <PriorityText priority={wo.priority} />
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateBR(wo.plannedEnd)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {prog.progress}% ({prog.count} ativ.)
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <WorkOrderStatusText status={wo.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Cards Mobile */}
          <div className="space-y-3 md:hidden">
            {filtered.map((wo) => {
              const prog = progressByWorkOrder.get(wo.id) ?? { progress: 0, count: 0 };
              return (
                <Link
                  key={wo.id}
                  to={`/work-orders/${wo.id}`}
                  className="block rounded-xl border border-slate-200 bg-white p-4 active:bg-slate-50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#0E5A6D]">
                      {wo.provisionalNumber}
                    </span>
                    <WorkOrderStatusText status={wo.status} />
                  </div>
                  <h2 className="mt-1 text-sm font-semibold text-slate-900">{wo.title}</h2>
                  <p className="mt-0.5 text-xs text-slate-500">{wo.interventionType}</p>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-600">
                    <div className="flex items-center gap-2">
                      <PriorityText priority={wo.priority} />
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        Prazo: {formatDateBR(wo.plannedEnd)}
                      </span>
                    </div>
                    <span className="font-mono font-semibold text-[#0E5A6D] tabular-nums">
                      {prog.progress}% ({prog.count})
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
