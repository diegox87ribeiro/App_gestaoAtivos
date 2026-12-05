import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Edit3, Trash2 } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { Code128Barcode } from '../../components/shared/Code128Barcode';
import {
  EquipmentOcrModal,
  type OcrCapturePayload,
} from '../../components/shared/EquipmentOcrModal';
import { PhotoGallerySection } from '../../components/shared/PhotoGallerySection';
import { ReportExportActions } from '../../components/shared/ReportExportActions';
import { SubAssetsSection } from '../../components/shared/SubAssetsSection';
import { EmptyState, LoadingState } from '../../components/ui/EmptyState';
import { ConfirmDeleteModal } from '../../components/ui/Modal';
import {
  ActivityStatusText,
  EquipmentStatusText,
  WorkOrderStatusText,
} from '../../components/ui/StatusDisplay';
import { useToast } from '../../components/ui/ToastProvider';
import { OPERATION_LABELS } from '../../domain/enums';
import { hasPermission } from '../../domain/permissions';
import {
  formatDateBR,
  formatDateTimeBR,
  isActivityDueSoon,
  isActivityOverdue,
} from '../../domain/rules';
import { attachmentService } from '../../services/AttachmentService';
import { equipmentService } from '../../services/EquipmentService';
import {
  useAttachmentsByRecord,
  useEquipmentDetail,
  useEquipmentList,
  useUserDirectory,
} from '../../services/queries';
import {
  emitterFromSession,
  exportEquipmentDetailPdf,
} from '../../services/reportExportService';

export const EquipmentDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const detail = useEquipmentDetail(session, id);
  const allEquipment = useEquipmentList(session) ?? [];
  const attachments = useAttachmentsByRecord(session, 'equipment', id);
  const users = useUserDirectory() ?? [];
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);

  const userNameMap = useMemo(
    () => new Map(users.map((u) => [u.id, u.fullName])),
    [users]
  );

  if (!session) return null;
  if (detail === undefined) return <LoadingState label="Carregando detalhes..." />;
  if (!detail) {
    return (
      <EmptyState
        title="Equipamento não encontrado"
        description="O equipamento solicitado não existe ou foi excluído logicamente."
        action={
          <Link
            to="/equipment"
            className="inline-flex min-h-[44px] items-center rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-medium text-white"
          >
            Voltar à lista
          </Link>
        }
      />
    );
  }

  const {
    equipment,
    parentEquipment,
    ancestors,
    subAssets,
    relatedActivities,
    relatedWorkOrders,
    auditHistory,
  } = detail;
  const canCreate = hasPermission(session.role, 'equipment', 'create');
  const canEdit = hasPermission(session.role, 'equipment', 'edit');
  const canDelete = hasPermission(session.role, 'equipment', 'delete');

  const handleConfirmDelete = async (justification: string) => {
    await equipmentService.softDelete(session, equipment.id, justification);
    showToast(`Equipamento ${equipment.code} excluído logicamente.`, 'success');
    navigate('/equipment');
  };

  const handleSaveOcrPhoto = async (capture: OcrCapturePayload) => {
    const codeVal = capture.barcodeValue ?? capture.ocrText;
    await attachmentService.create(session, {
      entityType: 'equipment',
      recordId: equipment.id,
      category: 'equipment_ocr',
      caption: codeVal ? `Etiqueta Code 128 — ${codeVal}` : `Etiqueta Code 128 — ${equipment.code}`,
      fileName: capture.image.fileName,
      mimeType: capture.image.mimeType,
      width: capture.image.width,
      height: capture.image.height,
      sizeBytes: capture.image.sizeBytes,
      dataUrl: capture.image.dataUrl,
      thumbnailUrl: capture.image.thumbnailUrl,
      ocrText: codeVal,
      ocrConfidence: capture.ocrConfidence,
    });
    showToast(`Foto da etiqueta Code 128 salva no equipamento ${equipment.code}.`, 'success');
  };

  return (
    <div className="space-y-6">
      {ancestors.length > 0 && (
        <nav
          aria-label="Hierarquia do equipamento"
          data-testid="equipment-hierarchy-breadcrumb"
          className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600"
        >
          <span className="font-medium text-slate-500">Hierarquia:</span>
          {ancestors.map((anc) => (
            <React.Fragment key={anc.id}>
              <Link
                to={`/equipment/${anc.id}`}
                className="font-medium text-[#0E5A6D] hover:underline"
              >
                <span className="font-mono font-semibold">{anc.code}</span> · {anc.name}
              </Link>
              <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            </React.Fragment>
          ))}
          <span className="font-semibold text-slate-900">
            <span className="font-mono">{equipment.code}</span> (Sub-ativo atual)
          </span>
        </nav>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Link
            to={parentEquipment ? `/equipment/${parentEquipment.id}` : '/equipment'}
            aria-label={
              parentEquipment
                ? `Voltar para equipamento pai ${parentEquipment.code}`
                : 'Voltar para equipamentos'
            }
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-[#0E5A6D]">
                {equipment.code}
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <EquipmentStatusText status={equipment.status} />
              {parentEquipment && (
                <>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-xs font-medium text-slate-600">
                    Sub-ativo de{' '}
                    <Link
                      to={`/equipment/${parentEquipment.id}`}
                      className="font-mono font-semibold text-[#0E5A6D] hover:underline"
                    >
                      {parentEquipment.code}
                    </Link>
                  </span>
                </>
              )}
              {equipment.isDemo && (
                <>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-xs font-semibold text-amber-700">Demonstrativo</span>
                </>
              )}
            </div>
            <h1 className="mt-1 text-xl font-bold text-slate-900">{equipment.name}</h1>
            <p className="mt-0.5 text-xs text-slate-500 font-mono">
              UUID: {equipment.id} · v{equipment.version}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ReportExportActions
            testIdPrefix="equipment-detail-export"
            pdfLabel="Ficha PDF"
            onExportPdf={async () => {
              try {
                const res = await exportEquipmentDetailPdf(
                  {
                    equipment,
                    parentEquipment,
                    subAssets,
                    relatedWorkOrders,
                    relatedActivities,
                    attachments: attachments ?? [],
                    auditHistory,
                    userNameMap,
                  },
                  emitterFromSession(session),
                );
                showToast(
                  `Ficha técnica ${res.fileName} salva na ${res.savedLocation}.`,
                  'success',
                );
              } catch (err) {
                showToast(
                  err instanceof Error ? err.message : 'Erro ao salvar ficha PDF na pasta Downloads.',
                  'error',
                );
              }
            }}
          />
          {canEdit && (
            <Link
              to={`/equipment/${equipment.id}/edit`}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              <Edit3 className="h-4 w-4" aria-hidden="true" />
              <span>Editar</span>
            </Link>
          )}
          {canDelete && (
            <button
              type="button"
              onClick={() => setDeleteOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-100"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Excluir</span>
            </button>
          )}
        </div>
      </div>

      {/* Dados técnicos e localização */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900">Dados do equipamento</h2>
        {equipment.description && (
          <p className="mt-2 text-sm text-slate-700">{equipment.description}</p>
        )}
        <dl className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-xs text-slate-500">TAG</dt>
            <dd className="mt-0.5 font-mono font-medium text-slate-900">
              {equipment.tag || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Fabricante / Modelo</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {[equipment.manufacturer, equipment.model].filter(Boolean).join(' · ') || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Número de série</dt>
            <dd className="mt-0.5 font-mono font-medium text-slate-900">
              {equipment.serialNumber || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Linha / Setor</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {[equipment.productionLine, equipment.sector].filter(Boolean).join(' · ') || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Localização</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {equipment.location || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">IP / Sistema operacional</dt>
            <dd className="mt-0.5 font-mono text-xs font-medium text-slate-900">
              {[equipment.ipAddress, equipment.operatingSystem]
                .filter(Boolean)
                .join(' · ') || '—'}
            </dd>
          </div>
        </dl>

        {(equipment.tag || equipment.code) && (
          <div className="mt-5 border-t border-slate-100 pt-4">
            <Code128Barcode
              value={equipment.tag || equipment.code}
              label={`${equipment.name}${equipment.sector ? ` · ${equipment.sector}` : ''}`}
            />
          </div>
        )}
      </section>

      {/* Sub-ativos vinculados (hierarquia de ativos) */}
      <SubAssetsSection
        session={session}
        parentEquipment={equipment}
        subAssets={subAssets}
        allEquipment={allEquipment}
        canCreate={canCreate}
        canEdit={canEdit}
      />

      {/* Fotos e leituras OCR do equipamento */}
      <PhotoGallerySection
        session={session}
        entityType="equipment"
        recordId={equipment.id}
        attachments={attachments}
        canEdit={canEdit}
        userNameMap={userNameMap}
        onOpenOcr={canEdit ? () => setOcrOpen(true) : undefined}
      />

      {/* OTs e Atividades relacionadas (navegáveis) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">
              Atividades vinculadas ({relatedActivities.length})
            </h2>
          </div>
          {relatedActivities.length === 0 ? (
            <p className="px-5 py-6 text-sm text-slate-500">
              Nenhuma atividade vinculada a este equipamento.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {relatedActivities.map((act) => (
                <li key={act.id}>
                  <Link
                    to={`/activities/${act.id}`}
                    className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">
                        {act.title}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <ActivityStatusText
                          status={act.status}
                          overdue={isActivityOverdue(act)}
                          dueSoon={isActivityDueSoon(act)}
                        />
                        {act.plannedDeadline && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              Prazo: {formatDateBR(act.plannedDeadline)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <span className="font-mono text-sm font-semibold text-[#0E5A6D] tabular-nums">
                      {act.progress}%
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">
              Ordens de trabalho relacionadas ({relatedWorkOrders.length})
            </h2>
          </div>
          {relatedWorkOrders.length === 0 ? (
            <p className="px-5 py-6 text-sm text-slate-500">
              Nenhuma ordem de trabalho relacionada a este equipamento.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {relatedWorkOrders.map((wo) => (
                <li key={wo.id}>
                  <Link
                    to={`/work-orders/${wo.id}`}
                    className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold text-[#0E5A6D]">
                        {wo.provisionalNumber}
                      </p>
                      <p className="truncate text-sm font-medium text-slate-900">
                        {wo.title}
                      </p>
                    </div>
                    <WorkOrderStatusText status={wo.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Histórico do registro (somente leitura) */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Histórico de alterações do equipamento ({auditHistory.length})
          </h2>
        </div>
        {auditHistory.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">
            Nenhum evento de auditoria registrado.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 text-xs">
            {auditHistory.map((log) => (
              <li
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-3"
              >
                <div>
                  <span className="font-semibold text-slate-900">
                    {OPERATION_LABELS[log.operation]}
                  </span>
                  <span className="mx-2 text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-slate-600">
                    {userNameMap.get(log.userId) ?? log.userId.slice(0, 8)}
                  </span>
                  {log.justification && (
                    <p className="mt-0.5 text-slate-500">
                      Justificativa: {log.justification}
                    </p>
                  )}
                </div>
                <span className="font-mono text-slate-500 tabular-nums">
                  {formatDateTimeBR(log.timestamp)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <EquipmentOcrModal
        open={ocrOpen}
        onClose={() => setOcrOpen(false)}
        mode="prefill"
        onApplyPrefill={(capture) => {
          void handleSaveOcrPhoto(capture);
        }}
      />

      <ConfirmDeleteModal
        open={deleteOpen}
        title={`Excluir equipamento ${equipment.code}`}
        description="O equipamento será ocultado das listas ativas e seus vínculos com atividades serão removidos logicamente na mesma transação. Eventuais sub-ativos vinculados serão preservados como equipamentos principais. O histórico de auditoria será mantido."
        affectedLabel="Registros impactados pela exclusão deste equipamento:"
        affectedItems={[
          ...subAssets.map((s) => `Sub-ativo desvinculado: ${s.code} — ${s.name}`),
          ...relatedActivities.map((a) => `Atividade: ${a.title} (${a.status})`),
        ]}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteOpen(false)}
      />
    </div>
  );
};
