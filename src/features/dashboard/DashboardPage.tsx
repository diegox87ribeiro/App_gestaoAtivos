import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Cpu,
  Database,
  PlayCircle,
  Plus,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { EmptyState, LoadingState } from '../../components/ui/EmptyState';
import { useToast } from '../../components/ui/ToastProvider';
import { hasPermission } from '../../domain/permissions';
import { settingsService } from '../../services/DashboardService';
import { useDashboardMetrics, useUserDirectory } from '../../services/queries';

export const DashboardPage: React.FC = () => {
  const { session } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [responsibleId, setResponsibleId] = useState('');
  const [loadingDemo, setLoadingDemo] = useState(false);

  const users = useUserDirectory() ?? [];
  const metrics = useDashboardMetrics(session, {
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    responsibleId: responsibleId || undefined,
  });

  if (!session) return null;

  const canManageSettings = hasPermission(session.role, 'settings', 'manageAll');
  const canCreateEquipment = hasPermission(session.role, 'equipment', 'create');
  const canCreateWO = hasPermission(session.role, 'workOrders', 'create');

  const handleLoadDemo = async () => {
    setLoadingDemo(true);
    try {
      const res = await settingsService.loadDemo(session);
      if (res.alreadyExists) {
        showToast('Os dados demonstrativos já estão carregados.', 'info');
      } else {
        showToast('Dados demonstrativos carregados com sucesso.', 'success');
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao carregar dados demonstrativos.',
        'error'
      );
    } finally {
      setLoadingDemo(false);
    }
  };

  if (metrics === undefined) {
    return <LoadingState label="Calculando indicadores locais..." />;
  }

  if (!metrics) {
    return <LoadingState />;
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho da página */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Dashboard Operacional
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Indicadores calculados em tempo real a partir dos registros locais no dispositivo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canCreateEquipment && (
            <Link
              to="/equipment/new"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Equipamento</span>
            </Link>
          )}
          {canCreateWO && (
            <Link
              to="/work-orders/new"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-medium text-white hover:bg-[#0B4A5B] whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nova OT</span>
            </Link>
          )}
        </div>
      </div>

      {/* Estado vazio quando não há nenhum registro de negócio no IndexedDB */}
      {!metrics.hasAnyBusinessData ? (
        <EmptyState
          title="Nenhum dado industrial cadastrado ainda"
          description="Comece cadastrando seus equipamentos, criando uma Ordem de Trabalho e vinculando atividades técnicas — ou carregue o cenário demonstrativo para explorar a Etapa 1."
          action={
            <div className="flex flex-wrap items-center justify-center gap-3">
              {canCreateEquipment && (
                <Link
                  to="/equipment/new"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Cadastrar primeiro equipamento</span>
                </Link>
              )}
              {canManageSettings && (
                <button
                  type="button"
                  onClick={() => void handleLoadDemo()}
                  disabled={loadingDemo}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#0E5A6D] bg-white px-4 py-2 text-sm font-semibold text-[#0E5A6D] hover:bg-[#E6F2F5] disabled:opacity-50"
                >
                  <PlayCircle className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {loadingDemo ? 'Carregando...' : 'Carregar dados demonstrativos'}
                  </span>
                </button>
              )}
            </div>
          }
        />
      ) : (
        <>
          {/* Filtros da Etapa 1: período (datas planejadas) e responsável */}
          <section
            aria-label="Filtros do dashboard"
            className="rounded-xl border border-slate-200 bg-white p-4"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="dash-date-from"
                  className="block text-xs font-medium text-slate-600"
                >
                  Período planejado (de)
                </label>
                <input
                  id="dash-date-from"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="dash-date-to"
                  className="block text-xs font-medium text-slate-600"
                >
                  Período planejado (até)
                </label>
                <input
                  id="dash-date-to"
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="dash-responsible"
                  className="block text-xs font-medium text-slate-600"
                >
                  Responsável
                </label>
                <select
                  id="dash-responsible"
                  value={responsibleId}
                  onChange={(e) => setResponsibleId(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
                >
                  <option value="">Todos os responsáveis</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName} ({u.employeeId})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                    setResponsibleId('');
                  }}
                  disabled={!dateFrom && !dateTo && !responsibleId}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Limpar filtros
                </button>
              </div>
            </div>
          </section>

          {/* Cards de indicadores reais clicáveis */}
          <section
            aria-label="Indicadores principais"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <button
              type="button"
              onClick={() => navigate('/equipment?status=Ativo')}
              data-testid="kpi-active-equipment"
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-[#0E5A6D]/50 hover:bg-slate-50/50"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Equipamentos ativos</span>
                <Cpu className="h-4 w-4 text-[#0E5A6D]" aria-hidden="true" />
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">
                {metrics.totalActiveEquipment}
              </p>
              <span className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#0E5A6D]">
                Ver equipamentos <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </button>

            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Ordens de trabalho</span>
                <Wrench className="h-4 w-4 text-[#0E5A6D]" aria-hidden="true" />
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => navigate('/work-orders?status=Aberta')}
                  data-testid="kpi-wo-open"
                  className="rounded-lg p-1.5 text-left hover:bg-slate-50"
                >
                  <p className="text-2xl font-bold text-blue-700 tabular-nums">
                    {metrics.openWorkOrders}
                  </p>
                  <p className="text-[11px] font-medium text-slate-600">Abertas</p>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/work-orders?status=Em%20andamento')}
                  data-testid="kpi-wo-in-progress"
                  className="rounded-lg p-1.5 text-left hover:bg-slate-50"
                >
                  <p className="text-2xl font-bold text-amber-700 tabular-nums">
                    {metrics.inProgressWorkOrders}
                  </p>
                  <p className="text-[11px] font-medium text-slate-600">Andamento</p>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/work-orders?status=Conclu%C3%ADda')}
                  data-testid="kpi-wo-completed"
                  className="rounded-lg p-1.5 text-left hover:bg-slate-50"
                >
                  <p className="text-2xl font-bold text-emerald-700 tabular-nums">
                    {metrics.completedWorkOrders}
                  </p>
                  <p className="text-[11px] font-medium text-slate-600">Concluídas</p>
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Prazos de atividades</span>
                <Clock className="h-4 w-4 text-[#0E5A6D]" aria-hidden="true" />
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => navigate('/activities?overdue=1')}
                  data-testid="kpi-activities-overdue"
                  className="rounded-lg p-1.5 text-left hover:bg-red-50/70"
                >
                  <p className="flex items-center gap-1 text-2xl font-bold text-red-700 tabular-nums">
                    {metrics.overdueActivities}
                    {metrics.overdueActivities > 0 && (
                      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                    )}
                  </p>
                  <p className="text-[11px] font-medium text-slate-600">Atrasadas</p>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/activities?dueSoon=1')}
                  data-testid="kpi-activities-due-soon"
                  className="rounded-lg p-1.5 text-left hover:bg-amber-50/70"
                >
                  <p className="text-2xl font-bold text-amber-700 tabular-nums">
                    {metrics.dueSoonActivities}
                  </p>
                  <p className="text-[11px] font-medium text-slate-600">Próx. 7 dias</p>
                </button>
              </div>
              <button
                type="button"
                onClick={() => navigate('/activities')}
                data-testid="kpi-activities-total"
                className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#0E5A6D] hover:underline"
              >
                Total: <span className="tabular-nums">{metrics.totalActivities}</span> atividade(s)
              </button>
            </div>

            <button
              type="button"
              onClick={() => navigate('/settings')}
              data-testid="kpi-pending-sync"
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-[#0E5A6D]/50 hover:bg-slate-50/50"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Fila local pendente</span>
                <Database className="h-4 w-4 text-[#0E5A6D]" aria-hidden="true" />
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">
                {metrics.pendingSyncCount}
              </p>
              <span className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-slate-600">
                Armazenadas localmente (sem envio)
              </span>
            </button>
          </section>

          {/* Tabelas analíticas: Atividades por responsável & Top 5 Equipamentos */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                <h2 className="text-sm font-semibold text-slate-900">
                  Atividades por responsável
                </h2>
                <Link
                  to="/activities"
                  className="text-xs font-medium text-[#0E5A6D] hover:underline"
                >
                  Ver todas
                </Link>
              </div>
              {metrics.activitiesByResponsible.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-slate-500">
                  Nenhuma atividade encontrada para os filtros selecionados.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {metrics.activitiesByResponsible.map((row) => (
                    <button
                      key={row.userId}
                      type="button"
                      onClick={() =>
                        navigate(`/activities?responsibleId=${encodeURIComponent(row.userId)}`)
                      }
                      className="flex min-h-[52px] w-full items-center justify-between gap-4 px-5 py-3 text-left transition-colors hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {row.userName}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                          {row.pending} pend. · {row.inProgress} andam. · {row.completed}{' '}
                          concl.
                          {row.overdue > 0 && (
                            <span className="font-semibold text-red-700">
                              {' '}
                              · {row.overdue} atras.
                            </span>
                          )}
                        </p>
                      </div>
                      <span className="text-base font-bold text-[#0E5A6D] tabular-nums">
                        {row.total}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                <h2 className="text-sm font-semibold text-slate-900">
                  Top 5 equipamentos com mais atividades
                </h2>
                <Link
                  to="/equipment"
                  className="text-xs font-medium text-[#0E5A6D] hover:underline"
                >
                  Ver todos
                </Link>
              </div>
              {metrics.topEquipmentByActivities.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-slate-500">
                  Nenhum equipamento vinculado a atividades no filtro atual.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {metrics.topEquipmentByActivities.map((item) => (
                    <Link
                      key={item.equipmentId}
                      to={`/equipment/${item.equipmentId}`}
                      className="flex min-h-[52px] items-center justify-between gap-4 px-5 py-3 transition-colors hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">
                          <span className="font-mono font-semibold text-[#0E5A6D]">
                            {item.code}
                          </span>{' '}
                          — {item.name}
                        </p>
                        {item.tag && (
                          <p className="mt-0.5 text-xs text-slate-500">TAG: {item.tag}</p>
                        )}
                      </div>
                      <span className="text-sm font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                        {item.activityCount} ativ.
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
};
