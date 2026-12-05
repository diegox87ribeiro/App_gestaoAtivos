import React, { useState } from 'react';
import { FileSpreadsheet, FileText, Loader2 } from 'lucide-react';

interface ReportExportActionsProps {
  onExportPdf?: () => void | Promise<void>;
  onExportCsv?: () => void | Promise<void>;
  disabled?: boolean;
  pdfLabel?: string;
  csvLabel?: string;
  compact?: boolean;
  testIdPrefix?: string;
}

export const ReportExportActions: React.FC<ReportExportActionsProps> = ({
  onExportPdf,
  onExportCsv,
  disabled = false,
  pdfLabel = 'PDF',
  csvLabel = 'CSV',
  compact = false,
  testIdPrefix = 'export',
}) => {
  const [busy, setBusy] = useState<'pdf' | 'csv' | null>(null);

  const runAction = async (kind: 'pdf' | 'csv', fn?: () => void | Promise<void>) => {
    if (!fn || busy || disabled) return;
    setBusy(kind);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };

  const baseClass = compact
    ? 'inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap'
    : 'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap';

  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      {onExportCsv && (
        <button
          type="button"
          onClick={() => void runAction('csv', onExportCsv)}
          disabled={disabled || busy !== null}
          className={baseClass}
          title="Exportar relatório em planilha CSV"
          data-testid={`${testIdPrefix}-csv-btn`}
        >
          {busy === 'csv' ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#0E5A6D]" aria-hidden="true" />
          ) : (
            <FileSpreadsheet className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          )}
          <span>{csvLabel}</span>
        </button>
      )}
      {onExportPdf && (
        <button
          type="button"
          onClick={() => void runAction('pdf', onExportPdf)}
          disabled={disabled || busy !== null}
          className={baseClass}
          title="Emitir relatório oficial em PDF"
          data-testid={`${testIdPrefix}-pdf-btn`}
        >
          {busy === 'pdf' ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#0E5A6D]" aria-hidden="true" />
          ) : (
            <FileText className="h-4 w-4 text-[#0E5A6D]" aria-hidden="true" />
          )}
          <span>{pdfLabel}</span>
        </button>
      )}
    </div>
  );
};
