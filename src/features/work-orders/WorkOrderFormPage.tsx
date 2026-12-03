import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Save } from 'lucide-react';
import { ZodError } from 'zod';
import { useAuth } from '../../app/AuthContext';
import { CollapsibleSection } from '../../components/ui/CollapsibleSection';
import { LoadingState } from '../../components/ui/EmptyState';
import { useToast } from '../../components/ui/ToastProvider';
import {
  INTERVENTION_TYPES,
  PRIORITIES,
  WORK_ORDER_STATUSES,
  type InterventionType,
  type Priority,
  type WorkOrderStatus,
} from '../../domain/enums';
import { fromInputDateValue, toInputDateValue } from '../../domain/rules';
import type { Activity } from '../../domain/types';
import { useUserDirectory } from '../../services/queries';
import {
  WorkOrderCompletionBlockedError,
  workOrderService,
} from '../../services/WorkOrderService';

export const WorkOrderFormPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const isEditing = Boolean(id);
  const { session } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const users = useUserDirectory() ?? [];

  const [loading, setLoading] = useState(isEditing);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blockingActivities, setBlockingActivities] = useState<Activity[]>([]);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [interventionType, setInterventionType] = useState<InterventionType>(
    'Atualização de programação'
  );
  const [priority, setPriority] = useState<Priority>('Média');
  const [requesterId, setRequesterId] = useState(session?.userId ?? '');
  const [responsibleId, setResponsibleId] = useState(session?.userId ?? '');
  const [openedAt, setOpenedAt] = useState(() => toInputDateValue(new Date().toISOString()));
  const [plannedStart, setPlannedStart] = useState('');
  const [plannedEnd, setPlannedEnd] = useState('');
  const [actualEnd, setActualEnd] = useState('');
  const [status, setStatus] = useState<WorkOrderStatus>('Aberta');

  useEffect(() => {
    if (!isEditing || !id || !session) return;
    let cancelled = false;
    const load = async () => {
      try {
        const wo = await workOrderService.getById(session, id);
        if (!cancelled) {
          if (!wo) {
            setError('Ordem de trabalho não encontrada.');
          } else {
            setTitle(wo.title);
            setDescription(wo.description);
            setInterventionType(wo.interventionType);
            setPriority(wo.priority);
            setRequesterId(wo.requesterId);
            setResponsibleId(wo.responsibleId);
            setOpenedAt(toInputDateValue(wo.openedAt));
            setPlannedStart(toInputDateValue(wo.plannedStart));
            setPlannedEnd(toInputDateValue(wo.plannedEnd));
            setActualEnd(toInputDateValue(wo.actualEnd));
            setStatus(wo.status);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Erro ao carregar OT.');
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
  if (loading) return <LoadingState label="Carregando ordem de trabalho..." />;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBlockingActivities([]);
    setSubmitting(true);
    try {
      const payload = {
        title,
        description,
        interventionType,
        priority,
        requesterId: requesterId || session.userId,
        responsibleId: responsibleId || session.userId,
        openedAt: fromInputDateValue(openedAt) ?? new Date().toISOString(),
        plannedStart: fromInputDateValue(plannedStart),
        plannedEnd: fromInputDateValue(plannedEnd),
        actualEnd: fromInputDateValue(actualEnd),
        status,
      };
      if (isEditing && id) {
        const updated = await workOrderService.update(session, id, payload);
        showToast(`OT ${updated.provisionalNumber} atualizada localmente.`, 'success');
        navigate(`/work-orders/${updated.id}`);
      } else {
        const created = await workOrderService.create(session, payload);
        showToast(`OT ${created.provisionalNumber} criada localmente.`, 'success');
        navigate(`/work-orders/${created.id}`);
      }
    } catch (err) {
      if (err instanceof WorkOrderCompletionBlockedError) {
        setError(err.message);
        setBlockingActivities(err.pendingActivities);
      } else if (err instanceof ZodError) {
        setError(err.issues[0]?.message ?? 'Verifique os campos obrigatórios.');
      } else {
        setError(err instanceof Error ? err.message : 'Erro ao salvar OT.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-center gap-3">
        <Link
          to={isEditing && id ? `/work-orders/${id}` : '/work-orders'}
          aria-label="Voltar"
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {isEditing ? 'Editar Ordem de Trabalho' : 'Nova Ordem de Trabalho'}
          </h1>
          <p className="text-xs text-slate-500">
            Numeração provisória sequencial local atribuída automaticamente. Número oficial
            permanece nulo na Etapa 1.
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900"
        >
          <div className="flex items-start gap-2 font-medium">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
            <span>{error}</span>
          </div>
          {blockingActivities.length > 0 && (
            <ul className="list-disc space-y-1 pl-6 text-xs text-red-800">
              {blockingActivities.map((act) => (
                <li key={act.id}>
                  <Link to={`/activities/${act.id}`} className="font-semibold underline">
                    {act.title}
                  </Link>{' '}
                  — Status atual: {act.status} ({act.progress}%)
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <CollapsibleSection
          title="Dados principais"
          subtitle="Título, classificação técnica, prioridade e status"
          defaultOpen
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="wo-title" className="block text-sm font-medium text-slate-700">
                Título da OT *
              </label>
              <input
                id="wo-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: OT-TESTE-001 — Atualização de modelos industriais"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="wo-type" className="block text-sm font-medium text-slate-700">
                Tipo de intervenção *
              </label>
              <select
                id="wo-type"
                value={interventionType}
                onChange={(e) => setInterventionType(e.target.value as InterventionType)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              >
                {INTERVENTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="wo-priority"
                className="block text-sm font-medium text-slate-700"
              >
                Prioridade *
              </label>
              <select
                id="wo-priority"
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

            <div>
              <label htmlFor="wo-status" className="block text-sm font-medium text-slate-700">
                Status *
              </label>
              <select
                id="wo-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as WorkOrderStatus)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              >
                {WORK_ORDER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="wo-description"
                className="block text-sm font-medium text-slate-700"
              >
                Descrição técnica
              </label>
              <textarea
                id="wo-description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title="Responsáveis e prazos"
          subtitle="Solicitante, responsável técnico e datas planejadas/reais"
          defaultOpen
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="wo-requester"
                className="block text-sm font-medium text-slate-700"
              >
                Solicitante *
              </label>
              <select
                id="wo-requester"
                value={requesterId}
                onChange={(e) => setRequesterId(e.target.value)}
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
                htmlFor="wo-responsible"
                className="block text-sm font-medium text-slate-700"
              >
                Responsável *
              </label>
              <select
                id="wo-responsible"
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
              <label htmlFor="wo-opened" className="block text-sm font-medium text-slate-700">
                Data de abertura
              </label>
              <input
                id="wo-opened"
                type="date"
                value={openedAt}
                onChange={(e) => setOpenedAt(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="wo-actual-end"
                className="block text-sm font-medium text-slate-700"
              >
                Encerramento real
              </label>
              <input
                id="wo-actual-end"
                type="date"
                value={actualEnd}
                onChange={(e) => setActualEnd(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="wo-planned-start"
                className="block text-sm font-medium text-slate-700"
              >
                Início planejado
              </label>
              <input
                id="wo-planned-start"
                type="date"
                value={plannedStart}
                onChange={(e) => setPlannedStart(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="wo-planned-end"
                className="block text-sm font-medium text-slate-700"
              >
                Término planejado
              </label>
              <input
                id="wo-planned-end"
                type="date"
                value={plannedEnd}
                onChange={(e) => setPlannedEnd(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>
          </div>
        </CollapsibleSection>

        <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
          <Link
            to={isEditing && id ? `/work-orders/${id}` : '/work-orders'}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0E5A6D] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{submitting ? 'Salvando...' : 'Salvar OT'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
