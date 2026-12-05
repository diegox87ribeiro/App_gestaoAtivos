import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckSquare,
  Cpu,
  FileSpreadsheet,
  FileText,
  History,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { EmptyState, LoadingState } from '../../components/ui/EmptyState';
import { useToast } from '../../components/ui/ToastProvider';
import {
  ACTIVITY_STATUSES,
  AUDIT_OPERATIONS,
  ENTITY_LABELS,
  ENTITY_TYPES,
  EQUIPMENT_STATUSES,
  INTERVENTION_TYPES,
  OPERATION_LABELS,
  PRIORITIES,
  WORK_ORDER_STATUSES,
  type AuditOperation,
  type EntityType,
} from '../../domain/enums';
import { hasPermission } from '../../domain/permissions';
import {
  buildActivitiesReportDataset,
  buildAuditHistoryReportDataset,
  buildEquipmentReportDataset,
  buildWorkOrdersReportDataset,
  type ReportTableDataset,
} from '../../domain/reportFormatters';
import { isActivityOverdue, toDateOnlyString } from '../../domain/rules';
import {
  useActivitiesList,
  useActivityLinksList,
  useAttachmentCounts,
  useAuditLogs,
  useEquipmentList,
  useUserDirectory,
  useWorkOrderList,
} from '../../services/queries';
import {
  emitterFromSession,
  exportTableToCsv,
  exportTableToPdf,
} from '../../services/reportExportService';

type ReportTab = 'equipment' | 'workOrders' | 'activities' | 'history';

export const ReportsPage: React.FC = () => {
  const { session } = useAuth();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const canViewHistory = session ? hasPermission(session.role, 'history', 'view') : false;

  const initialTabParam = searchParams.get('tab');
  const initialTab: ReportTab =
    initialTabParam === 'workOrders' ||
    initialTabParam === 'activities' ||
    (initialTabParam === 'history' && canViewHistory)
      ? initialTabParam
      : 'equipment';

  const [activeTab, setActiveTab] = useState<ReportTab>(initialTab);
  const [csvDelimiter, setCsvDelimiter] = useState<';' | ','>(';');

  // Equipment filters
  const [eqSector, setEqSector] = useState('');
  const [eqLine, setEqLine] = useState('');
  const [eqStatus, setEqStatus] = useState('');

  // Work Order filters
  const [woStatus, setWoStatus] = useState('');
  const [woPriority, setWoPriority] = useState('');
  const [woType, setWoType] = useState('');
  const [woResponsible, setWoResponsible] = useState('');
  const [woDateFrom, setWoDateFrom] = useState('');
  const [woDateTo, setWoDateTo] = useState('');

  // Activity filters
  const [actWorkOrder, setActWorkOrder] = useState('');
  const [actStatus, setActStatus] = useState('');
  const [actPriority, setActPriority] = useState('');
  const [actResponsible, setActResponsible] = useState('');
  const [actDateFrom, setActDateFrom] = useState('');
  const [actDateTo, setActDateTo] = useState('');
  const [actOnlyOverdue, setActOnlyOverdue] = useState(false);

  // History filters
  const [histEntity, setHistEntity] = useState<EntityType | ''>('');
  const [histOperation, setHistOperation] = useState<AuditOperation | ''>('');
  const [histUser, setHistUser] = useState('');
  const [histDateFrom, setHistDateFrom] = useState('');
  const [histDateTo, setHistDateTo] = useState('');

  const equipmentList = useEquipmentList(session);
  const workOrders = useWorkOrderList(session);
  const activities = useActivitiesList(session);
  const links = useActivityLinksList(session) ?? [];
  const users = useUserDirectory() ?? [];
  const photoCounts = useAttachmentCounts(session, 'equipment') ?? {};
  const activityPhotoCounts = useAttachmentCounts(session, 'activities') ?? {};
  const auditLogs = useAuditLogs(canViewHistory ? session : null, {
    entity: histEntity,
    operation: histOperation,
    userId: histUser || undefined,
    dateFrom: histDateFrom || undefined,
    dateTo: histDateTo || undefined,
  });

  const userNameMap = useMemo(
    () => new Map(users.map((u) => [u.id, u.fullName])),
    [users],
  );

  const woMap = useMemo(
    () => new Map((workOrders ?? []).map((w) => [w.id, w])),
    [workOrders],
  );

  const eqMap = useMemo(
    () => new Map((equipmentList ?? []).map((e) => [e.id, e])),
    [equipmentList],
  );

  const equipmentLabelByActivity = useMemo(() => {
    const grouped = new Map<string, string[]>();
    for (const l of links) {
      const eq = eqMap.get(l.equipmentId);
      if (!eq) continue;
      const list = grouped.get(l.activityId) ?? [];
      list.push(eq.tag || eq.code);
      grouped.set(l.activityId, list);
    }
    const result = new Map<string, string>();
    for (const [actId, tags] of grouped.entries()) {
      result.set(actId, tags.join(', '));
    }
    return result;
  }, [links, eqMap]);

  const sectors = useMemo(
    () =>
      Array.from(
        new Set(
          (equipmentList ?? []).map((e) => e.sector.trim()).filter((v) => v.length > 0),
        ),
      ).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [equipmentList],
  );

  const lines = useMemo(
    () =>
      Array.from(
        new Set(
          (equipmentList ?? []).map((e) => e.productionLine.trim()).filter((v) => v.length > 0),
        ),
      ).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [equipmentList],
  );

  const dataset: ReportTableDataset | null = useMemo(() => {
    if (activeTab === 'equipment') {
      if (!equipmentList) return null;
      const filtered = equipmentList.filter((e) => {
        if (eqSector && e.sector.trim() !== eqSector) return false;
        if (eqLine && e.productionLine.trim() !== eqLine) return false;
        if (eqStatus && e.status !== eqStatus) return false;
        return true;
      });
      const filters: Array<{ label: string; value: string }> = [];
      if (eqSector) filters.push({ label: 'Setor', value: eqSector });
      if (eqLine) filters.push({ label: 'Linha', value: eqLine });
      if (eqStatus) filters.push({ label: 'Status', value: eqStatus });
      return buildEquipmentReportDataset(filtered, {
        appliedFilters: filters,
        photoCounts,
        allEquipment: equipmentList,
      });
    }

    if (activeTab === 'workOrders') {
      if (!workOrders || !activities) return null;
      const filtered = workOrders.filter((wo) => {
        if (woStatus && wo.status !== woStatus) return false;
        if (woPriority && wo.priority !== woPriority) return false;
        if (woType && wo.interventionType !== woType) return false;
        if (woResponsible && wo.responsibleId !== woResponsible) return false;
        if (woDateFrom || woDateTo) {
          const ref =
            toDateOnlyString(wo.plannedEnd) ||
            toDateOnlyString(wo.plannedStart) ||
            toDateOnlyString(wo.openedAt);
          if (!ref) return false;
          if (woDateFrom && ref < woDateFrom) return false;
          if (woDateTo && ref > woDateTo) return false;
        }
        return true;
      });
      const filters: Array<{ label: string; value: string }> = [];
      if (woStatus) filters.push({ label: 'Status', value: woStatus });
      if (woPriority) filters.push({ label: 'Prioridade', value: woPriority });
      if (woType) filters.push({ label: 'Tipo', value: woType });
      if (woResponsible) {
        filters.push({
          label: 'Responsável',
          value: userNameMap.get(woResponsible) ?? woResponsible,
        });
      }
      if (woDateFrom || woDateTo) {
        filters.push({ label: 'Período', value: `${woDateFrom || '...'} até ${woDateTo || '...'}` });
      }
      return buildWorkOrdersReportDataset(filtered, activities, userNameMap, {
        appliedFilters: filters,
      });
    }

    if (activeTab === 'activities') {
      if (!activities) return null;
      const now = new Date();
      const filtered = activities.filter((act) => {
        if (actWorkOrder && act.workOrderId !== actWorkOrder) return false;
        if (actStatus && act.status !== actStatus) return false;
        if (actPriority && act.priority !== actPriority) return false;
        if (actResponsible && act.responsibleId !== actResponsible) return false;
        if (actDateFrom || actDateTo) {
          const ref =
            toDateOnlyString(act.plannedDeadline) ||
            toDateOnlyString(act.plannedStart) ||
            toDateOnlyString(act.createdAt);
          if (!ref) return false;
          if (actDateFrom && ref < actDateFrom) return false;
          if (actDateTo && ref > actDateTo) return false;
        }
        if (actOnlyOverdue && !isActivityOverdue(act, now)) return false;
        return true;
      });
      const filters: Array<{ label: string; value: string }> = [];
      if (actWorkOrder) {
        filters.push({
          label: 'OT',
          value: woMap.get(actWorkOrder)?.provisionalNumber ?? actWorkOrder,
        });
      }
      if (actStatus) filters.push({ label: 'Status', value: actStatus });
      if (actPriority) filters.push({ label: 'Prioridade', value: actPriority });
      if (actResponsible) {
        filters.push({
          label: 'Responsável',
          value: userNameMap.get(actResponsible) ?? actResponsible,
        });
      }
      if (actDateFrom || actDateTo) {
        filters.push({
          label: 'Prazo',
          value: `${actDateFrom || '...'} até ${actDateTo || '...'}`,
        });
      }
      if (actOnlyOverdue) filters.push({ label: 'Situação', value: 'Somente atrasadas' });
      return buildActivitiesReportDataset(filtered, woMap, userNameMap, equipmentLabelByActivity, {
        appliedFilters: filters,
        photoCounts: activityPhotoCounts,
        now,
      });
    }

    if (!auditLogs) return null;
    const filters: Array<{ label: string; value: string }> = [];
    if (histEntity) filters.push({ label: 'Entidade', value: ENTITY_LABELS[histEntity] });
    if (histOperation) filters.push({ label: 'Operação', value: OPERATION_LABELS[histOperation] });
    if (histUser) filters.push({ label: 'Usuário', value: userNameMap.get(histUser) ?? histUser });
    if (histDateFrom || histDateTo) {
      filters.push({
        label: 'Período',
        value: `${histDateFrom || '...'} até ${histDateTo || '...'}`,
      });
    }
    return buildAuditHistoryReportDataset(auditLogs, userNameMap, { appliedFilters: filters });
  }, [
    activeTab,
    equipmentList,
    eqSector,
    eqLine,
    eqStatus,
    photoCounts,
    activityPhotoCounts,
    workOrders,
    activities,
    woStatus,
    woPriority,
    woType,
    woResponsible,
    woDateFrom,
    woDateTo,
    actWorkOrder,
    actStatus,
    actPriority,
    actResponsible,
    actDateFrom,
    actDateTo,
    actOnlyOverdue,
    woMap,
    userNameMap,
    equipmentLabelByActivity,
    auditLogs,
    histEntity,
    histOperation,
    histUser,
    histDateFrom,
    histDateTo,
  ]);

  if (!session) return null;
  if (!dataset) return <LoadingState label="Preparando dados para relatório..." />;

  const handleExportCsv = async () => {
    try {
      const res = await exportTableToCsv(dataset, { delimiter: csvDelimiter });
      showToast(
        `Planilha ${res.fileName} salva na ${res.savedLocation} (${res.rowCount} linha(s)).`,
        'success',
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao salvar planilha CSV na pasta Downloads.',
        'error',
      );
    }
  };

  const handleExportPdf = async () => {
    try {
      const res = await exportTableToPdf(dataset, emitterFromSession(session));
      showToast(`Relatório PDF ${res.fileName} salvo na ${res.savedLocation}.`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao salvar relatório PDF na pasta Downloads.',
        'error',
      );
    }
  };

  const tabs: Array<{
    id: ReportTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
  }> = [
    { id: 'equipment', label: 'Equipamentos', icon: Cpu, visible: true },
    { id: 'workOrders', label: 'Ordens de Trabalho', icon: Wrench, visible: true },
    { id: 'activities', label: 'Atividades', icon: CheckSquare, visible: true },
    { id: 'history', label: 'Auditoria', icon: History, visible: canViewHistory },
  ];

  const previewLimit = 25;
  const previewRows = dataset.rows.slice(0, previewLimit);

  return (
    <div className="space-y-5" data-testid="reports-page">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Central de Relatórios
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Emissão 100% offline em PDF corporativo ou planilha CSV salvos diretamente na pasta Downloads.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={csvDelimiter}
            onChange={(e) => setCsvDelimiter(e.target.value as ';' | ',')}
            aria-label="Separador CSV"
            className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#0E5A6D] focus:outline-none"
          >
            <option value=";">CSV Excel BR ( ; )</option>
            <option value=",">CSV Padrão ( , )</option>
          </select>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-emerald-700 bg-white px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 whitespace-nowrap"
            data-testid="reports-export-csv-btn"
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            <span>Exportar CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] whitespace-nowrap"
            data-testid="reports-export-pdf-btn"
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
            <span>Emitir PDF</span>
          </button>
        </div>
      </div>

      {/* Report type selector tabs */}
      <div
        className="flex flex-wrap gap-2 border-b border-slate-200 pb-3"
        role="tablist"
        aria-label="Tipo de relatório"
      >
        {tabs
          .filter((t) => t.visible)
          .map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveTab(tab.id);
                  setSearchParams({ tab: tab.id }, { replace: true });
                }}
                data-testid={`reports-tab-${tab.id}`}
                className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#0E5A6D] text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
      </div>

      {/* Filters panel */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        {activeTab === 'equipment' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <select
              value={eqSector}
              onChange={(e) => setEqSector(e.target.value)}
              aria-label="Filtrar por setor"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">Todos os setores</option>
              {sectors.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={eqLine}
              onChange={(e) => setEqLine(e.target.value)}
              aria-label="Filtrar por linha"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">Todas as linhas</option>
              {lines.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
            <select
              value={eqStatus}
              onChange={(e) => setEqStatus(e.target.value)}
              aria-label="Filtrar por status"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">Todos os status</option>
              {EQUIPMENT_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        )}

        {activeTab === 'workOrders' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <select
              value={woStatus}
              onChange={(e) => setWoStatus(e.target.value)}
              aria-label="Status da OT"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">Todos os status</option>
              {WORK_ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={woPriority}
              onChange={(e) => setWoPriority(e.target.value)}
              aria-label="Prioridade"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">Todas as prioridades</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <select
              value={woType}
              onChange={(e) => setWoType(e.target.value)}
              aria-label="Tipo de intervenção"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">Todos os tipos</option>
              {INTERVENTION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select
              value={woResponsible}
              onChange={(e) => setWoResponsible(e.target.value)}
              aria-label="Responsável"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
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
              value={woDateFrom}
              onChange={(e) => setWoDateFrom(e.target.value)}
              aria-label="Data inicial"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            <input
              type="date"
              value={woDateTo}
              onChange={(e) => setWoDateTo(e.target.value)}
              aria-label="Data final"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
        )}

        {activeTab === 'activities' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <select
                value={actWorkOrder}
                onChange={(e) => setActWorkOrder(e.target.value)}
                aria-label="Ordem de Trabalho da atividade"
                className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Todas as OTs</option>
                {(workOrders ?? []).map((wo) => (
                  <option key={wo.id} value={wo.id}>
                    {wo.provisionalNumber} — {wo.title}
                  </option>
                ))}
              </select>
              <select
                value={actStatus}
                onChange={(e) => setActStatus(e.target.value)}
                aria-label="Status da atividade"
                className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Todos os status</option>
                {ACTIVITY_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                value={actPriority}
                onChange={(e) => setActPriority(e.target.value)}
                aria-label="Prioridade da atividade"
                className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Todas as prioridades</option>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <select
                value={actResponsible}
                onChange={(e) => setActResponsible(e.target.value)}
                aria-label="Responsável pela atividade"
                className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Todos os responsáveis</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="date"
                value={actDateFrom}
                onChange={(e) => setActDateFrom(e.target.value)}
                aria-label="Prazo inicial da atividade"
                className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              <input
                type="date"
                value={actDateTo}
                onChange={(e) => setActDateTo(e.target.value)}
                aria-label="Prazo final da atividade"
                className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              <label className="flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={actOnlyOverdue}
                  onChange={(e) => setActOnlyOverdue(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0E5A6D] focus:ring-[#0E5A6D]"
                />
                <span>Somente atrasadas</span>
              </label>
            </div>
          </div>
        )}

        {activeTab === 'history' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <select
              value={histEntity}
              onChange={(e) => setHistEntity(e.target.value as EntityType | '')}
              aria-label="Entidade"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">Todas as entidades</option>
              {ENTITY_TYPES.map((ent) => (
                <option key={ent} value={ent}>
                  {ENTITY_LABELS[ent]}
                </option>
              ))}
            </select>
            <select
              value={histOperation}
              onChange={(e) => setHistOperation(e.target.value as AuditOperation | '')}
              aria-label="Operação"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">Todas as operações</option>
              {AUDIT_OPERATIONS.map((op) => (
                <option key={op} value={op}>
                  {OPERATION_LABELS[op]}
                </option>
              ))}
            </select>
            <select
              value={histUser}
              onChange={(e) => setHistUser(e.target.value)}
              aria-label="Usuário"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">Todos os usuários</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={histDateFrom}
              onChange={(e) => setHistDateFrom(e.target.value)}
              aria-label="Data inicial"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            <input
              type="date"
              value={histDateTo}
              onChange={(e) => setHistDateTo(e.target.value)}
              aria-label="Data final"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
        )}
      </div>

      {/* KPI Summary strip */}
      {dataset.summaryMetrics && dataset.summaryMetrics.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {dataset.summaryMetrics.map((m) => (
            <div
              key={m.label}
              className="rounded-xl border border-slate-200 bg-white px-4 py-3"
            >
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {m.label}
              </p>
              <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">{m.value}</p>
            </div>
          ))}
        </div>
      )}

      {/* Live Preview Table */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{dataset.title}</h2>
            <p className="text-xs text-slate-500">
              Pré-visualização ({previewRows.length} de {dataset.rows.length} registro(s) que serão
              incluídos na exportação)
            </p>
          </div>
        </div>

        {dataset.rows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="Nenhum dado encontrado"
              description="Ajuste os filtros acima ou cadastre registros antes de emitir o relatório."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  {dataset.headers.map((header) => (
                    <th
                      key={header}
                      scope="col"
                      className="px-3.5 py-2.5 font-semibold whitespace-nowrap"
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white text-slate-800">
                {previewRows.map((row, rowIdx) => (
                  <tr key={rowIdx} className="hover:bg-slate-50/80">
                    {row.map((cell, cellIdx) => (
                      <td
                        key={cellIdx}
                        className="px-3.5 py-2.5 whitespace-nowrap max-w-[240px] truncate"
                        title={cell}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
