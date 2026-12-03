import React from 'react';
import { AlertCircle, Inbox } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  action,
}) => (
  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
    <Inbox className="h-8 w-8 text-slate-400" aria-hidden="true" />
    <h3 className="mt-3 text-base font-semibold text-slate-900">{title}</h3>
    <p className="mt-1 max-w-md text-sm text-slate-600">{description}</p>
    {action && <div className="mt-5">{action}</div>}
  </div>
);

export const LoadingState: React.FC<{ label?: string }> = ({
  label = 'Carregando dados locais...',
}) => (
  <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-12 text-sm text-slate-600">
    <span>{label}</span>
  </div>
);

export const ErrorState: React.FC<{ message: string; onRetry?: () => void }> = ({
  message,
  onRetry,
}) => (
  <div
    role="alert"
    className="flex flex-col items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-900"
  >
    <div className="flex items-center gap-2 font-semibold">
      <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>Não foi possível carregar os dados</span>
    </div>
    <p className="text-red-800">{message}</p>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="min-h-[40px] rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100"
      >
        Tentar novamente
      </button>
    )}
  </div>
);
