import {
  ENTITY_LABELS,
  OPERATION_LABELS,
  type AuditOperation,
  type EntityType,
} from './enums';
import {
  computeWorkOrderProgress,
  formatDateBR,
  formatDateTimeBR,
  isActivityOverdue,
} from './rules';
import type {
  Activity,
  AuditLog,
  Equipment,
  Subactivity,
  WorkOrder,
} from './types';

export interface ReportTableDataset {
  title: string;
  subtitle: string;
  fileBaseName: string;
  headers: string[];
  rows: string[][];
  summaryMetrics?: Array<{ label: string; value: string }>;
  appliedFilters?: Array<{ label: string; value: string }>;
}

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel DDE) while preserving normal values.
 */
export function sanitizeCsvCell(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let text = String(raw).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (/^[=+\-@\t]/.test(text)) {
    text = `'${text}`;
  }
  return text;
}

/**
 * Escapes a single CSV field according to RFC 4180 for the chosen delimiter.
 */
export function escapeCsvField(raw: unknown, delimiter = ';'): string {
  const safe = sanitizeCsvCell(raw);
  const mustQuote =
    safe.includes(delimiter) ||
    safe.includes('"') ||
    safe.includes('\n') ||
    safe.startsWith(' ') ||
    safe.endsWith(' ');
  if (!mustQuote) return safe;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Converts headers and rows into a UTF-8 BOM CSV string ready for Brazilian Excel (`;`) or standard CSV (`,`).
 */
export function buildCsvContent(
  headers: string[],
  rows: string[][],
  options?: { delimiter?: ';' | ','; includeBom?: boolean },
): string {
  const delimiter = options?.delimiter ?? ';';
  const includeBom = options?.includeBom ?? true;
  const lines = [
    headers.map((h) => escapeCsvField(h, delimiter)).join(delimiter),
    ...rows.map((row) => row.map((cell) => escapeCsvField(cell, delimiter)).join(delimiter)),
  ];
  const body = lines.join('\r\n');
  return includeBom ? `\uFEFF${body}` : body;
}

export function formatExportTimestampSlug(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours(),
  )}${pad(date.getMinutes())}`;
}

export function buildEquipmentReportDataset(
  equipmentList: Equipment[],
  options?: {
    appliedFilters?: Array<{ label: string; value: string }>;
    photoCounts?: Record<string, number>;
    allEquipment?: Equipment[];
  },
): ReportTableDataset {
  const activeCount = equipmentList.filter((e) => e.status === 'Ativo').length;
  const maintCount = equipmentList.filter((e) => e.status === 'Em manutenção').length;
  const inactiveCount = equipmentList.filter((e) => e.status === 'Inativo').length;

  const parentLookup = new Map<string, string>();
  for (const eq of options?.allEquipment ?? equipmentList) {
    parentLookup.set(eq.id, `${eq.code} — ${eq.name}`);
  }

  const headers = [
    'Código',
    'TAG (Code 128)',
    'Nome',
    'Status',
    'Setor',
    'Linha',
    'Localização',
    'Fabricante',
    'Modelo',
    'Nº Série',
    'IP',
    'Fotos',
    'Atualizado em',
    'Equipamento Pai',
  ];

  const rows = equipmentList.map((eq) => [
    eq.code || '—',
    eq.tag || '—',
    eq.name || '—',
    eq.status,
    eq.sector || '—',
    eq.productionLine || '—',
    eq.location || '—',
    eq.manufacturer || '—',
    eq.model || '—',
    eq.serialNumber || '—',
    eq.ipAddress || '—',
    String(options?.photoCounts?.[eq.id] ?? 0),
    formatDateTimeBR(eq.updatedAt),
    eq.parentEquipmentId ? (parentLookup.get(eq.parentEquipmentId) ?? eq.parentEquipmentId) : 'Principal',
  ]);

  return {
    title: 'Relatório de Equipamentos Industriais',
    subtitle: `${equipmentList.length} equipamento(s) listado(s)`,
    fileBaseName: `ims-equipamentos-${formatExportTimestampSlug()}`,
    headers,
    rows,
    summaryMetrics: [
      { label: 'Total', value: String(equipmentList.length) },
      { label: 'Ativos', value: String(activeCount) },
      { label: 'Em manutenção', value: String(maintCount) },
      { label: 'Inativos', value: String(inactiveCount) },
    ],
    appliedFilters: options?.appliedFilters,
  };
}

export function buildWorkOrdersReportDataset(
  workOrders: WorkOrder[],
  activities: Activity[],
  userNameMap: Map<string, string>,
  options?: {
    appliedFilters?: Array<{ label: string; value: string }>;
  },
): ReportTableDataset {
  const actsByWo = new Map<string, Activity[]>();
  for (const act of activities) {
    if (act.deletedAt) continue;
    const list = actsByWo.get(act.workOrderId) ?? [];
    list.push(act);
    actsByWo.set(act.workOrderId, list);
  }

  const openCount = workOrders.filter((w) => w.status === 'Aberta').length;
  const inProgressCount = workOrders.filter((w) => w.status === 'Em andamento').length;
  const doneCount = workOrders.filter((w) => w.status === 'Concluída').length;
  const criticalCount = workOrders.filter((w) => w.priority === 'Crítica').length;

  const headers = [
    'Número OT',
    'Título',
    'Tipo de Intervenção',
    'Prioridade',
    'Status',
    'Responsável',
    'Progresso',
    'Atividades',
    'Início Planejado',
    'Término Planejado',
    'Abertura',
  ];

  const rows = workOrders.map((wo) => {
    const woActs = actsByWo.get(wo.id) ?? [];
    const progress = computeWorkOrderProgress(woActs);
    return [
      wo.provisionalNumber,
      wo.title,
      wo.interventionType,
      wo.priority,
      wo.status,
      userNameMap.get(wo.responsibleId) ?? '—',
      `${progress}%`,
      String(woActs.length),
      wo.plannedStart ? formatDateBR(wo.plannedStart) : '—',
      wo.plannedEnd ? formatDateBR(wo.plannedEnd) : '—',
      formatDateBR(wo.openedAt),
    ];
  });

  return {
    title: 'Relatório de Ordens de Trabalho (OTs)',
    subtitle: `${workOrders.length} ordem(ns) de trabalho`,
    fileBaseName: `ims-ordens-trabalho-${formatExportTimestampSlug()}`,
    headers,
    rows,
    summaryMetrics: [
      { label: 'Total OTs', value: String(workOrders.length) },
      { label: 'Abertas', value: String(openCount) },
      { label: 'Em andamento', value: String(inProgressCount) },
      { label: 'Concluídas', value: String(doneCount) },
      { label: 'Críticas', value: String(criticalCount) },
    ],
    appliedFilters: options?.appliedFilters,
  };
}

export function buildActivitiesReportDataset(
  activities: Activity[],
  workOrderMap: Map<string, WorkOrder>,
  userNameMap: Map<string, string>,
  equipmentLabelByActivity: Map<string, string>,
  options?: {
    appliedFilters?: Array<{ label: string; value: string }>;
    subactivitySummaryByActivity?: Map<string, string>;
    photoCounts?: Record<string, number>;
    now?: Date;
  },
): ReportTableDataset {
  const now = options?.now ?? new Date();
  const pendingCount = activities.filter((a) => a.status === 'Pendente').length;
  const inProgressCount = activities.filter((a) => a.status === 'Em andamento').length;
  const doneCount = activities.filter((a) => a.status === 'Concluída').length;
  const overdueCount = activities.filter((a) => isActivityOverdue(a, now)).length;

  const includeSubactivities = Boolean(options?.subactivitySummaryByActivity);
  const includePhotos = Boolean(options?.photoCounts);

  const headers = [
    'OT',
    'Atividade',
    'Status',
    'Prioridade',
    'Progresso',
    'Responsável',
    'Equipamentos',
    ...(includeSubactivities ? ['Subatividades'] : []),
    ...(includePhotos ? ['Fotos'] : []),
    'Prazo',
    'Situação Prazo',
    'Início Real',
    'Término Real',
  ];

  const rows = activities.map((act) => {
    const wo = workOrderMap.get(act.workOrderId);
    const overdue = isActivityOverdue(act, now);
    const deadlineStatus =
      act.status === 'Concluída'
        ? 'Concluída'
        : act.status === 'Cancelada'
          ? 'Cancelada'
          : overdue
            ? 'Atrasada'
            : 'No prazo';

    return [
      wo ? wo.provisionalNumber : '—',
      act.title,
      act.status,
      act.priority,
      `${act.progress}%`,
      userNameMap.get(act.responsibleId) ?? '—',
      equipmentLabelByActivity.get(act.id) || '—',
      ...(includeSubactivities
        ? [options?.subactivitySummaryByActivity?.get(act.id) || '0']
        : []),
      ...(includePhotos ? [String(options?.photoCounts?.[act.id] ?? 0)] : []),
      act.plannedDeadline ? formatDateBR(act.plannedDeadline) : '—',
      deadlineStatus,
      act.actualStart ? formatDateTimeBR(act.actualStart) : '—',
      act.actualEnd ? formatDateTimeBR(act.actualEnd) : '—',
    ];
  });

  return {
    title: 'Relatório de Atividades Operacionais',
    subtitle: `${activities.length} atividade(s) registrada(s)`,
    fileBaseName: `ims-atividades-${formatExportTimestampSlug()}`,
    headers,
    rows,
    summaryMetrics: [
      { label: 'Total', value: String(activities.length) },
      { label: 'Pendentes', value: String(pendingCount) },
      { label: 'Em andamento', value: String(inProgressCount) },
      { label: 'Concluídas', value: String(doneCount) },
      { label: 'Atrasadas', value: String(overdueCount) },
    ],
    appliedFilters: options?.appliedFilters,
  };
}

/**
 * Builds an Excel-ready CSV dataset for a single Activity including its parent metadata,
 * linked equipment, and all subactivities as structured rows.
 */
export function buildActivityDetailCsvDataset(params: {
  activity: Activity;
  workOrder: WorkOrder | null;
  linkedEquipment: Equipment[];
  subactivities: Subactivity[];
  userNameMap: Map<string, string>;
  photoCount?: number;
  now?: Date;
}): ReportTableDataset {
  const {
    activity,
    workOrder,
    linkedEquipment,
    subactivities,
    userNameMap,
    photoCount = 0,
    now = new Date(),
  } = params;

  const slug = (workOrder?.provisionalNumber || activity.id.slice(0, 8)).replace(
    /[^a-zA-Z0-9_-]/g,
    '_',
  );
  const equipmentLabel =
    linkedEquipment.map((eq) => (eq.tag ? `${eq.code} (${eq.tag})` : eq.code)).join(', ') || '—';

  const overdue = isActivityOverdue(activity, now);
  const deadlineStatus =
    activity.status === 'Concluída'
      ? 'Concluída'
      : activity.status === 'Cancelada'
        ? 'Cancelada'
        : overdue
          ? 'Atrasada'
          : 'No prazo';

  const headers = [
    'Nível',
    'OT',
    'Título',
    'Descrição',
    'Status',
    'Prioridade',
    'Progresso',
    'Responsável',
    'Equipamentos',
    'Início Planejado',
    'Prazo Planejado',
    'Situação Prazo',
    'Início Real',
    'Término Real',
    'Fotos',
  ];

  const rows: string[][] = [
    [
      'Atividade',
      workOrder ? workOrder.provisionalNumber : '—',
      activity.title,
      activity.description || '—',
      activity.status,
      activity.priority,
      `${activity.progress}%`,
      userNameMap.get(activity.responsibleId) ?? '—',
      equipmentLabel,
      activity.plannedStart ? formatDateBR(activity.plannedStart) : '—',
      activity.plannedDeadline ? formatDateBR(activity.plannedDeadline) : '—',
      deadlineStatus,
      activity.actualStart ? formatDateTimeBR(activity.actualStart) : '—',
      activity.actualEnd ? formatDateTimeBR(activity.actualEnd) : '—',
      String(photoCount),
    ],
    ...subactivities.map((sub) => [
      'Subatividade',
      workOrder ? workOrder.provisionalNumber : '—',
      sub.title,
      sub.description || '—',
      sub.status,
      activity.priority,
      `${sub.progress}%`,
      userNameMap.get(sub.responsibleId) ?? '—',
      equipmentLabel,
      '—',
      sub.plannedDeadline ? formatDateBR(sub.plannedDeadline) : '—',
      sub.status === 'Concluída' ? 'Concluída' : '—',
      '—',
      '—',
      '—',
    ]),
  ];

  return {
    title: `Relatório da Atividade — ${activity.title}`,
    subtitle: `${workOrder ? `${workOrder.provisionalNumber} · ` : ''}${subactivities.length} subatividade(s)`,
    fileBaseName: `ims-atividade-${slug}-${formatExportTimestampSlug(now)}`,
    headers,
    rows,
  };
}

export function buildAuditHistoryReportDataset(
  logs: AuditLog[],
  userNameMap: Map<string, string>,
  options?: {
    appliedFilters?: Array<{ label: string; value: string }>;
  },
): ReportTableDataset {
  const headers = [
    'Data/Hora',
    'Entidade',
    'Operação',
    'Usuário',
    'ID Registro',
    'Origem',
    'Justificativa',
  ];

  const rows = logs.map((log) => [
    formatDateTimeBR(log.timestamp),
    ENTITY_LABELS[log.entity as EntityType] ?? log.entity,
    OPERATION_LABELS[log.operation as AuditOperation] ?? log.operation,
    userNameMap.get(log.userId) ?? log.userId.slice(0, 8),
    log.recordId,
    log.origin === 'cloud' ? 'Nuvem' : 'Local',
    log.justification || '—',
  ]);

  return {
    title: 'Relatório de Auditoria e Histórico Operacional',
    subtitle: `${logs.length} evento(s) auditado(s)`,
    fileBaseName: `ims-auditoria-${formatExportTimestampSlug()}`,
    headers,
    rows,
    summaryMetrics: [
      { label: 'Eventos', value: String(logs.length) },
      {
        label: 'Criações',
        value: String(logs.filter((l) => l.operation === 'create').length),
      },
      {
        label: 'Alterações',
        value: String(logs.filter((l) => l.operation === 'update').length),
      },
      {
        label: 'Status',
        value: String(logs.filter((l) => l.operation === 'status_change').length),
      },
      {
        label: 'Exclusões',
        value: String(logs.filter((l) => l.operation === 'delete').length),
      },
    ],
    appliedFilters: options?.appliedFilters,
  };
}
