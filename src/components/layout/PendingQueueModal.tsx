import React from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, AlertTriangle, ArrowRight, Cloud, CloudOff, RefreshCw } from 'lucide-react';
import { useCloudAuth } from '../../app/CloudAuthContext';
import { ENTITY_LABELS, OPERATION_LABELS, SYNC_QUEUE_STATUS_LABELS } from '../../domain/enums';
import { formatDateTimeBR } from '../../domain/rules';
import {
  useOpenSyncConflictsCount,
  usePendingSyncOperations,
} from '../../services/queries';
import { useOnlineStatus } from '../../sync/useOnlineStatus';
import { Modal } from '../ui/Modal';

interface PendingQueueModalProps {
  open: boolean;
  onClose: () => void;
}

export const PendingQueueModal: React.FC<PendingQueueModalProps> = ({
  open,
  onClose,
}) => {
  const operations = usePendingSyncOperations() ?? [];
  const openConflictsCount = useOpenSyncConflictsCount();
  const isOnline = useOnlineStatus();
  const {
    cloudUser,
    syncing,
    lastSyncedAt,
    syncError,
    signInWithGoogle,
    syncNow,
  } = useCloudAuth();

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Sincronização e fila local (${operations.length})`}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3 text-sm text-slate-700">
            {cloudUser ? (
              <Cloud className="mt-0.5 h-5 w-5 shrink-0 text-[#0E5A6D]" aria-hidden="true" />
            ) : (
              <CloudOff className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
            )}
            <div>
              {cloudUser ? (
                <>
                  <p className="font-semibold text-slate-900">
                    Conta Google conectada ({cloudUser.email || cloudUser.displayName})
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {lastSyncedAt
                      ? `Última sincronização em ${formatDateTimeBR(lastSyncedAt)}.`
                      : 'Pronto para sincronizar alterações locais com a nuvem.'}
                  </p>
                </>
              ) : (
                <>
                  <p className="font-semibold text-slate-900">
                    Modo somente local neste dispositivo
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Conecte sua conta Google para fazer backup e sincronizar equipamentos, OTs,
                    atividades e fotos entre dispositivos.
                  </p>
                </>
              )}
            </div>
          </div>

          <div className="shrink-0">
            {cloudUser ? (
              <button
                type="button"
                onClick={() => void syncNow(false)}
                disabled={syncing || !isOnline}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0B4A5B] disabled:opacity-50 sm:w-auto"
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
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0B4A5B] disabled:opacity-50 sm:w-auto"
              >
                <Cloud className="h-4 w-4" aria-hidden="true" />
                <span>{syncing ? 'Conectando...' : 'Conectar conta Google'}</span>
              </button>
            )}
          </div>
        </div>

        {openConflictsCount > 0 && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-lg border border-purple-200 bg-purple-50 p-3 text-xs text-purple-900"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Há <strong>{openConflictsCount}</strong> conflito(s) aguardando revisão.
              </span>
            </div>
            <Link
              to="/sync"
              onClick={onClose}
              className="font-semibold text-purple-800 underline"
            >
              Revisar
            </Link>
          </div>
        )}

        {syncError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{syncError}</span>
          </div>
        )}

        {operations.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center text-sm text-slate-500">
            <Cloud className="h-7 w-7 text-slate-400" aria-hidden="true" />
            <p className="mt-2">Nenhuma alteração pendente na fila local.</p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Entidade</th>
                  <th className="px-3 py-2.5 font-semibold">Operação</th>
                  <th className="px-3 py-2.5 font-semibold">Estado</th>
                  <th className="px-3 py-2.5 font-semibold">Horário local</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {operations.map((op) => (
                  <tr key={op.operationId}>
                    <td className="px-3 py-2.5 font-medium text-slate-800">
                      {ENTITY_LABELS[op.entity]}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">
                      {OPERATION_LABELS[op.operation]}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {SYNC_QUEUE_STATUS_LABELS[op.status]}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-600 tabular-nums">
                      {formatDateTimeBR(op.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex justify-end border-t border-slate-100 pt-3">
          <Link
            to="/sync"
            onClick={onClose}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <span>Abrir central de sincronização</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </Modal>
  );
};
