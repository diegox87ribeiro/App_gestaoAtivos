import React from 'react';
import { CloudOff, Info } from 'lucide-react';
import { ENTITY_LABELS, OPERATION_LABELS } from '../../domain/enums';
import { formatDateTimeBR } from '../../domain/rules';
import { usePendingSyncOperations } from '../../services/queries';
import { SYNC_DISABLED_MESSAGE } from '../../sync/LocalOnlySyncProvider';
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

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Fila local de operações pendentes (${operations.length})`}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-700">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0E5A6D]" aria-hidden="true" />
          <div>
            <p className="font-medium text-slate-900">{SYNC_DISABLED_MESSAGE}</p>
            <p className="mt-0.5 text-xs text-slate-600">
              Todas as alterações ficam armazenadas localmente no IndexedDB e registradas nesta
              fila somente leitura para sincronização futura (Etapa 3). Nenhum dado é enviado.
            </p>
          </div>
        </div>

        {operations.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center text-sm text-slate-500">
            <CloudOff className="h-7 w-7 text-slate-400" aria-hidden="true" />
            <p className="mt-2">Nenhuma operação pendente registrada até o momento.</p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Entidade</th>
                  <th className="px-3 py-2.5 font-semibold">Operação</th>
                  <th className="px-3 py-2.5 font-semibold">Registro (ID)</th>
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
                    <td className="px-3 py-2.5 font-mono text-slate-500">
                      {op.recordId.slice(0, 8)}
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
      </div>
    </Modal>
  );
};
