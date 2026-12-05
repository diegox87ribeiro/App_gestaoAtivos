import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Edit3, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { PhotoGallerySection } from '../../components/shared/PhotoGallerySection';
import { ReportExportActions } from '../../components/shared/ReportExportActions';
import { EmptyState, LoadingState } from '../../components/ui/EmptyState';
import { ConfirmDeleteModal, Modal } from '../../components/ui/Modal';
import { ActivityStatusText, PriorityText } from '../../components/ui/StatusDisplay';
import { useToast } from '../../components/ui/ToastProvider';
import {
  ACTIVITY_STATUSES,
  OPERATION_LABELS,
  type ActivityStatus,
} from '../../domain/enums';
import { canReopenCompletedActivity, hasPermission } from '../../domain/permissions';
import {
  formatDateBR,
  formatDateTimeBR,
  fromInputDateValue,
  isActivityDueSoon,
  isActivityOverdue,
  toInputDateValue,
} from '../../domain/rules';
import type { Subactivity } from '../../domain/types';
import { activityService } from '../../services/ActivityService';
import {
  useActivityDetail,
  useAttachmentsByRecord,
  useUserDirectory,
} from '../../services/queries';
import {
  emitterFromSession,
  exportActivityDetailCsv,
  exportActivityDetailPdf,
} from '../../services/reportExportService';

export const ActivityDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const detail = useActivityDetail(session, id);
  const attachments = useAttachmentsByRecord(session, 'activities', id) ?? [];
  const users = useUserDirectory() ?? [];

  const [deleteOpen, setDeleteOpen] = useState(false);

  // Reopen justification modal
  const [reopenTargetStatus, setReopenTargetStatus] = useState<ActivityStatus | null>(null);
  const [reopenJust, setReopenJust] = useState('');

  // Subactivity form modal
  const [subModalOpen, setSubModalOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<Subactivity | null>(null);
  const [subTitle, setSubTitle] = useState('');
  const [subDesc, setSubDesc] = useState('');
  const [subResp, setSubResp] = useState('');
  const [subStatus, setSubStatus] = useState<ActivityStatus>('Pendente');
  const [subDeadline, setSubDeadline] = useState('');
  const [subProgress, setSubProgress] = useState(0);
  const [subSaving, setSubSaving] = useState(false);
  const [subToDelete, setSubToDelete] = useState<Subactivity | null>(null);

  const userNameMap = useMemo(
    () => new Map(users.map((u) => [u.id, u.fullName])),
    [users]
  );

  if (!session) return null;
  if (detail === undefined) return <LoadingState label="Carregando atividade..." />;
  if (!detail) {
    return (
      <EmptyState
        title="Atividade não encontrada"
        description="Esta atividade não existe ou foi excluída logicamente."
        action={
          <Link
            to="/activities"
            className="inline-flex min-h-[44px] items-center rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-medium text-white"
          >
            Voltar às atividades
          </Link>
        }
      />
    );
  }

  const { activity, workOrder, linkedEquipment, subactivities, auditHistory } = detail;
  const canEdit = hasPermission(session.role, 'activities', 'edit');
  const canCreate = hasPermission(session.role, 'activities', 'create');
  const canDelete = hasPermission(session.role, 'activities', 'delete');

  const handleQuickStatus = async (nextStatus: ActivityStatus) => {
    if (nextStatus === activity.status) return;
    if (activity.status === 'Concluída' && nextStatus !== 'Concluída') {
      if (!canReopenCompletedActivity(session.role)) {
        showToast(
          'Apenas Gestor ou Administrador pode reabrir uma atividade concluída.',
          'error'
        );
        return;
      }
      setReopenJust('');
      setReopenTargetStatus(nextStatus);
      return;
    }
    try {
      await activityService.quickUpdateProgressAndStatus(session, activity.id, {
        status: nextStatus,
      });
      showToast(`Status alterado para "${nextStatus}".`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao alterar status.', 'error');
    }
  };

  const handleConfirmReopen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reopenTargetStatus) return;
    try {
      await activityService.quickUpdateProgressAndStatus(session, activity.id, {
        status: reopenTargetStatus,
        justification: reopenJust,
      });
      showToast(`Atividade reaberta com status "${reopenTargetStatus}".`, 'success');
      setReopenTargetStatus(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao reabrir atividade.', 'error');
    }
  };

  const handleQuickProgress = async (nextProgress: number) => {
    try {
      const nextStatus: ActivityStatus =
        nextProgress === 100
          ? 'Concluída'
          : nextProgress > 0 && activity.status === 'Pendente'
            ? 'Em andamento'
            : activity.status;
      if (activity.status === 'Concluída' && nextProgress < 100) {
        if (!canReopenCompletedActivity(session.role)) {
          showToast(
            'Apenas Gestor ou Administrador pode reabrir uma atividade concluída.',
            'error'
          );
          return;
        }
        setReopenJust('');
        setReopenTargetStatus('Em andamento');
        return;
      }
      await activityService.quickUpdateProgressAndStatus(session, activity.id, {
        progress: nextProgress,
        status: nextStatus,
      });
      showToast(`Progresso atualizado para ${nextProgress}%.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar progresso.', 'error');
    }
  };

  const handleConfirmDeleteActivity = async (justification: string) => {
    await activityService.softDelete(session, activity.id, justification);
    showToast(`Atividade "${activity.title}" excluída logicamente.`, 'success');
    navigate(workOrder ? `/work-orders/${workOrder.id}` : '/activities');
  };

  const openNewSubModal = () => {
    setEditingSub(null);
    setSubTitle('');
    setSubDesc('');
    setSubResp(session.userId);
    setSubStatus('Pendente');
    setSubDeadline('');
    setSubProgress(0);
    setSubModalOpen(true);
  };

  const openEditSubModal = (sub: Subactivity) => {
    setEditingSub(sub);
    setSubTitle(sub.title);
    setSubDesc(sub.description);
    setSubResp(sub.responsibleId);
    setSubStatus(sub.status);
    setSubDeadline(toInputDateValue(sub.plannedDeadline));
    setSubProgress(sub.progress);
    setSubModalOpen(true);
  };

  const handleSaveSubactivity = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubSaving(true);
    try {
      if (editingSub) {
        await activityService.updateSubactivity(session, editingSub.id, {
          title: subTitle,
          description: subDesc,
          responsibleId: subResp || session.userId,
          status: subStatus,
          plannedDeadline: fromInputDateValue(subDeadline),
          progress: subProgress,
        });
        showToast('Subatividade atualizada.', 'success');
      } else {
        await activityService.createSubactivity(session, {
          activityId: activity.id,
          title: subTitle,
          description: subDesc,
          responsibleId: subResp || session.userId,
          status: subStatus,
          plannedDeadline: fromInputDateValue(subDeadline),
          progress: subProgress,
        });
        showToast('Subatividade adicionada.', 'success');
      }
      setSubModalOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar subatividade.', 'error');
    } finally {
      setSubSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Link
            to={workOrder ? `/work-orders/${workOrder.id}` : '/activities'}
            aria-label="Voltar"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {workOrder && (
                <>
                  <Link
                    to={`/work-orders/${workOrder.id}`}
                    className="font-mono font-bold text-[#0E5A6D] hover:underline"
                  >
                    {workOrder.provisionalNumber}
                  </Link>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                </>
              )}
              <ActivityStatusText
                status={activity.status}
                overdue={isActivityOverdue(activity)}
                dueSoon={isActivityDueSoon(activity)}
              />
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <PriorityText priority={activity.priority} />
            </div>
            <h1 className="mt-1 text-xl font-bold text-slate-900">{activity.title}</h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ReportExportActions
            testIdPrefix="activity-detail-export"
            csvLabel="CSV"
            pdfLabel="Relatório PDF"
            onExportCsv={async () => {
              try {
                const res = await exportActivityDetailCsv({
                  activity,
                  workOrder,
                  linkedEquipment,
                  subactivities,
                  userNameMap,
                  photoCount: attachments.length,
                });
                showToast(
                  `Planilha ${res.fileName} salva na ${res.savedLocation} (${res.rowCount} linha(s)).`,
                  'success',
                );
              } catch (err) {
                showToast(
                  err instanceof Error
                    ? err.message
                    : 'Erro ao salvar relatório CSV na pasta Downloads.',
                  'error',
                );
              }
            }}
            onExportPdf={async () => {
              try {
                const res = await exportActivityDetailPdf(
                  {
                    activity,
                    workOrder,
                    linkedEquipment,
                    subactivities,
                    attachments,
                    auditHistory,
                    userNameMap,
                  },
                  emitterFromSession(session),
                );
                showToast(
                  `Relatório PDF ${res.fileName} salvo na ${res.savedLocation}.`,
                  'success',
                );
              } catch (err) {
                showToast(
                  err instanceof Error
                    ? err.message
                    : 'Erro ao salvar relatório PDF na pasta Downloads.',
                  'error',
                );
              }
            }}
          />
          {canEdit && (
            <Link
              to={`/activities/${activity.id}/edit`}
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

      {/* Atualização rápida (celular e desktop) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex-1 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Progresso da atividade</span>
              <span className="font-mono text-sm text-[#0E5A6D] tabular-nums">
                {activity.progress}%
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#0E5A6D] transition-all"
                style={{ width: `${activity.progress}%` }}
              />
            </div>
            {canEdit && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {[0, 25, 50, 75, 100].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => void handleQuickProgress(val)}
                    className={`min-h-[44px] min-w-[52px] rounded-lg border px-3 text-xs font-semibold tabular-nums transition-colors ${
                      activity.progress === val
                        ? 'border-[#0E5A6D] bg-[#0E5A6D] text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {val}%
                  </button>
                ))}
              </div>
            )}
          </div>

          {canEdit && (
            <div className="lg:w-60">
              <label
                htmlFor="act-quick-status"
                className="block text-xs font-medium text-slate-600"
              >
                Atualização rápida de status
              </label>
              <select
                id="act-quick-status"
                value={activity.status}
                onChange={(e) => void handleQuickStatus(e.target.value as ActivityStatus)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              >
                {ACTIVITY_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {activity.description && (
          <p className="text-sm text-slate-700">{activity.description}</p>
        )}

        <dl className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs text-slate-500">Responsável</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {userNameMap.get(activity.responsibleId) ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Ordem de Trabalho</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {workOrder ? (
                <Link
                  to={`/work-orders/${workOrder.id}`}
                  className="text-[#0E5A6D] hover:underline"
                >
                  {workOrder.provisionalNumber}
                </Link>
              ) : (
                '—'
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Planejado (início → prazo)</dt>
            <dd className="mt-0.5 font-mono text-xs font-medium text-slate-900 tabular-nums">
              {formatDateBR(activity.plannedStart)} → {formatDateBR(activity.plannedDeadline)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Real (início → fim)</dt>
            <dd className="mt-0.5 font-mono text-xs font-medium text-slate-900 tabular-nums">
              {formatDateBR(activity.actualStart)} → {formatDateBR(activity.actualEnd)}
            </dd>
          </div>
        </dl>
      </section>

      {/* Equipamentos vinculados + Subatividades */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">
              Equipamentos vinculados ({linkedEquipment.length})
            </h2>
            {canEdit && (
              <Link
                to={`/activities/${activity.id}/edit`}
                className="text-xs font-medium text-[#0E5A6D] hover:underline"
              >
                Gerenciar vínculos
              </Link>
            )}
          </div>
          {linkedEquipment.length === 0 ? (
            <p className="px-5 py-6 text-sm text-slate-500">
              Nenhum equipamento vinculado a esta atividade.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {linkedEquipment.map((eq) => (
                <li key={eq.id}>
                  <Link
                    to={`/equipment/${eq.id}`}
                    className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-bold text-[#0E5A6D]">{eq.code}</p>
                      <p className="truncate text-sm font-medium text-slate-900">{eq.name}</p>
                    </div>
                    <span className="text-xs text-slate-500">{eq.productionLine || eq.tag}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">
              Subatividades ({subactivities.length})
            </h2>
            {canCreate && (
              <button
                type="button"
                onClick={openNewSubModal}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#0E5A6D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B4A5B]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Nova subatividade</span>
              </button>
            )}
          </div>
          {subactivities.length === 0 ? (
            <p className="px-5 py-6 text-sm text-slate-500">
              Nenhuma subatividade cadastrada (nível único).
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {subactivities.map((sub) => (
                <li key={sub.id} className="px-5 py-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">{sub.title}</p>
                      {sub.description && (
                        <p className="mt-0.5 text-xs text-slate-600">{sub.description}</p>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <ActivityStatusText status={sub.status} />
                        <span aria-hidden="true">·</span>
                        <span>{userNameMap.get(sub.responsibleId) ?? '—'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono font-semibold text-[#0E5A6D] tabular-nums">
                          {sub.progress}%
                        </span>
                        {sub.plannedDeadline && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {formatDateBR(sub.plannedDeadline)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openEditSubModal(sub)}
                          aria-label={`Editar subatividade ${sub.title}`}
                          className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Edit3 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setSubToDelete(sub)}
                          aria-label={`Excluir subatividade ${sub.title}`}
                          className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Registro fotográfico da atividade */}
      <PhotoGallerySection
        session={session}
        entityType="activities"
        recordId={activity.id}
        attachments={attachments}
        canEdit={canEdit}
        userNameMap={userNameMap}
      />

      {/* Histórico da atividade */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Histórico de alterações da atividade ({auditHistory.length})
          </h2>
        </div>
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
      </section>

      {/* Modal de criação/edição de subatividade */}
      <Modal
        open={subModalOpen}
        onClose={() => setSubModalOpen(false)}
        title={editingSub ? 'Editar subatividade' : 'Nova subatividade'}
      >
        <form onSubmit={handleSaveSubactivity} className="space-y-4">
          <div>
            <label htmlFor="sub-title" className="block text-sm font-medium text-slate-700">
              Título *
            </label>
            <input
              id="sub-title"
              type="text"
              required
              value={subTitle}
              onChange={(e) => setSubTitle(e.target.value)}
              placeholder="Ex.: Validar backup do CLP"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="sub-desc" className="block text-sm font-medium text-slate-700">
              Descrição
            </label>
            <textarea
              id="sub-desc"
              rows={2}
              value={subDesc}
              onChange={(e) => setSubDesc(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="sub-resp" className="block text-sm font-medium text-slate-700">
                Responsável *
              </label>
              <select
                id="sub-resp"
                value={subResp}
                onChange={(e) => setSubResp(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sub-status" className="block text-sm font-medium text-slate-700">
                Status
              </label>
              <select
                id="sub-status"
                value={subStatus}
                onChange={(e) => {
                  const st = e.target.value as ActivityStatus;
                  setSubStatus(st);
                  if (st === 'Concluída') setSubProgress(100);
                }}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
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
                htmlFor="sub-deadline"
                className="block text-sm font-medium text-slate-700"
              >
                Prazo planejado
              </label>
              <input
                id="sub-deadline"
                type="date"
                value={subDeadline}
                onChange={(e) => setSubDeadline(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="sub-progress"
                className="block text-sm font-medium text-slate-700"
              >
                Progresso (%)
              </label>
              <input
                id="sub-progress"
                type="number"
                min={0}
                max={100}
                value={subProgress}
                onChange={(e) => setSubProgress(Math.max(0, Math.min(100, Number(e.target.value))))}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setSubModalOpen(false)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={subSaving}
              className="min-h-[44px] rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B]"
            >
              {subSaving ? 'Salvando...' : 'Salvar subatividade'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal de justificativa para reabertura */}
      <Modal
        open={reopenTargetStatus !== null}
        onClose={() => setReopenTargetStatus(null)}
        title="Reabrir atividade concluída"
      >
        <form onSubmit={handleConfirmReopen} className="space-y-4">
          <p className="text-sm text-slate-600">
            Para alterar uma atividade já concluída para <strong>{reopenTargetStatus}</strong>,
            informe a justificativa técnica (registrada na auditoria).
          </p>
          <div>
            <label htmlFor="reopen-just-modal" className="block text-sm font-medium text-slate-700">
              Justificativa obrigatória *
            </label>
            <textarea
              id="reopen-just-modal"
              rows={3}
              required
              minLength={5}
              value={reopenJust}
              onChange={(e) => setReopenJust(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReopenTargetStatus(null)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white"
            >
              Confirmar reabertura
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={deleteOpen}
        title={`Excluir atividade`}
        description={`A atividade "${activity.title}", suas subatividades, fotos anexadas e seus vínculos com equipamentos serão excluídos logicamente na mesma transação e permanecerão no Histórico.`}
        affectedLabel="Subatividades que serão excluídas em cascata:"
        affectedItems={subactivities.map((s) => `${s.title} (${s.status})`)}
        onConfirm={handleConfirmDeleteActivity}
        onClose={() => setDeleteOpen(false)}
      />

      <ConfirmDeleteModal
        open={subToDelete !== null}
        title="Excluir subatividade"
        description={`Confirmar exclusão lógica da subatividade "${subToDelete?.title ?? ''}"?`}
        onConfirm={async (just) => {
          if (!subToDelete) return;
          await activityService.softDeleteSubactivity(session, subToDelete.id, just);
          showToast('Subatividade excluída logicamente.', 'success');
          setSubToDelete(null);
        }}
        onClose={() => setSubToDelete(null)}
      />
    </div>
  );
};
