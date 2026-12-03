import {
  UPCOMING_DEADLINE_DAYS,
  type ActivityStatus,
  type UserRole,
} from './enums';
import { canReopenCompletedActivity } from './permissions';
import type { Activity, ActivityEquipment, User } from './types';

export class DomainRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DomainRuleError';
  }
}

/**
 * Normaliza uma data ISO ou YYYY-MM-DD para string YYYY-MM-DD (UTC ou local estável).
 */
export function toDateOnlyString(isoOrDate: string | Date | null | undefined): string | null {
  if (!isoOrDate) return null;
  if (isoOrDate instanceof Date) {
    if (Number.isNaN(isoOrDate.getTime())) return null;
    const y = isoOrDate.getFullYear();
    const m = String(isoOrDate.getMonth() + 1).padStart(2, '0');
    const d = String(isoOrDate.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const trimmed = isoOrDate.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const y = parsed.getUTCFullYear();
  const m = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  const d = String(parsed.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Regra 3: Data final maior ou igual à inicial (planejada e real).
 */
export function isValidDateOrder(
  start: string | null | undefined,
  end: string | null | undefined
): boolean {
  if (!start || !end) return true;
  const startDay = toDateOnlyString(start);
  const endDay = toDateOnlyString(end);
  if (!startDay || !endDay) return true;
  return endDay >= startDay;
}

export function assertDateOrder(
  start: string | null | undefined,
  end: string | null | undefined,
  label = 'A data final deve ser maior ou igual à data inicial.'
): void {
  if (!isValidDateOrder(start, end)) {
    throw new DomainRuleError(label);
  }
}

/**
 * Regra 6: Atrasada (calculado, não gravado):
 * prazo anterior a hoje e status diferente de Concluída e Cancelada.
 */
export function isActivityOverdue(
  activity: Pick<Activity, 'plannedDeadline' | 'status' | 'deletedAt'>,
  referenceDate: Date = new Date()
): boolean {
  if (activity.deletedAt) return false;
  if (activity.status === 'Concluída' || activity.status === 'Cancelada') return false;
  const deadline = toDateOnlyString(activity.plannedDeadline);
  if (!deadline) return false;
  const today = toDateOnlyString(referenceDate);
  if (!today) return false;
  return deadline < today;
}

/**
 * Regra 6: Próxima do vencimento (calculado, não gravado):
 * prazo nos próximos N dias (hoje <= prazo <= hoje + N dias) e status diferente de Concluída e Cancelada.
 */
export function isActivityDueSoon(
  activity: Pick<Activity, 'plannedDeadline' | 'status' | 'deletedAt'>,
  referenceDate: Date = new Date(),
  daysWindow: number = UPCOMING_DEADLINE_DAYS
): boolean {
  if (activity.deletedAt) return false;
  if (activity.status === 'Concluída' || activity.status === 'Cancelada') return false;
  const deadline = toDateOnlyString(activity.plannedDeadline);
  if (!deadline) return false;
  const today = toDateOnlyString(referenceDate);
  if (!today) return false;
  if (deadline < today) return false;

  const limitDate = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() + daysWindow
  );
  const limitStr = toDateOnlyString(limitDate);
  if (!limitStr) return false;
  return deadline <= limitStr;
}

/**
 * Progresso da OT (calculado, não gravado): média do progresso das atividades ativas.
 */
export function computeWorkOrderProgress(
  activities: ReadonlyArray<Pick<Activity, 'progress' | 'deletedAt'>>
): number {
  const active = activities.filter((a) => !a.deletedAt);
  if (active.length === 0) return 0;
  const sum = active.reduce((acc, item) => acc + Math.max(0, Math.min(100, item.progress)), 0);
  return Math.round(sum / active.length);
}

/**
 * Regra 5: Uma OT só pode ir para Concluída se todas as suas atividades ativas
 * estiverem Concluídas ou Canceladas. Caso contrário, bloquear e listar as pendentes.
 */
export function checkWorkOrderCanComplete(
  activities: ReadonlyArray<Activity>
): { canComplete: boolean; pendingActivities: Activity[] } {
  const active = activities.filter((a) => !a.deletedAt);
  const pendingActivities = active.filter(
    (a) => a.status !== 'Concluída' && a.status !== 'Cancelada'
  );
  return {
    canComplete: pendingActivities.length === 0,
    pendingActivities,
  };
}

export interface ActivityTransitionInput {
  current: Pick<Activity, 'status' | 'progress' | 'actualStart' | 'actualEnd' | 'plannedStart' | 'plannedDeadline'>;
  nextStatus: ActivityStatus;
  nextProgress?: number;
  nextActualStart?: string | null;
  nextActualEnd?: string | null;
  nextPlannedStart?: string | null;
  nextPlannedDeadline?: string | null;
  actorRole: UserRole;
  justification?: string | null;
  nowIso?: string;
}

export interface ActivityTransitionResult {
  status: ActivityStatus;
  progress: number;
  actualStart: string | null;
  actualEnd: string | null;
  plannedStart: string | null;
  plannedDeadline: string | null;
  isReopening: boolean;
}

/**
 * Regra 3 e Regra 4:
 * - Iniciar atividade preenche actualStart se vazio.
 * - Concluir define progresso 100 e preenche actualEnd (editável).
 * - Reabrir atividade concluída exige Gestor ou Administrador e justificativa.
 * - Valida ordem de datas planejadas e reais.
 */
export function applyActivityStatusTransition(
  input: ActivityTransitionInput
): ActivityTransitionResult {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const isReopening =
    input.current.status === 'Concluída' && input.nextStatus !== 'Concluída';

  if (isReopening) {
    if (!canReopenCompletedActivity(input.actorRole)) {
      throw new DomainRuleError(
        'Apenas Gestor ou Administrador pode reabrir uma atividade concluída.'
      );
    }
    if (!input.justification || input.justification.trim().length < 5) {
      throw new DomainRuleError(
        'É obrigatório informar uma justificativa (mínimo 5 caracteres) para reabrir uma atividade concluída.'
      );
    }
  }

  let actualStart =
    input.nextActualStart !== undefined ? input.nextActualStart : input.current.actualStart;
  let actualEnd =
    input.nextActualEnd !== undefined ? input.nextActualEnd : input.current.actualEnd;
  let progress =
    input.nextProgress !== undefined ? input.nextProgress : input.current.progress;
  const plannedStart =
    input.nextPlannedStart !== undefined ? input.nextPlannedStart : input.current.plannedStart;
  const plannedDeadline =
    input.nextPlannedDeadline !== undefined
      ? input.nextPlannedDeadline
      : input.current.plannedDeadline;

  if (input.nextStatus === 'Em andamento' && !actualStart) {
    actualStart = nowIso;
  }

  if (input.nextStatus === 'Concluída') {
    progress = 100;
    if (!actualEnd) {
      actualEnd = nowIso;
    }
    if (!actualStart) {
      actualStart = actualEnd;
    }
  }

  if (isReopening && progress === 100) {
    progress = input.nextProgress !== undefined && input.nextProgress < 100 ? input.nextProgress : 50;
  }

  if (progress < 0 || progress > 100 || !Number.isFinite(progress)) {
    throw new DomainRuleError('O progresso deve estar entre 0 e 100.');
  }

  assertDateOrder(
    plannedStart,
    plannedDeadline,
    'O prazo planejado deve ser maior ou igual ao início planejado.'
  );
  assertDateOrder(
    actualStart,
    actualEnd,
    'A data de conclusão real deve ser maior ou igual ao início real.'
  );

  return {
    status: input.nextStatus,
    progress: Math.round(progress),
    actualStart,
    actualEnd,
    plannedStart,
    plannedDeadline,
    isReopening,
  };
}

/**
 * Regra 8: Ao editar a seleção de equipamentos, gravar só as diferenças
 * (vínculos adicionados e removidos). Nunca recriar os inalterados.
 */
export function computeEquipmentLinkDiff(
  currentActiveLinks: ReadonlyArray<ActivityEquipment>,
  targetEquipmentIds: ReadonlyArray<string>
): { toAdd: string[]; toRemove: ActivityEquipment[] } {
  const uniqueTarget = Array.from(new Set(targetEquipmentIds));
  const activeByEquipment = new Map<string, ActivityEquipment>();
  for (const link of currentActiveLinks) {
    if (!link.deletedAt) {
      activeByEquipment.set(link.equipmentId, link);
    }
  }

  const targetSet = new Set(uniqueTarget);
  const toAdd = uniqueTarget.filter((eqId) => !activeByEquipment.has(eqId));
  const toRemove = Array.from(activeByEquipment.values()).filter(
    (link) => !targetSet.has(link.equipmentId)
  );

  return { toAdd, toRemove };
}

/**
 * Regra 9: Numeração provisória sequencial por dispositivo.
 */
export function formatProvisionalWorkOrderNumber(
  deviceShortCode: string,
  sequenceNumber: number
): string {
  const sanitizedCode = deviceShortCode.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6) || 'DEV';
  const paddedSeq = String(sequenceNumber).padStart(4, '0');
  return `OT-L-${sanitizedCode}-${paddedSeq}`;
}

export function deriveDeviceShortCode(deviceId: string): string {
  return deviceId.replace(/-/g, '').slice(0, 4).toUpperCase();
}

/**
 * Atraso crescente após 5 falhas seguidas de login (Seção 6.1).
 */
export function computeLoginBackoffMs(consecutiveFailures: number): number {
  if (consecutiveFailures < 5) return 0;
  const exponent = Math.min(consecutiveFailures - 5, 7);
  return Math.min(2000 * Math.pow(2, exponent), 5 * 60 * 1000);
}

/**
 * Formatação de datas pt-BR (dd/mm/aaaa), preservando ISO 8601 no armazenamento.
 */
export function formatDateBR(iso: string | null | undefined): string {
  if (!iso) return '—';
  const day = toDateOnlyString(iso);
  if (!day) return '—';
  const [y, m, d] = day.split('-');
  return `${d}/${m}/${y}`;
}

export function formatDateTimeBR(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${d}/${m}/${y} ${hh}:${mm}`;
}

export function toInputDateValue(iso: string | null | undefined): string {
  return toDateOnlyString(iso) ?? '';
}

export function fromInputDateValue(dateInput: string | null | undefined): string | null {
  if (!dateInput || !dateInput.trim()) return null;
  const trimmed = dateInput.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T00:00:00.000Z`;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function sanitizeUserForAudit(
  user: Partial<User> | null
): Record<string, unknown> | null {
  if (!user) return null;
  const clone: Record<string, unknown> = { ...user };
  if ('passwordHash' in clone) clone.passwordHash = '[PROTEGIDO]';
  if ('passwordSalt' in clone) clone.passwordSalt = '[PROTEGIDO]';
  return clone;
}
