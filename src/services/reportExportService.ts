import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { encodeCode128 } from '../domain/code128';
import { ATTACHMENT_CATEGORY_LABELS, OPERATION_LABELS } from '../domain/enums';
import {
  buildActivityDetailCsvDataset,
  buildCsvContent,
  formatExportTimestampSlug,
  type ReportTableDataset,
} from '../domain/reportFormatters';
import { formatDateBR, formatDateTimeBR, isActivityOverdue } from '../domain/rules';
import { saveFileToDownloads } from './fileDownloadService';
import type {
  Activity,
  AuditLog,
  Equipment,
  LocalSession,
  MediaAttachment,
  Subactivity,
  WorkOrder,
} from '../domain/types';

const IMS_TEAL: [number, number, number] = [14, 90, 109]; // #0E5A6D
const SLATE_900: [number, number, number] = [15, 23, 42];
const SLATE_600: [number, number, number] = [71, 85, 105];
const SLATE_200: [number, number, number] = [226, 232, 240];
const SLATE_50: [number, number, number] = [248, 250, 252];

export interface PdfEmitterMeta {
  emittedBy: string;
  role: string;
  emittedAt?: string;
}

export function emitterFromSession(session: LocalSession): PdfEmitterMeta {
  return {
    emittedBy: session.fullName,
    role: session.role,
    emittedAt: formatDateTimeBR(new Date().toISOString()),
  };
}

/**
 * Exports any report dataset as a UTF-8 BOM CSV file (Brazilian Excel semicolon default or comma)
 * and saves directly to the device Downloads folder (Android native MediaStore / Capacitor / Web).
 */
export async function exportTableToCsv(
  dataset: ReportTableDataset,
  options?: { delimiter?: ';' | ',' },
): Promise<{ fileName: string; rowCount: number; savedLocation: string }> {
  const csv = buildCsvContent(dataset.headers, dataset.rows, {
    delimiter: options?.delimiter ?? ';',
    includeBom: true,
  });
  const fileName = `${dataset.fileBaseName}.csv`;
  const mimeType = 'text/csv;charset=utf-8';
  const blob = new Blob([csv], { type: mimeType });
  const saved = await saveFileToDownloads(blob, fileName, mimeType);
  return {
    fileName: saved.fileName,
    rowCount: dataset.rows.length,
    savedLocation: saved.savedLocation,
  };
}

function drawPdfHeader(
  doc: jsPDF,
  title: string,
  subtitle: string,
  meta: PdfEmitterMeta,
): number {
  const pageWidth = doc.internal.pageSize.getWidth();

  // Top teal brand bar
  doc.setFillColor(...IMS_TEAL);
  doc.rect(0, 0, pageWidth, 24, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('IMS — INDUSTRIAL MANAGEMENT SYSTEM', 14, 10.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const emittedAt = meta.emittedAt ?? formatDateTimeBR(new Date().toISOString());
  doc.text(`Emitido em ${emittedAt} · ${meta.emittedBy} (${meta.role})`, 14, 17.5);

  // Report title block
  doc.setTextColor(...SLATE_900);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(title, 14, 34);

  doc.setTextColor(...SLATE_600);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(subtitle, 14, 40);

  return 45;
}

function applyPdfFooters(doc: jsPDF, docCode: string): void {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.3);
    doc.line(14, pageHeight - 13, pageWidth - 14, pageHeight - 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_600);
    doc.text(`IMS Relatório Oficial · ${docCode}`, 14, pageHeight - 8);
    doc.text(`Página ${i} de ${totalPages}`, pageWidth - 14, pageHeight - 8, { align: 'right' });
  }
}

function drawSummaryStrip(
  doc: jsPDF,
  metrics: Array<{ label: string; value: string }>,
  startY: number,
): number {
  if (!metrics.length) return startY;
  const pageWidth = doc.internal.pageSize.getWidth();
  const usableWidth = pageWidth - 28;
  const gap = 3;
  const cardW = (usableWidth - gap * (metrics.length - 1)) / metrics.length;
  const cardH = 15;

  metrics.forEach((m, idx) => {
    const x = 14 + idx * (cardW + gap);
    doc.setFillColor(...SLATE_50);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, startY, cardW, cardH, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE_600);
    doc.text(m.label.toUpperCase(), x + 3, startY + 5.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...SLATE_900);
    doc.text(m.value, x + 3, startY + 12);
  });

  return startY + cardH + 5;
}

/**
 * Exports a tabular report dataset to a professionally formatted multi-page PDF.
 */
export async function exportTableToPdf(
  dataset: ReportTableDataset,
  meta: PdfEmitterMeta,
): Promise<{ fileName: string; rowCount: number; savedLocation: string }> {
  const orientation = dataset.headers.length >= 7 ? 'landscape' : 'portrait';
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });

  let cursorY = drawPdfHeader(doc, dataset.title, dataset.subtitle, meta);

  if (dataset.summaryMetrics && dataset.summaryMetrics.length > 0) {
    cursorY = drawSummaryStrip(doc, dataset.summaryMetrics, cursorY);
  }

  if (dataset.appliedFilters && dataset.appliedFilters.length > 0) {
    const filterLine = dataset.appliedFilters
      .map((f) => `${f.label}: ${f.value}`)
      .join('  |  ');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_600);
    doc.text(`Filtros aplicados: ${filterLine}`, 14, cursorY);
    cursorY += 5;
  }

  autoTable(doc, {
    startY: cursorY,
    head: [dataset.headers],
    body: dataset.rows.length > 0 ? dataset.rows : [['Nenhum registro encontrado com os filtros aplicados.']],
    margin: { left: 14, right: 14, bottom: 18 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: dataset.headers.length >= 10 ? 7.2 : 8,
      cellPadding: 2.2,
      textColor: SLATE_900,
      lineColor: SLATE_200,
      lineWidth: 0.2,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: IMS_TEAL,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'left',
    },
    alternateRowStyles: {
      fillColor: SLATE_50,
    },
  });

  applyPdfFooters(doc, dataset.fileBaseName);

  const fileName = `${dataset.fileBaseName}.pdf`;
  const pdfBlob = doc.output('blob');
  const saved = await saveFileToDownloads(pdfBlob, fileName, 'application/pdf');
  return {
    fileName: saved.fileName,
    rowCount: dataset.rows.length,
    savedLocation: saved.savedLocation,
  };
}

/**
 * Draws an ISO/IEC 15417 Code 128 barcode cleanly as crisp vector rectangles inside jsPDF.
 */
function drawCode128VectorOnPdf(
  doc: jsPDF,
  value: string,
  x: number,
  y: number,
  maxWidthMm: number,
  barHeightMm: number,
): void {
  const encoded = encodeCode128(value, 6);
  if (!encoded) return;

  const moduleMm = Math.min(0.45, maxWidthMm / encoded.totalModules);
  const totalWidthMm = encoded.totalModules * moduleMm;
  const offsetX = x + (maxWidthMm - totalWidthMm) / 2;

  doc.setFillColor(15, 23, 42);
  for (const bar of encoded.bars) {
    doc.rect(offsetX + bar.x * moduleMm, y, bar.width * moduleMm, barHeightMm, 'F');
  }

  doc.setFont('courier', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_900);
  doc.text(encoded.value, x + maxWidthMm / 2, y + barHeightMm + 4, { align: 'center' });
}

/**
 * Generates an executive PDF technical dossier for a single Equipment asset,
 * including vector Code 128 barcode, specs, related OTs/activities, and attached photos.
 */
export async function exportEquipmentDetailPdf(
  params: {
    equipment: Equipment;
    relatedWorkOrders: WorkOrder[];
    relatedActivities: Activity[];
    attachments: MediaAttachment[];
    auditHistory: AuditLog[];
    userNameMap: Map<string, string>;
    parentEquipment?: Equipment | null;
    subAssets?: Equipment[];
  },
  meta: PdfEmitterMeta,
): Promise<{ fileName: string; savedLocation: string }> {
  const {
    equipment,
    relatedWorkOrders,
    relatedActivities,
    attachments,
    auditHistory,
    userNameMap,
    parentEquipment = null,
    subAssets = [],
  } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const slug = (equipment.tag || equipment.code || equipment.id.slice(0, 8)).replace(
    /[^a-zA-Z0-9_-]/g,
    '_',
  );
  const fileBase = `ims-ficha-equipamento-${slug}-${formatExportTimestampSlug()}`;

  let y = drawPdfHeader(
    doc,
    `Ficha Técnica de Equipamento — ${equipment.code}`,
    `${equipment.name} · Status: ${equipment.status}`,
    meta,
  );

  // Barcode box on the right + key specs on the left
  const tagVal = equipment.tag || equipment.code;
  if (tagVal) {
    const boxW = 66;
    const boxX = pageWidth - 14 - boxW;
    doc.setDrawColor(...SLATE_200);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(boxX, y - 1, boxW, 24, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...SLATE_600);
    doc.text('ETIQUETA CODE 128', boxX + boxW / 2, y + 3.2, { align: 'center' });
    drawCode128VectorOnPdf(doc, tagVal, boxX + 3, y + 5, boxW - 6, 12);
  }

  const leftFields: Array<[string, string]> = [
    ['Código / TAG', `${equipment.code || '—'}  |  TAG: ${equipment.tag || '—'}`],
    ...(parentEquipment
      ? ([['Equipamento Pai', `${parentEquipment.code} — ${parentEquipment.name}`]] as Array<
          [string, string]
        >)
      : []),
    ['Fabricante / Modelo', [equipment.manufacturer, equipment.model].filter(Boolean).join(' · ') || '—'],
    ['Nº de Série', equipment.serialNumber || '—'],
    ['Linha / Setor', [equipment.productionLine, equipment.sector].filter(Boolean).join(' · ') || '—'],
    ['Localização', equipment.location || '—'],
    ['IP / SO', [equipment.ipAddress, equipment.operatingSystem].filter(Boolean).join(' · ') || '—'],
  ];

  let fieldY = y + 2;
  for (const [label, val] of leftFields) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE_600);
    doc.text(`${label}:`, 14, fieldY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_900);
    doc.text(val, 46, fieldY);
    fieldY += 5.2;
  }

  y = Math.max(y + 27, fieldY + 2);

  if (equipment.description) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_900);
    doc.text('Descrição', 14, y);
    y += 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_600);
    const wrapped = doc.splitTextToSize(equipment.description, pageWidth - 28);
    doc.text(wrapped, 14, y);
    y += wrapped.length * 4 + 4;
  }

  // Linked Sub-assets (Hierarchy)
  if (subAssets.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...SLATE_900);
    doc.text(`Sub-ativos Vinculados (${subAssets.length})`, 14, y);

    autoTable(doc, {
      startY: y + 2.5,
      head: [['Código', 'TAG', 'Nome', 'Fabricante / Modelo', 'Status']],
      body: subAssets.map((sub) => [
        sub.code,
        sub.tag || '—',
        sub.name,
        [sub.manufacturer, sub.model].filter(Boolean).join(' · ') || '—',
        sub.status,
      ]),
      margin: { left: 14, right: 14, bottom: 18 },
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 2, textColor: SLATE_900, lineColor: SLATE_200 },
      headStyles: { fillColor: IMS_TEAL, textColor: [255, 255, 255] },
      alternateRowStyles: { fillColor: SLATE_50 },
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    y = ((doc as any).lastAutoTable?.finalY ?? y + 20) + 8;
  }

  // Related Work Orders
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...SLATE_900);
  doc.text(`Ordens de Trabalho Relacionadas (${relatedWorkOrders.length})`, 14, y);

  autoTable(doc, {
    startY: y + 2.5,
    head: [['Número OT', 'Título', 'Tipo', 'Prioridade', 'Status']],
    body:
      relatedWorkOrders.length > 0
        ? relatedWorkOrders.map((wo) => [
            wo.provisionalNumber,
            wo.title,
            wo.interventionType,
            wo.priority,
            wo.status,
          ])
        : [['—', 'Nenhuma OT relacionada', '—', '—', '—']],
    margin: { left: 14, right: 14, bottom: 18 },
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2, textColor: SLATE_900, lineColor: SLATE_200 },
    headStyles: { fillColor: IMS_TEAL, textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: SLATE_50 },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 20) + 8;

  // Related Activities
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...SLATE_900);
  doc.text(`Atividades Vinculadas (${relatedActivities.length})`, 14, y);

  autoTable(doc, {
    startY: y + 2.5,
    head: [['Atividade', 'Status', 'Prioridade', 'Progresso', 'Prazo']],
    body:
      relatedActivities.length > 0
        ? relatedActivities.map((act) => [
            act.title,
            act.status,
            act.priority,
            `${act.progress}%`,
            act.plannedDeadline ? formatDateBR(act.plannedDeadline) : '—',
          ])
        : [['Nenhuma atividade vinculada', '—', '—', '—', '—']],
    margin: { left: 14, right: 14, bottom: 18 },
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2, textColor: SLATE_900, lineColor: SLATE_200 },
    headStyles: { fillColor: IMS_TEAL, textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: SLATE_50 },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 20) + 8;

  // Embed up to 4 attached photos if available
  const photoItems = attachments.filter((a) => !a.deletedAt && a.dataUrl.startsWith('data:image/')).slice(0, 4);
  if (photoItems.length > 0) {
    if (y > 220) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...SLATE_900);
    doc.text(`Evidências Fotográficas e Etiquetas (${photoItems.length})`, 14, y);
    y += 4;

    const thumbW = 86;
    const thumbH = 54;
    photoItems.forEach((item, idx) => {
      const col = idx % 2;
      if (col === 0 && idx > 0) y += thumbH + 12;
      if (y + thumbH + 10 > 275) {
        doc.addPage();
        y = 20;
      }
      const x = 14 + col * (thumbW + 10);
      doc.setDrawColor(...SLATE_200);
      doc.roundedRect(x, y, thumbW, thumbH + 8, 1.5, 1.5, 'S');
      try {
        const format = item.dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
        doc.addImage(item.dataUrl, format, x + 2, y + 2, thumbW - 4, thumbH - 4, undefined, 'FAST');
      } catch {
        // Skip corrupt image silently
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...SLATE_600);
      const cap = item.caption || ATTACHMENT_CATEGORY_LABELS[item.category];
      doc.text(cap.slice(0, 48), x + 2.5, y + thumbH + 5);
    });
    y += thumbH + 14;
  }

  // Audit history summary (latest 10)
  if (auditHistory.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...SLATE_900);
    doc.text(`Histórico Recente de Auditoria (${Math.min(10, auditHistory.length)} de ${auditHistory.length})`, 14, y);

    autoTable(doc, {
      startY: y + 2.5,
      head: [['Data/Hora', 'Operação', 'Usuário', 'Justificativa']],
      body: auditHistory.slice(0, 10).map((log) => [
        formatDateTimeBR(log.timestamp),
        OPERATION_LABELS[log.operation],
        userNameMap.get(log.userId) ?? log.userId.slice(0, 8),
        log.justification || '—',
      ]),
      margin: { left: 14, right: 14, bottom: 18 },
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 2, textColor: SLATE_900, lineColor: SLATE_200 },
      headStyles: { fillColor: IMS_TEAL, textColor: [255, 255, 255] },
      alternateRowStyles: { fillColor: SLATE_50 },
    });
  }

  applyPdfFooters(doc, fileBase);
  const fileName = `${fileBase}.pdf`;
  const saved = await saveFileToDownloads(doc.output('blob'), fileName, 'application/pdf');
  return { fileName: saved.fileName, savedLocation: saved.savedLocation };
}

/**
 * Generates an executive PDF dossier for a single Work Order (OT),
 * consolidating metadata, calculated progress, all activities, and audit history.
 */
export async function exportWorkOrderDetailPdf(
  params: {
    workOrder: WorkOrder;
    activities: Activity[];
    computedProgress: number;
    auditHistory: AuditLog[];
    userNameMap: Map<string, string>;
  },
  meta: PdfEmitterMeta,
): Promise<{ fileName: string; savedLocation: string }> {
  const { workOrder, activities, computedProgress, auditHistory, userNameMap } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const slug = workOrder.provisionalNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileBase = `ims-ot-${slug}-${formatExportTimestampSlug()}`;

  let y = drawPdfHeader(
    doc,
    `Ordem de Trabalho — ${workOrder.provisionalNumber}`,
    `${workOrder.title} · ${workOrder.interventionType}`,
    meta,
  );

  y = drawSummaryStrip(
    doc,
    [
      { label: 'Status', value: workOrder.status },
      { label: 'Prioridade', value: workOrder.priority },
      { label: 'Progresso', value: `${computedProgress}%` },
      { label: 'Atividades', value: String(activities.length) },
    ],
    y,
  );

  const infoRows: Array<[string, string, string, string]> = [
    [
      'Responsável',
      userNameMap.get(workOrder.responsibleId) ?? '—',
      'Abertura',
      formatDateTimeBR(workOrder.openedAt),
    ],
    [
      'Início Planejado',
      workOrder.plannedStart ? formatDateBR(workOrder.plannedStart) : '—',
      'Término Planejado',
      workOrder.plannedEnd ? formatDateBR(workOrder.plannedEnd) : '—',
    ],
    [
      'Solicitante',
      userNameMap.get(workOrder.requesterId) ?? '—',
      'Término Real',
      workOrder.actualEnd ? formatDateTimeBR(workOrder.actualEnd) : '—',
    ],
  ];

  autoTable(doc, {
    startY: y,
    body: infoRows,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.4, textColor: SLATE_900, lineColor: SLATE_200 },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: SLATE_50, cellWidth: 34 },
      2: { fontStyle: 'bold', fillColor: SLATE_50, cellWidth: 36 },
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 25) + 6;

  if (workOrder.description) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...SLATE_900);
    doc.text('Descrição Técnica da Intervenção', 14, y);
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_600);
    const wrapped = doc.splitTextToSize(workOrder.description, pageWidth - 28);
    doc.text(wrapped, 14, y);
    y += wrapped.length * 4 + 5;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...SLATE_900);
  doc.text(`Atividades da Ordem de Trabalho (${activities.length})`, 14, y);

  autoTable(doc, {
    startY: y + 2.5,
    head: [['Atividade', 'Responsável', 'Prioridade', 'Status', 'Progresso', 'Prazo']],
    body:
      activities.length > 0
        ? activities.map((act) => [
            act.title,
            userNameMap.get(act.responsibleId) ?? '—',
            act.priority,
            act.status,
            `${act.progress}%`,
            act.plannedDeadline ? formatDateBR(act.plannedDeadline) : '—',
          ])
        : [['Nenhuma atividade registrada nesta OT', '—', '—', '—', '—', '—']],
    margin: { left: 14, right: 14, bottom: 18 },
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.2, textColor: SLATE_900, lineColor: SLATE_200 },
    headStyles: { fillColor: IMS_TEAL, textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: SLATE_50 },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 25) + 8;

  if (auditHistory.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...SLATE_900);
    doc.text(`Histórico de Auditoria (${Math.min(10, auditHistory.length)} de ${auditHistory.length})`, 14, y);

    autoTable(doc, {
      startY: y + 2.5,
      head: [['Data/Hora', 'Operação', 'Usuário', 'Justificativa']],
      body: auditHistory.slice(0, 10).map((log) => [
        formatDateTimeBR(log.timestamp),
        OPERATION_LABELS[log.operation],
        userNameMap.get(log.userId) ?? log.userId.slice(0, 8),
        log.justification || '—',
      ]),
      margin: { left: 14, right: 14, bottom: 18 },
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 2, textColor: SLATE_900, lineColor: SLATE_200 },
      headStyles: { fillColor: IMS_TEAL, textColor: [255, 255, 255] },
      alternateRowStyles: { fillColor: SLATE_50 },
    });
  }

  applyPdfFooters(doc, fileBase);
  const fileName = `${fileBase}.pdf`;
  const saved = await saveFileToDownloads(doc.output('blob'), fileName, 'application/pdf');
  return { fileName: saved.fileName, savedLocation: saved.savedLocation };
}

/**
 * Exports a single Activity (with linked equipment and subactivities) to a UTF-8 BOM CSV file
 * saved directly to the device Downloads folder.
 */
export async function exportActivityDetailCsv(
  params: {
    activity: Activity;
    workOrder: WorkOrder | null;
    linkedEquipment: Equipment[];
    subactivities: Subactivity[];
    userNameMap: Map<string, string>;
    photoCount?: number;
  },
  options?: { delimiter?: ';' | ',' },
): Promise<{ fileName: string; rowCount: number; savedLocation: string }> {
  const dataset = buildActivityDetailCsvDataset(params);
  return exportTableToCsv(dataset, options);
}

/**
 * Generates an executive PDF report for a single Activity, consolidating OT metadata,
 * progress, linked equipment, subactivities, photographic evidence, and audit history,
 * saved directly to the device Downloads folder.
 */
export async function exportActivityDetailPdf(
  params: {
    activity: Activity;
    workOrder: WorkOrder | null;
    linkedEquipment: Equipment[];
    subactivities: Subactivity[];
    attachments: MediaAttachment[];
    auditHistory: AuditLog[];
    userNameMap: Map<string, string>;
  },
  meta: PdfEmitterMeta,
): Promise<{ fileName: string; savedLocation: string }> {
  const {
    activity,
    workOrder,
    linkedEquipment,
    subactivities,
    attachments,
    auditHistory,
    userNameMap,
  } = params;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const slug = (workOrder?.provisionalNumber || activity.id.slice(0, 8)).replace(
    /[^a-zA-Z0-9_-]/g,
    '_',
  );
  const fileBase = `ims-atividade-${slug}-${formatExportTimestampSlug()}`;

  const overdue = isActivityOverdue(activity);
  const deadlineLabel =
    activity.status === 'Concluída'
      ? 'Concluída'
      : activity.status === 'Cancelada'
        ? 'Cancelada'
        : overdue
          ? 'Atrasada'
          : 'No prazo';

  let y = drawPdfHeader(
    doc,
    `Relatório de Atividade — ${activity.title}`,
    `${workOrder ? `OT ${workOrder.provisionalNumber} — ${workOrder.title}` : 'Atividade operacional'} · Situação: ${deadlineLabel}`,
    meta,
  );

  y = drawSummaryStrip(
    doc,
    [
      { label: 'Status', value: activity.status },
      { label: 'Prioridade', value: activity.priority },
      { label: 'Progresso', value: `${activity.progress}%` },
      { label: 'Subatividades', value: String(subactivities.length) },
    ],
    y,
  );

  const infoRows: Array<[string, string, string, string]> = [
    [
      'Responsável',
      userNameMap.get(activity.responsibleId) ?? '—',
      'Ordem de Trabalho',
      workOrder ? workOrder.provisionalNumber : '—',
    ],
    [
      'Início Planejado',
      activity.plannedStart ? formatDateBR(activity.plannedStart) : '—',
      'Prazo Planejado',
      activity.plannedDeadline ? formatDateBR(activity.plannedDeadline) : '—',
    ],
    [
      'Início Real',
      activity.actualStart ? formatDateTimeBR(activity.actualStart) : '—',
      'Término Real',
      activity.actualEnd ? formatDateTimeBR(activity.actualEnd) : '—',
    ],
  ];

  autoTable(doc, {
    startY: y,
    body: infoRows,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.4, textColor: SLATE_900, lineColor: SLATE_200 },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: SLATE_50, cellWidth: 34 },
      2: { fontStyle: 'bold', fillColor: SLATE_50, cellWidth: 36 },
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 25) + 6;

  if (activity.description) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...SLATE_900);
    doc.text('Descrição Técnica da Atividade', 14, y);
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_600);
    const wrapped = doc.splitTextToSize(activity.description, pageWidth - 28);
    doc.text(wrapped, 14, y);
    y += wrapped.length * 4 + 5;
  }

  // Linked equipment
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...SLATE_900);
  doc.text(`Equipamentos Vinculados (${linkedEquipment.length})`, 14, y);

  autoTable(doc, {
    startY: y + 2.5,
    head: [['Código', 'TAG', 'Nome', 'Linha / Setor', 'Status']],
    body:
      linkedEquipment.length > 0
        ? linkedEquipment.map((eq) => [
            eq.code,
            eq.tag || '—',
            eq.name,
            [eq.productionLine, eq.sector].filter(Boolean).join(' · ') || '—',
            eq.status,
          ])
        : [['—', '—', 'Nenhum equipamento vinculado a esta atividade', '—', '—']],
    margin: { left: 14, right: 14, bottom: 18 },
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2, textColor: SLATE_900, lineColor: SLATE_200 },
    headStyles: { fillColor: IMS_TEAL, textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: SLATE_50 },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 20) + 8;

  // Subactivities
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...SLATE_900);
  doc.text(`Subatividades (${subactivities.length})`, 14, y);

  autoTable(doc, {
    startY: y + 2.5,
    head: [['Subatividade', 'Responsável', 'Status', 'Progresso', 'Prazo']],
    body:
      subactivities.length > 0
        ? subactivities.map((sub) => [
            sub.title,
            userNameMap.get(sub.responsibleId) ?? '—',
            sub.status,
            `${sub.progress}%`,
            sub.plannedDeadline ? formatDateBR(sub.plannedDeadline) : '—',
          ])
        : [['Nenhuma subatividade cadastrada', '—', '—', '—', '—']],
    margin: { left: 14, right: 14, bottom: 18 },
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.2, textColor: SLATE_900, lineColor: SLATE_200 },
    headStyles: { fillColor: IMS_TEAL, textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: SLATE_50 },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 20) + 8;

  // Embedded photos (up to 4)
  const photoItems = attachments
    .filter((a) => !a.deletedAt && a.dataUrl.startsWith('data:image/'))
    .slice(0, 4);
  if (photoItems.length > 0) {
    if (y > 220) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...SLATE_900);
    doc.text(`Evidências Fotográficas (${photoItems.length})`, 14, y);
    y += 4;

    const thumbW = 86;
    const thumbH = 54;
    photoItems.forEach((item, idx) => {
      const col = idx % 2;
      if (col === 0 && idx > 0) y += thumbH + 12;
      if (y + thumbH + 10 > 275) {
        doc.addPage();
        y = 20;
      }
      const x = 14 + col * (thumbW + 10);
      doc.setDrawColor(...SLATE_200);
      doc.roundedRect(x, y, thumbW, thumbH + 8, 1.5, 1.5, 'S');
      try {
        const format = item.dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
        doc.addImage(item.dataUrl, format, x + 2, y + 2, thumbW - 4, thumbH - 4, undefined, 'FAST');
      } catch {
        // Skip corrupt image silently
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...SLATE_600);
      const cap = item.caption || ATTACHMENT_CATEGORY_LABELS[item.category];
      doc.text(cap.slice(0, 48), x + 2.5, y + thumbH + 5);
    });
    y += thumbH + 14;
  }

  // Audit history summary (latest 10)
  if (auditHistory.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...SLATE_900);
    doc.text(
      `Histórico de Auditoria (${Math.min(10, auditHistory.length)} de ${auditHistory.length})`,
      14,
      y,
    );

    autoTable(doc, {
      startY: y + 2.5,
      head: [['Data/Hora', 'Operação', 'Usuário', 'Justificativa']],
      body: auditHistory.slice(0, 10).map((log) => [
        formatDateTimeBR(log.timestamp),
        OPERATION_LABELS[log.operation],
        userNameMap.get(log.userId) ?? log.userId.slice(0, 8),
        log.justification || '—',
      ]),
      margin: { left: 14, right: 14, bottom: 18 },
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 2, textColor: SLATE_900, lineColor: SLATE_200 },
      headStyles: { fillColor: IMS_TEAL, textColor: [255, 255, 255] },
      alternateRowStyles: { fillColor: SLATE_50 },
    });
  }

  applyPdfFooters(doc, fileBase);
  const fileName = `${fileBase}.pdf`;
  const saved = await saveFileToDownloads(doc.output('blob'), fileName, 'application/pdf');
  return { fileName: saved.fileName, savedLocation: saved.savedLocation };
}
