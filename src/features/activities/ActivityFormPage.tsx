import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Save } from 'lucide-react';
import { ZodError } from 'zod';
import { useAuth } from '../../app/AuthContext';
import { EquipmentMultiSelect } from '../../components/shared/EquipmentMultiSelect';
import type { OcrCapturePayload } from '../../components/shared/EquipmentOcrModal';
import {
  DraftPhotoPicker,
  type DraftPhotoItem,
} from '../../components/shared/PhotoGallerySection';
import { CollapsibleSection } from '../../components/ui/CollapsibleSection';
import { EmptyState, LoadingState } from '../../components/ui/EmptyState';
import { useToast } from '../../components/ui/ToastProvider';
import {
  ACTIVITY_STATUSES,
  PRIORITIES,
  type ActivityStatus,
  type Priority,
} from '../../domain/enums';
import { canReopenCompletedActivity, hasPermission } from '../../domain/permissions';
import { fromInputDateValue, toInputDateValue } from '../../domain/rules';
import type { Equipment } from '../../domain/types';
import { activityService } from '../../services/ActivityService';
import { attachmentService } from '../../services/AttachmentService';
import {
  useEquipmentList,
  useUserDirectory,
  useWorkOrderList,
} from '../../services/queries';

export const ActivityFormPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const isEditing = Boolean(id);
  const { session } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const workOrders = useWorkOrderList(session);
  const equipmentList = useEquipmentList(session) ?? [];
  const users = useUserDirectory() ?? [];

  const [loading, setLoading] = useState(isEditing);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [originalStatus, setOriginalStatus] = useState<ActivityStatus>('Pendente');
  const [workOrderId, setWorkOrderId] = useState(searchParams.get('workOrderId') ?? '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [responsibleId, setResponsibleId] = useState(session?.userId ?? '');
  const [priority, setPriority] = useState<Priority>('Média');
  const [status, setStatus] = useState<ActivityStatus>('Pendente');
  const [plannedStart, setPlannedStart] = useState('');
  const [plannedDeadline, setPlannedDeadline] = useState('');
  const [actualStart, setActualStart] = useState('');
  const [actualEnd, setActualEnd] = useState('');
  const [progress, setProgress] = useState(0);
  const [equipmentIds, setEquipmentIds] = useState<string[]>([]);
  const [reopenJustification, setReopenJustification] = useState('');
  const [draftPhotos, setDraftPhotos] = useState<DraftPhotoItem[]>([]);

  useEffect(() => {
    if (!isEditing && !workOrderId && workOrders && workOrders.length > 0) {
      setWorkOrderId(workOrders[0].id);
    }
  }, [isEditing, workOrderId, workOrders]);

  useEffect(() => {
    if (!isEditing || !id || !session) return;
    let cancelled = false;
    const load = async () => {
      try {
        const detail = await activityService.getDetail(session, id);
        if (!cancelled) {
          if (!detail) {
            setError('Atividade não encontrada.');
          } else {
            const { activity, linkedEquipmentIds } = detail;
            setOriginalStatus(activity.status);
            setWorkOrderId(activity.workOrderId);
            setTitle(activity.title);
            setDescription(activity.description);
            setResponsibleId(activity.responsibleId);
            setPriority(activity.priority);
            setStatus(activity.status);
            setPlannedStart(toInputDateValue(activity.plannedStart));
            setPlannedDeadline(toInputDateValue(activity.plannedDeadline));
            setActualStart(toInputDateValue(activity.actualStart));
            setActualEnd(toInputDateValue(activity.actualEnd));
            setProgress(activity.progress);
            setEquipmentIds(linkedEquipmentIds);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Erro ao carregar atividade.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [isEditing, id, session]);

  if (!session) return null;
  if (loading || workOrders === undefined) {
    return <LoadingState label="Carregando formulário de atividade..." />;
  }

  if (!isEditing && workOrders.length === 0) {
    return (
      <EmptyState
        title="Crie uma Ordem de Trabalho primeiro"
        description="Pela regra de negócio da Etapa 1, toda atividade deve pertencer obrigatoriamente a uma Ordem de Trabalho ativa."
        action={
          <Link
            to="/work-orders/new"
            className="inline-flex min-h-[44px] items-center rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white"
          >
            Criar Ordem de Trabalho
          </Link>
        }
      />
    );
  }

  const isReopening = isEditing && originalStatus === 'Concluída' && status !== 'Concluída';
  const canReopen = canReopenCompletedActivity(session.role);
  const canSaveEquipmentOcrPhoto = hasPermission(session.role, 'equipment', 'edit');

  const handleOcrEquipmentSelected = async (
    eq: Equipment,
    capture: OcrCapturePayload | null,
    savePhoto: boolean
  ) => {
    if (savePhoto && capture && canSaveEquipmentOcrPhoto) {
      try {
        await attachmentService.create(session, {
          entityType: 'equipment',
          recordId: eq.id,
          category: 'equipment_ocr',
          caption: `Apontamento OCR via atividade (${eq.code})`,
          fileName: capture.image.fileName,
          mimeType: capture.image.mimeType,
          width: capture.image.width,
          height: capture.image.height,
          sizeBytes: capture.image.sizeBytes,
          dataUrl: capture.image.dataUrl,
          thumbnailUrl: capture.image.thumbnailUrl,
          ocrText: capture.ocrText || null,
          ocrConfidence: capture.ocrConfidence,
        });
        showToast(`Equipamento ${eq.code} vinculado e foto OCR salva.`, 'success');
        return;
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Equipamento vinculado, mas não foi possível salvar a foto OCR.',
          'error'
        );
        return;
      }
    }
    showToast(`Equipamento ${eq.code} vinculado via leitura OCR.`, 'success');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const payload = {
        workOrderId,
        title,
        description,
        responsibleId: responsibleId || session.userId,
        priority,
        status,
        plannedStart: fromInputDateValue(plannedStart),
        plannedDeadline: fromInputDateValue(plannedDeadline),
        actualStart: fromInputDateValue(actualStart),
        actualEnd: fromInputDateValue(actualEnd),
        progress,
        equipmentIds,
        justification: isReopening ? reopenJustification : null,
      };

      const saved =
        isEditing && id
          ? await activityService.update(session, id, payload)
          : await activityService.create(session, payload);

      if (draftPhotos.length > 0) {
        await attachmentService.createBatch(
          session,
          draftPhotos.map((draft) => ({
            entityType: 'activities' as const,
            recordId: saved.id,
            category: draft.category,
            caption: draft.caption,
            fileName: draft.image.fileName,
            mimeType: draft.image.mimeType,
            width: draft.image.width,
            height: draft.image.height,
            sizeBytes: draft.image.sizeBytes,
            dataUrl: draft.image.dataUrl,
            thumbnailUrl: draft.image.thumbnailUrl,
            ocrText: draft.ocrText,
            ocrConfidence: draft.ocrConfidence,
          }))
        );
      }

      const photoSuffix =
        draftPhotos.length > 0
          ? ` com ${draftPhotos.length} foto(s) anexada(s)`
          : '';
      showToast(
        isEditing
          ? `Atividade "${saved.title}" atualizada localmente${photoSuffix}.`
          : `Atividade "${saved.title}" criada localmente${photoSuffix}.`,
        'success'
      );
      navigate(`/activities/${saved.id}`);
    } catch (err) {
      if (err instanceof ZodError) {
        setError(err.issues[0]?.message ?? 'Verifique os campos preenchidos.');
      } else {
        setError(err instanceof Error ? err.message : 'Erro ao salvar atividade.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-center gap-3">
        <Link
          to={isEditing && id ? `/activities/${id}` : '/activities'}
          aria-label="Voltar"
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {isEditing ? 'Editar atividade' : 'Nova atividade'}
          </h1>
          <p className="text-xs text-slate-500">
            Toda atividade pertence a uma OT e pode vincular múltiplos equipamentos.
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <CollapsibleSection
          title="Identificação e vínculo com OT"
          subtitle="Ordem de Trabalho obrigatória, título, responsável e prioridade"
          defaultOpen
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="act-wo" className="block text-sm font-medium text-slate-700">
                Ordem de Trabalho (OT) *
              </label>
              <select
                id="act-wo"
                required
                value={workOrderId}
                onChange={(e) => setWorkOrderId(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              >
                <option value="">Selecione uma OT...</option>
                {workOrders.map((wo) => (
                  <option key={wo.id} value={wo.id}>
                    {wo.provisionalNumber} — {wo.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="act-title" className="block text-sm font-medium text-slate-700">
                Título da atividade *
              </label>
              <input
                id="act-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: AT-001 — Programação da máquina MQ-001"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="act-responsible"
                className="block text-sm font-medium text-slate-700"
              >
                Responsável *
              </label>
              <select
                id="act-responsible"
                value={responsibleId}
                onChange={(e) => setResponsibleId(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.employeeId})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="act-priority"
                className="block text-sm font-medium text-slate-700"
              >
                Prioridade *
              </label>
              <select
                id="act-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="act-description"
                className="block text-sm font-medium text-slate-700"
              >
                Descrição técnica
              </label>
              <textarea
                id="act-description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title="Execução, progresso e prazos"
          subtitle="Status, percentual de conclusão e datas planejadas/reais"
          defaultOpen
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="act-status" className="block text-sm font-medium text-slate-700">
                Status *
              </label>
              <select
                id="act-status"
                value={status}
                onChange={(e) => {
                  const next = e.target.value as ActivityStatus;
                  setStatus(next);
                  if (next === 'Concluída') setProgress(100);
                }}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              >
                {ACTIVITY_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="act-progress"
                className="block text-sm font-medium text-slate-700"
              >
                Progresso ({progress}%)
              </label>
              <div className="mt-2 flex items-center gap-3">
                <input
                  id="act-progress"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={progress}
                  onChange={(e) => setProgress(Number(e.target.value))}
                  className="w-full accent-[#0E5A6D]"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  aria-label="Percentual numérico de progresso"
                  value={progress}
                  onChange={(e) => setProgress(Math.max(0, Math.min(100, Number(e.target.value))))}
                  className="min-h-[44px] w-20 rounded-lg border border-slate-300 px-2 py-1 text-center font-mono text-sm tabular-nums"
                />
              </div>
            </div>

            {isReopening && (
              <div className="sm:col-span-2 rounded-lg border border-amber-200 bg-amber-50 p-3.5">
                {!canReopen ? (
                  <p className="text-xs font-medium text-red-700">
                    Seu perfil ({session.role}) não tem permissão para reabrir uma atividade
                    concluída. Solicite a um Gestor ou Administrador.
                  </p>
                ) : (
                  <div>
                    <label
                      htmlFor="act-reopen-just"
                      className="block text-xs font-semibold text-amber-950"
                    >
                      Justificativa obrigatória para reabertura *
                    </label>
                    <textarea
                      id="act-reopen-just"
                      rows={2}
                      required
                      value={reopenJustification}
                      onChange={(e) => setReopenJustification(e.target.value)}
                      placeholder="Informe o motivo da reabertura da atividade..."
                      className="mt-1.5 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
                    />
                  </div>
                )}
              </div>
            )}

            <div>
              <label
                htmlFor="act-planned-start"
                className="block text-sm font-medium text-slate-700"
              >
                Início planejado
              </label>
              <input
                id="act-planned-start"
                type="date"
                value={plannedStart}
                onChange={(e) => setPlannedStart(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="act-planned-deadline"
                className="block text-sm font-medium text-slate-700"
              >
                Prazo planejado
              </label>
              <input
                id="act-planned-deadline"
                type="date"
                value={plannedDeadline}
                onChange={(e) => setPlannedDeadline(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="act-actual-start"
                className="block text-sm font-medium text-slate-700"
              >
                Início real
              </label>
              <input
                id="act-actual-start"
                type="date"
                value={actualStart}
                onChange={(e) => setActualStart(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="act-actual-end"
                className="block text-sm font-medium text-slate-700"
              >
                Conclusão real (editável)
              </label>
              <input
                id="act-actual-end"
                type="date"
                value={actualEnd}
                onChange={(e) => setActualEnd(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title="Equipamentos vinculados (seleção múltipla)"
          subtitle="Selecione manualmente ou aponte o equipamento pela foto da placa (OCR)"
          defaultOpen
        >
          <EquipmentMultiSelect
            equipmentList={equipmentList}
            selectedIds={equipmentIds}
            onChange={setEquipmentIds}
            canSaveOcrPhoto={canSaveEquipmentOcrPhoto}
            onOcrEquipmentSelected={handleOcrEquipmentSelected}
          />
        </CollapsibleSection>

        <CollapsibleSection
          title={`Fotos da atividade${draftPhotos.length > 0 ? ` (${draftPhotos.length} pendente(s))` : ''}`}
          subtitle="Capture ou anexe evidências (Antes, Durante, Depois ou Evidência) para salvar junto com a atividade"
          defaultOpen={draftPhotos.length > 0}
        >
          <DraftPhotoPicker
            entityType="activities"
            items={draftPhotos}
            onChange={setDraftPhotos}
          />
        </CollapsibleSection>

        <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
          <Link
            to={isEditing && id ? `/activities/${id}` : '/activities'}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </Link>
          <button
            type="submit"
            disabled={submitting || (isReopening && !canReopen)}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0E5A6D] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{submitting ? 'Salvando...' : 'Salvar atividade'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
