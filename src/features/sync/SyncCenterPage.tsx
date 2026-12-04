import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  GitCompare,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { useCloudAuth } from '../../app/CloudAuthContext';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/ToastProvider';
import {
  ENTITY_LABELS,
  OPERATION_LABELS,
  SYNC_QUEUE_STATUS_LABELS,
  SYNC_QUEUE_STATUSES,
  type SyncQueueStatus,
} from '../../domain/enums';
import { canResolveSyncConflict } from '../../domain/permissions';
import { formatDateTimeBR } from '../../domain/rules';
import type { SyncConflictRecord } from '../../domain/types';
import {
  useAllSyncQueueItems,
  useSyncConflicts,
  useUserDirectory,
} from '../../services/queries';
import {
  clearSyncedQueueHistory,
  resolveSyncConflict,
  retryQueueOperation,
} from '../../sync/cloudSyncClient';
import { useOnlineStatus } from '../../sync/useOnlineStatus';

type SyncTab = 'queue' | 'conflicts';

const STATUS_DOT_CLASS: Record<SyncQueueStatus, string> = {
  pending: 'bg-amber-500',
  processing: 'bg-sky-500',
  synced: 'bg-emerald-500',
  failed: 'bg-red-600',
  conflict: 'bg-purple-600',
};

function extractReadableDiff(localJson: string, serverJson: string) {
  try {
    const localObj = JSON.parse(localJson) as Record<string, unknown>;
    const serverObj = JSON.parse(serverJson) as Record<string, unknown>;
    const ignoreKeys = new Set([
      'passwordHash',
      'passwordSalt',
      'iterations',
      'dataUrl',
      'thumbnailUrl',
      'syncStatus',
    ]);
    const keys = Array.from(
      new Set([...Object.keys(localObj), ...Object.keys(serverObj)])
    ).filter((k) => !ignoreKeys.has(k));

    return keys
      .filter((k) => JSON.stringify(localObj[k]) !== JSON.stringify(serverObj[k]))
      .slice(0, 12)
      .map((key) => ({
        key,
        localVal:
          localObj[key] === null || localObj[key] === undefined
            ? '—'
            : String(localObj[key]),
        serverVal:
          serverObj[key] === null || serverObj[key] === undefined
            ? '—'
            : String(serverObj[key]),
      }));
  } catch {
    return [];
  }
}

export const SyncCenterPage: React.FC = () => {
  const { session } = useAuth();
  const {
    cloudUser,
    syncing,
    lastSyncedAt,
    syncError,
    signInWithGoogle,
    syncNow,
    getIdToken,
  } = useCloudAuth();
  const isOnline = useOnlineStatus();
  const { showToast } = useToast();

  const queueItems = useAllSyncQueueItems() ?? [];
  const conflicts = useSyncConflicts() ?? [];
  const users = useUserDirectory() ?? [];

  const [activeTab, setActiveTab] = useState<SyncTab>('queue');
  const [statusFilter, setStatusFilter] = useState<'all' | SyncQueueStatus>('all');
  const [selectedConflict, setSelectedConflict] = useState<SyncConflictRecord | null>(null);
  const [resolutionChoice, setResolutionChoice] = useState<'keep_server' | 'keep_local'>(
    'keep_server'
  );
  const [justification, setJustification] = useState('');
  const [resolving, setResolving] = useState(false);

  const userNameMap = useMemo(
    () => new Map(users.map((u) => [u.id, u.fullName])),
    [users]
  );

  const stats = useMemo(() => {
    let pending = 0;
    let failed = 0;
    let synced = 0;
    for (const item of queueItems) {
      if (item.status === 'pending' || item.status === 'processing') pending += 1;
      else if (item.status === 'failed') failed += 1;
      else if (item.status === 'synced') synced += 1;
    }
    const openConflicts = conflicts.filter((c) => c.status === 'open').length;
    return { pending, failed, synced, openConflicts };
  }, [queueItems, conflicts]);

  const filteredQueue = useMemo(() => {
    if (statusFilter === 'all') return queueItems;
    return queueItems.filter((item) => item.status === statusFilter);
  }, [queueItems, statusFilter]);

  if (!session) return null;

  const canResolve = canResolveSyncConflict(session.role);

  const handleRetry = async (operationId: string) => {
    await retryQueueOperation(operationId);
    showToast('Operação recolocada na fila para reenvio.', 'info');
  };

  const handleClearSynced = async () => {
    const removed = await clearSyncedQueueHistory();
    if (removed > 0) {
      showToast(`${removed} operação(ões) sincronizada(s) removida(s) do histórico local.`, 'success');
    }
  };

  const handleResolveConflict = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConflict) return;
    setResolving(true);
    try {
      const tokenGetter =
        cloudUser && isOnline
          ? async () => {
              const p = getIdToken();
              if (!p) throw new Error('Conta em nuvem não conectada.');
              return p;
            }
          : undefined;

      await resolveSyncConflict({
        session,
        conflictId: selectedConflict.id,
        resolution: resolutionChoice,
        justification,
        getIdToken: tokenGetter,
      });

      showToast('Conflito resolvido e registrado no histórico de auditoria.', 'success');
      setSelectedConflict(null);
      setJustification('');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao resolver conflito.',
        'error'
      );
    } finally {
      setResolving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Sincronização e conflitos
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Controle da fila local offline-first, reenvio idempotente e resolução auditada de conflitos entre dispositivos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {stats.synced > 0 && (
            <button
              type="button"
              onClick={() => void handleClearSynced()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Limpar sincronizadas</span>
            </button>
          )}

          {cloudUser ? (
            <button
              type="button"
              onClick={() => void syncNow(false)}
              disabled={syncing || !isOnline}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{syncing ? 'Sincronizando...' : 'Sincronizar agora'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              disabled={syncing || !isOnline}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
            >
              <Cloud className="h-4 w-4" aria-hidden="true" />
              <span>Conectar conta Google</span>
            </button>
          )}
        </div>
      </div>

      {/* Estado da conta em nuvem */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          {cloudUser ? (
            <Cloud className="mt-0.5 h-5 w-5 shrink-0 text-[#0E5A6D]" aria-hidden="true" />
          ) : (
            <CloudOff className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
          )}
          <div>
            <p className="text-sm font-semibold text-slate-900">
              {cloudUser
                ? `Sincronização em nuvem ativa · ${cloudUser.email || cloudUser.displayName}`
                : 'Operando em modo local neste dispositivo'}
            </p>
            <p className="mt-0.5 text-xs text-slate-600">
              {cloudUser
                ? lastSyncedAt
                  ? `Última sincronização concluída em ${formatDateTimeBR(lastSyncedAt)}.`
                  : 'Nenhuma sincronização executada nesta sessão.'
                : 'Todas as alterações ficam salvas localmente e serão enviadas assim que uma conta Google for conectada.'}
            </p>
          </div>
        </div>
        <span className="text-xs font-medium text-slate-500">
          Conectividade: {isOnline ? 'Online' : 'Offline'}
        </span>
      </div>

      {syncError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{syncError}</span>
        </div>
      )}

      {/* Indicadores */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Aguardando envio</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{stats.pending}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Com falha</p>
          <p className="mt-1 text-2xl font-bold text-red-700 tabular-nums">{stats.failed}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Conflitos abertos</p>
          <p className="mt-1 text-2xl font-bold text-purple-700 tabular-nums">
            {stats.openConflicts}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Sincronizadas</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">{stats.synced}</p>
        </div>
      </div>

      {/* Abas */}
      <div className="border-b border-slate-200">
        <nav className="flex gap-6" aria-label="Seções de sincronização">
          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`min-h-[44px] border-b-2 pb-3 text-sm font-semibold transition-colors ${
              activeTab === 'queue'
                ? 'border-[#0E5A6D] text-[#0E5A6D]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Fila de operações ({queueItems.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('conflicts')}
            className={`min-h-[44px] border-b-2 pb-3 text-sm font-semibold transition-colors ${
              activeTab === 'conflicts'
                ? 'border-[#0E5A6D] text-[#0E5A6D]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Conflitos ({conflicts.length})
          </button>
        </nav>
      </div>

      {activeTab === 'queue' ? (
        <div className="space-y-4">
          {/* Filtros por estado */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === 'all'
                  ? 'border-[#0E5A6D] bg-[#E6F2F5] text-[#0E5A6D]'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              Todas ({queueItems.length})
            </button>
            {SYNC_QUEUE_STATUSES.map((st) => {
              const count = queueItems.filter((i) => i.status === st).length;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    statusFilter === st
                      ? 'border-[#0E5A6D] bg-[#E6F2F5] text-[#0E5A6D]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {SYNC_QUEUE_STATUS_LABELS[st]} ({count})
                </button>
              );
            })}
          </div>

          {filteredQueue.length === 0 ? (
            <EmptyState
              title="Nenhuma operação encontrada"
              description="Não há operações na fila local para o filtro selecionado."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Entidade</th>
                    <th className="px-4 py-3">Operação</th>
                    <th className="px-4 py-3">Registro</th>
                    <th className="px-4 py-3">Estado</th>
                    <th className="px-4 py-3">Tentativas</th>
                    <th className="px-4 py-3">Criada em</th>
                    <th className="px-4 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredQueue.map((op) => (
                    <tr key={op.operationId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {ENTITY_LABELS[op.entity]}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {OPERATION_LABELS[op.operation]}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">
                        {op.recordId.slice(0, 8)} · base v{op.baseVersion}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800">
                          <span
                            className={`h-2 w-2 rounded-full ${STATUS_DOT_CLASS[op.status]}`}
                            aria-hidden="true"
                          />
                          {SYNC_QUEUE_STATUS_LABELS[op.status]}
                        </span>
                        {op.lastError && (
                          <p className="mt-1 max-w-xs truncate text-xs text-red-600" title={op.lastError}>
                            {op.lastError}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">
                        {op.attempts}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">
                        {formatDateTimeBR(op.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {op.status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => void handleRetry(op.operationId)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Reenviar</span>
                          </button>
                        )}
                        {op.status === 'conflict' && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('conflicts')}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50 px-2.5 py-1 text-xs font-semibold text-purple-800 hover:bg-purple-100"
                          >
                            <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Revisar</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {conflicts.length === 0 ? (
            <EmptyState
              title="Nenhum conflito registrado"
              description="Quando dois dispositivos alterarem o mesmo registro offline, o conflito aparecerá aqui para revisão segura sem perda de dados."
            />
          ) : (
            <div className="space-y-3">
              {conflicts.map((conflict) => {
                const diffs = extractReadableDiff(
                  conflict.localPayload,
                  conflict.serverPayload
                );
                return (
                  <div
                    key={conflict.id}
                    className="rounded-xl border border-slate-200 bg-white p-5"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                          <span>{ENTITY_LABELS[conflict.entity]}</span>
                          <span className="text-slate-300">·</span>
                          <span className="font-mono text-xs text-slate-600">
                            {conflict.recordId.slice(0, 8)}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span
                            className={`text-xs font-semibold ${
                              conflict.status === 'open'
                                ? 'text-purple-700'
                                : 'text-emerald-700'
                            }`}
                          >
                            {conflict.status === 'open' ? 'Aberto' : 'Resolvido'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600">{conflict.reason}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          Detectado em {formatDateTimeBR(conflict.detectedAt)} · Local v
                          {conflict.localVersion} vs Servidor v{conflict.serverVersion}
                        </p>
                      </div>

                      {conflict.status === 'open' && canResolve && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedConflict(conflict);
                            setResolutionChoice('keep_server');
                            setJustification('');
                          }}
                          className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B4A5B]"
                        >
                          <GitCompare className="h-4 w-4" aria-hidden="true" />
                          <span>Resolver conflito</span>
                        </button>
                      )}
                    </div>

                    {diffs.length > 0 && (
                      <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                            <tr>
                              <th className="px-3 py-2 font-semibold">Campo</th>
                              <th className="px-3 py-2 font-semibold">Versão local</th>
                              <th className="px-3 py-2 font-semibold">Versão servidor</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {diffs.map((row) => (
                              <tr key={row.key}>
                                <td className="px-3 py-2 font-mono text-slate-700">{row.key}</td>
                                <td className="px-3 py-2 text-amber-900">{row.localVal}</td>
                                <td className="px-3 py-2 text-sky-900">{row.serverVal}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {conflict.status === 'resolved' && (
                      <div className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <div>
                          <span className="font-semibold">
                            {conflict.resolution === 'keep_server'
                              ? 'Versão do servidor mantida'
                              : 'Versão local aplicada'}
                          </span>{' '}
                          por{' '}
                          {conflict.resolvedBy
                            ? userNameMap.get(conflict.resolvedBy) ?? conflict.resolvedBy
                            : '—'}{' '}
                          em {conflict.resolvedAt ? formatDateTimeBR(conflict.resolvedAt) : '—'}.
                          {conflict.justification && (
                            <p className="mt-0.5 text-emerald-800">
                              Justificativa: {conflict.justification}
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modal de resolução de conflito */}
      <Modal
        open={Boolean(selectedConflict)}
        onClose={() => setSelectedConflict(null)}
        title="Resolver conflito de sincronização"
        maxWidthClass="max-w-lg"
      >
        {selectedConflict && (
          <form onSubmit={(e) => void handleResolveConflict(e)} className="space-y-4">
            <p className="text-sm text-slate-600">
              Escolha qual versão deverá prevalecer para{' '}
              <span className="font-semibold text-slate-900">
                {ENTITY_LABELS[selectedConflict.entity]} ({selectedConflict.recordId.slice(0, 8)})
              </span>
              . A decisão ficará gravada no histórico de auditoria.
            </p>

            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-slate-700">
                Decisão de resolução
              </legend>
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                <input
                  type="radio"
                  name="conflictResolution"
                  checked={resolutionChoice === 'keep_server'}
                  onChange={() => setResolutionChoice('keep_server')}
                  className="mt-1"
                />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Manter versão do servidor (v{selectedConflict.serverVersion})
                  </p>
                  <p className="text-xs text-slate-600">
                    Descarta a modificação local concorrente e sincroniza este dispositivo com o registro da nuvem.
                  </p>
                </div>
              </label>

              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                <input
                  type="radio"
                  name="conflictResolution"
                  checked={resolutionChoice === 'keep_local'}
                  onChange={() => setResolutionChoice('keep_local')}
                  className="mt-1"
                />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Aplicar versão local (promover para v
                    {Math.max(selectedConflict.localVersion, selectedConflict.serverVersion) + 1})
                  </p>
                  <p className="text-xs text-slate-600">
                    Sobrescreve o registro com os dados locais sob responsabilidade do gestor/administrador.
                  </p>
                </div>
              </label>
            </fieldset>

            <div>
              <label
                htmlFor="conflict-justification"
                className="block text-xs font-semibold text-slate-700"
              >
                Justificativa obrigatória
              </label>
              <textarea
                id="conflict-justification"
                rows={3}
                required
                minLength={5}
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
                placeholder="Explique o motivo técnico ou operacional desta decisão..."
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none focus:ring-2 focus:ring-[#0E5A6D]/20"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSelectedConflict(null)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={resolving}
                className="min-h-[44px] rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
              >
                {resolving ? 'Salvando...' : 'Confirmar resolução'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
