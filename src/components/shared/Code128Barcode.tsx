import React, { useMemo } from 'react';
import { Download, Printer } from 'lucide-react';
import { encodeCode128 } from '../../domain/code128';

interface Code128BarcodeProps {
  value: string;
  label?: string;
  barHeight?: number;
  moduleWidth?: number;
  showActions?: boolean;
  compact?: boolean;
  className?: string;
}

export const Code128Barcode: React.FC<Code128BarcodeProps> = ({
  value,
  label,
  barHeight = 62,
  moduleWidth = 2,
  showActions = true,
  compact = false,
  className,
}) => {
  const encoded = useMemo(() => encodeCode128(value), [value]);

  if (!encoded) {
    return null;
  }

  const svgWidth = encoded.totalModules * moduleWidth;
  const textHeight = compact ? 18 : 22;
  const topPad = compact ? 8 : 12;
  const svgHeight = topPad + barHeight + textHeight + 6;

  const buildSvgMarkup = () => {
    const rects = encoded.bars
      .map(
        (bar) =>
          `<rect x="${bar.x * moduleWidth}" y="${topPad}" width="${bar.width * moduleWidth}" height="${barHeight}" fill="#0f172a"/>`,
      )
      .join('');
    const safeText = encoded.value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const safeLabel = (label ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    const headerHeight = safeLabel ? 22 : 0;
    const totalH = svgHeight + headerHeight;
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${svgWidth}" height="${totalH}" viewBox="0 0 ${svgWidth} ${totalH}">`,
      `<rect width="100%" height="100%" fill="#ffffff"/>`,
      safeLabel
        ? `<text x="${svgWidth / 2}" y="16" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="11" font-weight="600" fill="#334155">${safeLabel}</text>`
        : '',
      `<g transform="translate(0,${headerHeight})">`,
      rects,
      `<text x="${svgWidth / 2}" y="${topPad + barHeight + 17}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="14" font-weight="700" letter-spacing="2" fill="#0f172a">${safeText}</text>`,
      `</g>`,
      `</svg>`,
    ].join('');
  };

  const handleDownloadSvg = () => {
    const markup = buildSvgMarkup();
    const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `etiqueta-code128-${encoded.value.replace(/[^a-zA-Z0-9_-]/g, '_')}.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    const markup = buildSvgMarkup();
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument;
    if (doc) {
      doc.open();
      doc.write(`<!doctype html><html><head><title>Etiqueta Code 128 - ${encoded.value}</title><style>
        body { margin: 24px; display: flex; justify-content: center; align-items: center; font-family: sans-serif; }
        .tag { border: 1px solid #cbd5e1; padding: 12px 16px; border-radius: 6px; display: inline-block; }
        @media print { .tag { border: none; padding: 0; } }
      </style></head><body><div class="tag">${markup}</div></body></html>`);
      doc.close();
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    }
    setTimeout(() => iframe.remove(), 1000);
  };

  return (
    <div
      className={[
        'rounded-lg border border-slate-200 bg-white',
        compact ? 'p-2.5' : 'p-3.5',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      data-testid="code128-barcode"
      data-barcode-value={encoded.value}
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Etiqueta Code 128
          </p>
          {label && (
            <p className="text-xs font-medium text-slate-700 truncate">{label}</p>
          )}
        </div>
        {showActions && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleDownloadSvg}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              title="Baixar etiqueta Code 128 em SVG"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">SVG</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              title="Imprimir etiqueta Code 128"
            >
              <Printer className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Imprimir</span>
            </button>
          </div>
        )}
      </div>

      <div className="flex justify-center rounded-md border border-slate-100 bg-white px-2 py-2 overflow-x-auto">
        <svg
          width={svgWidth}
          height={svgHeight}
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="max-w-full h-auto"
          role="img"
          aria-label={`Código de barras Code 128: ${encoded.value}`}
        >
          <rect width="100%" height="100%" fill="#ffffff" />
          {encoded.bars.map((bar, idx) => (
            <rect
              key={idx}
              x={bar.x * moduleWidth}
              y={topPad}
              width={bar.width * moduleWidth}
              height={barHeight}
              fill="#0f172a"
            />
          ))}
          <text
            x={svgWidth / 2}
            y={topPad + barHeight + (compact ? 14 : 17)}
            textAnchor="middle"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
            fontSize={compact ? 12 : 14}
            fontWeight={700}
            letterSpacing="2"
            fill="#0f172a"
          >
            {encoded.value}
          </text>
        </svg>
      </div>
    </div>
  );
};
