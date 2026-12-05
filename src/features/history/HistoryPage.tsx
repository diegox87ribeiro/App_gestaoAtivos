import React, { useMemo, useState } from 'react';
import { Eye } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { ReportExportActions } from '../../components/shared/ReportExportActions';
import { EmptyState, LoadingState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/ToastProvider';
import {
  AUDIT_OPERATIONS,
  ENTITY_LABELS,
  ENTITY_TYPES,
  OPERATION_LABELS,
  type AuditOperation,
  type EntityType,
} from '../../domain/enums';
import { buildAuditHistoryReportDataset } from '../../domain/reportFormatters';
import { formatDateTimeBR } from '../../domain/rules';
import type { AuditLog } from '../../domain/types';
import { useAuditLogs, useUserDirectory } from '../../services/queries';
import {
  emitterFromSession,
  exportTableToCsv,
  exportTableToPdf,
} from '../../services/reportExportService';

function parseAuditSnapshot(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function formatAuditValue(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'Sim' : 'Não';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

export const HistoryPage: React.FC = () => {
  const { session } = useAuth();
  const { showToast } = useToast();
  const [entityFilter, setEntityFilter] = useState<EntityType | ''>('');
  const [userFilter, setUserFilter] = useState('');
  const [operationFilter, setOperationFilter] = useState<AuditOperation | ''>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);

  const users = useUserDirectory() ?? [];
  const logs = useAuditLogs(session, {
    entity: entityFilter,
    userId: userFilter || undefined,
    operation: operationFilter,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
  });

  const userNameMap = useMemo(
    () => new Map(users.map((u) => [u.id, `${u.fullName} (${u.employeeId})`])),
    [users]
  );

  if (!session) return null;
  if (logs === undefined) return <LoadingState label="Carregando histórico de auditoria..." />;

  const diffKeys = selectedLog
    ? Array.from(
        new Set([
          ...Object.keys(parseAuditSnapshot(selectedLog.before) ?? {}),
          ...Object.keys(parseAuditSnapshot(selectedLog.after) ?? {}),
        ])
      )
    : [];
  const beforeObj = selectedLog ? parseAuditSnapshot(selectedLog.before) : null;
  const afterObj = selectedLog ? parseAuditSnapshot(selectedLog.after) : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Histórico e Auditoria
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Registro cronológico somente leitura de todas as operações gravadas no dispositivo
            ({logs.length} evento(s)). Sem edição ou exclusão.
          </p>
        </div>

        <ReportExportActions
          testIdPrefix="history-export"
          disabled={logs.length === 0}
          onExportCsv={async () => {
            try {
              const ds = buildAuditHistoryReportDataset(logs, userNameMap);
              const res = await exportTableToCsv(ds);
              showToast(
                `CSV ${res.fileName} salvo na ${res.savedLocation} (${res.rowCount} evento(s)).`,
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
              const ds = buildAuditHistoryReportDataset(logs, userNameMap);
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
      </div>

      {/* Filtros */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value as EntityType | '')}
            aria-label="Filtrar por entidade"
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
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            aria-label="Filtrar por usuário"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="">Todos os usuários</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </select>

          <select
            value={operationFilter}
            onChange={(e) => setOperationFilter(e.target.value as AuditOperation | '')}
            aria-label="Filtrar por operação"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="">Todas as operações</option>
            {AUDIT_OPERATIONS.map((op) => (
              <option key={op} value={op}>
                {OPERATION_LABELS[op]}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Data inicial"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
          />

          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Data final"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
          />
        </div>
      </div>

      {logs.length === 0 ? (
        <EmptyState
          title="Nenhum evento encontrado"
          description="Ajuste os filtros aplicados para visualizar os registros de auditoria."
        />
      ) : (
        <>
          {/* Tabela Desktop */}
          <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Data / Hora</th>
                  <th className="px-4 py-3">Entidade</th>
                  <th className="px-4 py-3">Operação</th>
                  <th className="px-4 py-3">Usuário</th>
                  <th className="px-4 py-3">Justificativa</th>
                  <th className="px-4 py-3 text-right">Detalhe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateTimeBR(log.timestamp)}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-900">
                      {ENTITY_LABELS[log.entity]}
                      <span className="ml-1.5 font-mono text-[11px] text-slate-400">
                        #{log.recordId.slice(0, 8)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold text-[#0E5A6D]">
                      {OPERATION_LABELS[log.operation]}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {userNameMap.get(log.userId) ?? log.userId.slice(0, 8)}
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 text-xs text-slate-600">
                      {log.justification || '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedLog(log)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Antes / Depois</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Cards Mobile */}
          <div className="space-y-3 md:hidden">
            {logs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl border border-slate-200 bg-white p-4 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#0E5A6D]">
                    {OPERATION_LABELS[log.operation]} · {ENTITY_LABELS[log.entity]}
                  </span>
                  <span className="font-mono text-slate-500 tabular-nums">
                    {formatDateTimeBR(log.timestamp)}
                  </span>
                </div>
                <p className="text-xs text-slate-700">
                  Usuário: {userNameMap.get(log.userId) ?? log.userId.slice(0, 8)}
                </p>
                {log.justification && (
                  <p className="text-xs text-slate-600">
                    Justificativa: {log.justification}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedLog(log)}
                  className="mt-1 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs font-medium text-slate-800"
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ver valores antes e depois</span>
                </button>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Modal de detalhe Antes / Depois */}
      <Modal
        open={selectedLog !== null}
        onClose={() => setSelectedLog(null)}
        title={
          selectedLog
            ? `${OPERATION_LABELS[selectedLog.operation]} · ${ENTITY_LABELS[selectedLog.entity]}`
            : 'Detalhe de auditoria'
        }
        maxWidthClass="max-w-3xl"
      >
        {selectedLog && (
          <div className="space-y-4">
            <dl className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Usuário</dt>
                <dd className="mt-0.5 font-medium text-slate-900">
                  {userNameMap.get(selectedLog.userId) ?? selectedLog.userId}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Data e hora (local)</dt>
                <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                  {formatDateTimeBR(selectedLog.timestamp)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">ID do registro</dt>
                <dd className="mt-0.5 font-mono text-slate-700">{selectedLog.recordId}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Operation ID / Origem</dt>
                <dd className="mt-0.5 font-mono text-slate-700">
                  {selectedLog.operationId.slice(0, 12)} · {selectedLog.origin}
                </dd>
              </div>
              {selectedLog.justification && (
                <div className="sm:col-span-2">
                  <dt className="text-slate-500">Justificativa</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">
                    {selectedLog.justification}
                  </dd>
                </div>
              )}
            </dl>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Campo</th>
                    <th className="px-3 py-2 font-semibold">Antes</th>
                    <th className="px-3 py-2 font-semibold">Depois</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {diffKeys.map((key) => {
                    const bVal = formatAuditValue(beforeObj?.[key]);
                    const aVal = formatAuditValue(afterObj?.[key]);
                    const changed = beforeObj !== null && bVal !== aVal;
                    return (
                      <tr key={key} className={changed ? 'bg-amber-50/60' : ''}>
                        <td className="px-3 py-2 font-mono font-semibold text-slate-700">
                          {key}
                        </td>
                        <td className="break-all px-3 py-2 text-slate-600">{bVal}</td>
                        <td className="break-all px-3 py-2 font-medium text-slate-900">
                          {aVal}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
