import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  PauseCircle,
  PlayCircle,
  Wrench,
  XCircle,
} from 'lucide-react';
import type {
  ActivityStatus,
  EquipmentStatus,
  Priority,
  UserStatus,
  WorkOrderStatus,
} from '../../domain/enums';

export const EquipmentStatusText: React.FC<{ status: EquipmentStatus }> = ({ status }) => {
  if (status === 'Ativo') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Ativo</span>
      </span>
    );
  }
  if (status === 'Em manutenção') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
        <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Em manutenção</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
      <PauseCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Inativo</span>
    </span>
  );
};

export const WorkOrderStatusText: React.FC<{ status: WorkOrderStatus }> = ({ status }) => {
  switch (status) {
    case 'Aberta':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700">
          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Aberta</span>
        </span>
      );
    case 'Em andamento':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
          <PlayCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Em andamento</span>
        </span>
      );
    case 'Concluída':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Concluída</span>
        </span>
      );
    case 'Cancelada':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
          <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Cancelada</span>
        </span>
      );
  }
};

export const ActivityStatusText: React.FC<{
  status: ActivityStatus;
  overdue?: boolean;
  dueSoon?: boolean;
}> = ({ status, overdue = false, dueSoon = false }) => {
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs font-semibold">
      {status === 'Pendente' && (
        <span className="inline-flex items-center gap-1.5 text-blue-700">
          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Pendente</span>
        </span>
      )}
      {status === 'Em andamento' && (
        <span className="inline-flex items-center gap-1.5 text-amber-700">
          <PlayCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Em andamento</span>
        </span>
      )}
      {status === 'Concluída' && (
        <span className="inline-flex items-center gap-1.5 text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Concluída</span>
        </span>
      )}
      {status === 'Cancelada' && (
        <span className="inline-flex items-center gap-1.5 text-slate-600">
          <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Cancelada</span>
        </span>
      )}
      {overdue && (
        <span className="inline-flex items-center gap-1 text-red-700">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Atrasada</span>
        </span>
      )}
      {!overdue && dueSoon && (
        <span className="inline-flex items-center gap-1 text-amber-700">
          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Vence em breve</span>
        </span>
      )}
    </span>
  );
};

export const PriorityText: React.FC<{ priority: Priority }> = ({ priority }) => {
  const color =
    priority === 'Crítica'
      ? 'text-red-700 font-semibold'
      : priority === 'Alta'
        ? 'text-amber-700 font-semibold'
        : priority === 'Média'
          ? 'text-blue-700 font-medium'
          : 'text-slate-600 font-medium';
  return <span className={`text-xs ${color}`}>{priority}</span>;
};

export const UserStatusText: React.FC<{ status: UserStatus }> = ({ status }) => {
  return status === 'Ativo' ? (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Ativo</span>
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
      <PauseCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Inativo</span>
    </span>
  );
};
