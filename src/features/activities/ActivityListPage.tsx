import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Camera, Plus } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { ReportExportActions } from '../../components/shared/ReportExportActions';
import { EmptyState, LoadingState } from '../../components/ui/EmptyState';
import { ActivityStatusText, PriorityText } from '../../components/ui/StatusDisplay';
import { useToast } from '../../components/ui/ToastProvider';
import { ACTIVITY_STATUSES, type ActivityStatus } from '../../domain/enums';
import { hasPermission } from '../../domain/permissions';
import { buildActivitiesReportDataset } from '../../domain/reportFormatters';
import {
  formatDateBR,
  isActivityDueSoon,
  isActivityOverdue,
} from '../../domain/rules';
import { activityService } from '../../services/ActivityService';
import {
  useActivitiesList,
  useActivityLinksList,
  useAttachmentCounts,
  useEquipmentList,
  useUserDirectory,
  useWorkOrderList,
} from '../../services/queries';
import {
  emitterFromSession,
  exportTableToCsv,
  exportTableToPdf,
} from '../../services/reportExportService';

export const ActivityListPage: React.FC = () => {
  const { session } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast } = useToast();

  const [woFilter, setWoFilter] = useState(searchParams.get('workOrderId') ?? '');
  const [responsibleFilter, setResponsibleFilter] = useState(
    searchParams.get('responsibleId') ?? ''
  );
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') ?? '');
  const [equipmentFilter, setEquipmentFilter] = useState(
    searchParams.get('equipmentId') ?? ''
  );
  const [onlyOverdue, setOnlyOverdue] = useState(searchParams.get('overdue') === '1');
  const [onlyDueSoon, setOnlyDueSoon] = useState(searchParams.get('dueSoon') === '1');

  const activities = useActivitiesList(session);
  const workOrders = useWorkOrderList(session) ?? [];
  const equipmentList = useEquipmentList(session) ?? [];
  const links = useActivityLinksList(session) ?? [];
  const users = useUserDirectory() ?? [];
  const photoCounts = useAttachmentCounts(session, 'activities') ?? {};

  const woMap = useMemo(() => new Map(workOrders.map((w) => [w.id, w])), [workOrders]);
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u.fullName])), [users]);
  const eqMap = useMemo(() => new Map(equipmentList.map((e) => [e.id, e])), [equipmentList]);

  const eqIdsByActivity = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const l of links) {
      const list = map.get(l.activityId) ?? [];
      list.push(l.equipmentId);
      map.set(l.activityId, list);
    }
    return map;
  }, [links]);

  const filtered = useMemo(() => {
    const now = new Date();
    return (activities ?? []).filter((act) => {
      if (woFilter && act.workOrderId !== woFilter) return false;
      if (responsibleFilter && act.responsibleId !== responsibleFilter) return false;
      if (statusFilter && act.status !== statusFilter) return false;
      if (equipmentFilter) {
        const linkedIds = eqIdsByActivity.get(act.id) ?? [];
        if (!linkedIds.includes(equipmentFilter)) return false;
      }
      if (onlyOverdue && !isActivityOverdue(act, now)) return false;
      if (onlyDueSoon && !isActivityDueSoon(act, now)) return false;
      return true;
    });
  }, [
    activities,
    woFilter,
    responsibleFilter,
    statusFilter,
    equipmentFilter,
    onlyOverdue,
    onlyDueSoon,
    eqIdsByActivity,
  ]);

  if (!session) return null;
  if (activities === undefined) return <LoadingState label="Carregando atividades..." />;

  const canCreate = hasPermission(session.role, 'activities', 'create');
  const canEdit = hasPermission(session.role, 'activities', 'edit');

  const handleQuickProgress = async (
    actId: string,
    nextProgress: number,
    currentStatus: ActivityStatus
  ) => {
    try {
      const nextStatus: ActivityStatus =
        nextProgress === 100
          ? 'Concluída'
          : nextProgress > 0 && currentStatus === 'Pendente'
            ? 'Em andamento'
            : currentStatus;
      await activityService.quickUpdateProgressAndStatus(session, actId, {
        progress: nextProgress,
        status: nextStatus,
      });
      showToast(`Progresso atualizado para ${nextProgress}%.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar progresso.', 'error');
    }
  };

  const clearFilters = () => {
    setWoFilter('');
    setResponsibleFilter('');
    setStatusFilter('');
    setEquipmentFilter('');
    setOnlyOverdue(false);
    setOnlyDueSoon(false);
    setSearchParams({});
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Atividades</h1>
          <p className="mt-0.5 text-sm text-slate-600 tabular-nums">
            {filtered.length} atividade(s) exibida(s) de {activities.length} ativa(s).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ReportExportActions
            testIdPrefix="activities-export"
            disabled={filtered.length === 0}
            onExportCsv={async () => {
              try {
                const eqLabels = new Map<string, string>();
                for (const [actId, eqIds] of eqIdsByActivity.entries()) {
                  eqLabels.set(
                    actId,
                    eqIds
                      .map((id) => {
                        const eq = eqMap.get(id);
                        return eq ? eq.tag || eq.code : '';
                      })
                      .filter(Boolean)
                      .join(', '),
                  );
                }
                const appliedFilters: Array<{ label: string; value: string }> = [];
                if (woFilter) {
                  appliedFilters.push({
                    label: 'OT',
                    value: woMap.get(woFilter)?.provisionalNumber ?? woFilter,
                  });
                }
                if (responsibleFilter) {
                  appliedFilters.push({
                    label: 'Responsável',
                    value: userMap.get(responsibleFilter) ?? responsibleFilter,
                  });
                }
                if (statusFilter) appliedFilters.push({ label: 'Status', value: statusFilter });
                if (equipmentFilter) {
                  const eq = eqMap.get(equipmentFilter);
                  appliedFilters.push({
                    label: 'Equipamento',
                    value: eq ? `${eq.code} — ${eq.name}` : equipmentFilter,
                  });
                }
                if (onlyOverdue) appliedFilters.push({ label: 'Prazo', value: 'Somente atrasadas' });
                if (onlyDueSoon) appliedFilters.push({ label: 'Prazo', value: 'Vencendo em 3 dias' });

                const ds = buildActivitiesReportDataset(filtered, woMap, userMap, eqLabels, {
                  appliedFilters,
                  photoCounts,
                });
                const res = await exportTableToCsv(ds);
                showToast(
                  `CSV ${res.fileName} salvo na ${res.savedLocation} (${res.rowCount} atividade(s)).`,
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
                const eqLabels = new Map<string, string>();
                for (const [actId, eqIds] of eqIdsByActivity.entries()) {
                  eqLabels.set(
                    actId,
                    eqIds
                      .map((id) => {
                        const eq = eqMap.get(id);
                        return eq ? eq.tag || eq.code : '';
                      })
                      .filter(Boolean)
                      .join(', '),
                  );
                }
                const appliedFilters: Array<{ label: string; value: string }> = [];
                if (woFilter) {
                  appliedFilters.push({
                    label: 'OT',
                    value: woMap.get(woFilter)?.provisionalNumber ?? woFilter,
                  });
                }
                if (responsibleFilter) {
                  appliedFilters.push({
                    label: 'Responsável',
                    value: userMap.get(responsibleFilter) ?? responsibleFilter,
                  });
                }
                if (statusFilter) appliedFilters.push({ label: 'Status', value: statusFilter });
                if (equipmentFilter) {
                  const eq = eqMap.get(equipmentFilter);
                  appliedFilters.push({
                    label: 'Equipamento',
                    value: eq ? `${eq.code} — ${eq.name}` : equipmentFilter,
                  });
                }
                if (onlyOverdue) appliedFilters.push({ label: 'Prazo', value: 'Somente atrasadas' });
                if (onlyDueSoon) appliedFilters.push({ label: 'Prazo', value: 'Vencendo em 3 dias' });

                const ds = buildActivitiesReportDataset(filtered, woMap, userMap, eqLabels, {
                  appliedFilters,
                  photoCounts,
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
              to="/activities/new"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nova atividade</span>
            </Link>
          )}
        </div>
      </div>

      {/* Filtros */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <select
            value={woFilter}
            onChange={(e) => setWoFilter(e.target.value)}
            aria-label="Filtrar por ordem de trabalho"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
          >
            <option value="">Todas as OTs</option>
            {workOrders.map((wo) => (
              <option key={wo.id} value={wo.id}>
                {wo.provisionalNumber} — {wo.title}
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

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filtrar por status"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
          >
            <option value="">Todos os status</option>
            {ACTIVITY_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={equipmentFilter}
            onChange={(e) => setEquipmentFilter(e.target.value)}
            aria-label="Filtrar por equipamento"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
          >
            <option value="">Todos os equipamentos</option>
            {equipmentList.map((eq) => (
              <option key={eq.id} value={eq.id}>
                {eq.code} — {eq.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={onlyOverdue}
                onChange={(e) => {
                  setOnlyOverdue(e.target.checked);
                  if (e.target.checked) setOnlyDueSoon(false);
                }}
                className="h-4 w-4 rounded border-slate-300 accent-[#0E5A6D]"
              />
              <span>Somente atrasadas</span>
            </label>

            <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={onlyDueSoon}
                onChange={(e) => {
                  setOnlyDueSoon(e.target.checked);
                  if (e.target.checked) setOnlyOverdue(false);
                }}
                className="h-4 w-4 rounded border-slate-300 accent-[#0E5A6D]"
              />
              <span>Próximas do vencimento (7 dias)</span>
            </label>
          </div>

          {(woFilter ||
            responsibleFilter ||
            statusFilter ||
            equipmentFilter ||
            onlyOverdue ||
            onlyDueSoon) && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-[#0E5A6D] hover:underline"
            >
              Limpar filtros
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Nenhuma atividade encontrada"
          description={
            activities.length === 0
              ? 'Crie uma Ordem de Trabalho e cadastre atividades técnicas vinculando os equipamentos envolvidos.'
              : 'Ajuste os filtros para exibir outras atividades.'
          }
          action={
            canCreate && workOrders.length > 0 && activities.length === 0 ? (
              <Link
                to="/activities/new"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Criar atividade</span>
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
                  <th className="px-4 py-3">Atividade / OT</th>
                  <th className="px-4 py-3">Equipamentos</th>
                  <th className="px-4 py-3">Responsável</th>
                  <th className="px-4 py-3">Prazo</th>
                  <th className="px-4 py-3">Progresso</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((act) => {
                  const wo = woMap.get(act.workOrderId);
                  const linkedEqCodes = (eqIdsByActivity.get(act.id) ?? [])
                    .map((eqId) => eqMap.get(eqId)?.code)
                    .filter((c): c is string => Boolean(c));
                  const photoCount = photoCounts[act.id] ?? 0;
                  return (
                    <tr key={act.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <Link
                          to={`/activities/${act.id}`}
                          className="font-medium text-slate-900 hover:text-[#0E5A6D]"
                        >
                          {act.title}
                        </Link>
                        {wo && (
                          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-xs text-slate-500">
                            <span>{wo.provisionalNumber}</span>
                            <span aria-hidden="true">·</span>
                            <PriorityText priority={act.priority} />
                            {photoCount > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span
                                  className="inline-flex items-center gap-1 font-sans text-slate-600 tabular-nums"
                                  title={`${photoCount} foto(s) registrada(s)`}
                                >
                                  <Camera className="h-3 w-3" aria-hidden="true" />
                                  {photoCount}
                                </span>
                              </>
                            )}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {linkedEqCodes.length > 0 ? linkedEqCodes.join(', ') : '—'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {userMap.get(act.responsibleId) ?? '—'}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateBR(act.plannedDeadline)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#0E5A6D] tabular-nums whitespace-nowrap">
                        {act.progress}%
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <ActivityStatusText
                          status={act.status}
                          overdue={isActivityOverdue(act)}
                          dueSoon={isActivityDueSoon(act)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Cards Mobile com atualização rápida de progresso */}
          <div className="space-y-3 md:hidden">
            {filtered.map((act) => {
              const wo = woMap.get(act.workOrderId);
              const linkedEqCodes = (eqIdsByActivity.get(act.id) ?? [])
                .map((eqId) => eqMap.get(eqId)?.code)
                .filter((c): c is string => Boolean(c));
              const photoCount = photoCounts[act.id] ?? 0;
              return (
                <div
                  key={act.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
                >
                  <Link to={`/activities/${act.id}`} className="block">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-[#0E5A6D]">
                        {wo?.provisionalNumber ?? 'OT'}
                      </span>
                      <ActivityStatusText
                        status={act.status}
                        overdue={isActivityOverdue(act)}
                        dueSoon={isActivityDueSoon(act)}
                      />
                    </div>
                    <h2 className="mt-1 text-sm font-semibold text-slate-900">
                      {act.title}
                    </h2>
                    <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500">
                      <span>{userMap.get(act.responsibleId) ?? '—'}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Prazo:{' '}
                        <span className="tabular-nums">
                          {formatDateBR(act.plannedDeadline)}
                        </span>
                      </span>
                      {photoCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-slate-600 tabular-nums">
                            <Camera className="h-3 w-3" aria-hidden="true" />
                            {photoCount} foto(s)
                          </span>
                        </>
                      )}
                    </p>
                    {linkedEqCodes.length > 0 && (
                      <p className="mt-1 font-mono text-xs text-slate-600">
                        Equip.: {linkedEqCodes.join(', ')}
                      </p>
                    )}
                  </Link>

                  {canEdit && act.status !== 'Concluída' && act.status !== 'Cancelada' && (
                    <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                      <span className="text-xs font-medium text-slate-600 tabular-nums">
                        Progresso: {act.progress}%
                      </span>
                      <div className="flex items-center gap-1.5">
                        {[25, 50, 75, 100].map((val) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => void handleQuickProgress(act.id, val, act.status)}
                            className={`min-h-[36px] min-w-[40px] rounded-md border px-2 text-xs font-semibold tabular-nums ${
                              act.progress === val
                                ? 'border-[#0E5A6D] bg-[#0E5A6D] text-white'
                                : 'border-slate-300 bg-white text-slate-700'
                            }`}
                          >
                            {val}%
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
