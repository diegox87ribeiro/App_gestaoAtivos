import { commitChange, commitChangeBatch, type CommitChangeParams } from '../data/commitChange';
import { db, getOrCreateSettings, type IMSDatabase } from '../data/db';
import { repositories } from '../data/repositories';
import type { InterventionType, Priority, WorkOrderStatus } from '../domain/enums';
import { assertPermission } from '../domain/permissions';
import {
  assertDateOrder,
  checkWorkOrderCanComplete,
  computeWorkOrderProgress,
  DomainRuleError,
  formatProvisionalWorkOrderNumber,
} from '../domain/rules';
import { justificationSchema, workOrderSchema } from '../domain/schemas';
import type { Activity, AuditLog, LocalSession, WorkOrder } from '../domain/types';

export interface WorkOrderInput {
  title: string;
  description?: string;
  interventionType: InterventionType;
  priority: Priority;
  requesterId: string;
  responsibleId: string;
  openedAt?: string | null;
  plannedStart?: string | null;
  plannedEnd?: string | null;
  actualEnd?: string | null;
  status?: WorkOrderStatus;
}

export interface WorkOrderDetailData {
  workOrder: WorkOrder;
  activities: Activity[];
  computedProgress: number;
  auditHistory: AuditLog[];
}

export class WorkOrderCompletionBlockedError extends DomainRuleError {
  public readonly pendingActivities: Activity[];

  constructor(pendingActivities: Activity[]) {
    const names = pendingActivities.map((a) => `${a.title} (${a.status})`).join('; ');
    super(
      `Não é possível concluir a OT enquanto houver atividades pendentes ou em andamento: ${names}`
    );
    this.name = 'WorkOrderCompletionBlockedError';
    this.pendingActivities = pendingActivities;
  }
}

export class WorkOrderService {
  private readonly database: IMSDatabase;

  constructor(database: IMSDatabase = db) {
    this.database = database;
  }

  async listActive(session: LocalSession): Promise<WorkOrder[]> {
    assertPermission(session.role, 'workOrders', 'view');
    const items = await repositories.workOrders.listActive(this.database);
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getById(session: LocalSession, id: string): Promise<WorkOrder | undefined> {
    assertPermission(session.role, 'workOrders', 'view');
    const item = await repositories.workOrders.getById(id, this.database);
    if (!item || item.deletedAt) return undefined;
    return item;
  }

  async getDetail(session: LocalSession, id: string): Promise<WorkOrderDetailData | null> {
    assertPermission(session.role, 'workOrders', 'view');
    const workOrder = await repositories.workOrders.getById(id, this.database);
    if (!workOrder || workOrder.deletedAt) return null;

    const activities = (await repositories.activities.listByWorkOrder(id, this.database)).sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt)
    );
    const computedProgress = computeWorkOrderProgress(activities);
    const auditHistory = await repositories.auditLogs.listByRecord(
      'workOrders',
      id,
      this.database
    );

    return {
      workOrder,
      activities,
      computedProgress,
      auditHistory,
    };
  }

  /**
   * Regra 9: Numeração provisória sequencial por dispositivo gerada atomicamente
   * dentro da mesma transação de commitChange. `number` permanece null.
   */
  async create(session: LocalSession, rawInput: WorkOrderInput): Promise<WorkOrder> {
    assertPermission(session.role, 'workOrders', 'create');
    const parsed = workOrderSchema.parse(rawInput);
    const nowIso = new Date().toISOString();
    const openedAt = parsed.openedAt || nowIso;

    assertDateOrder(
      parsed.plannedStart,
      parsed.plannedEnd,
      'A data final planejada deve ser maior ou igual ao início planejado.'
    );
    assertDateOrder(
      openedAt,
      parsed.actualEnd,
      'A data de encerramento real deve ser maior ou igual à data de abertura.'
    );

    const recordId = crypto.randomUUID();

    // O objeto placeholder recebe o número provisório definitivo dentro do lock da transação
    const placeholderRecord: WorkOrder = {
      id: recordId,
      provisionalNumber: '',
      number: null,
      title: parsed.title,
      description: parsed.description,
      interventionType: parsed.interventionType,
      priority: parsed.priority,
      requesterId: parsed.requesterId,
      responsibleId: parsed.responsibleId,
      openedAt,
      plannedStart: parsed.plannedStart,
      plannedEnd: parsed.plannedEnd,
      actualEnd: parsed.status === 'Concluída' ? parsed.actualEnd || nowIso : parsed.actualEnd,
      status: parsed.status,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: session.userId,
      updatedBy: session.userId,
      version: 1,
      deletedAt: null,
      deletedBy: null,
      deviceId: '',
      syncStatus: 'pending',
      isDemo: false,
    };

    const { record: saved } = await commitChange(
      {
        entity: 'workOrders',
        operation: 'create',
        record: placeholderRecord,
        before: null,
        userId: session.userId,
      },
      this.database,
      {
        beforeWriteInTx: async (txDb) => {
          const settings = await getOrCreateSettings(txDb);
          const nextSeq = settings.workOrderCounter + 1;
          placeholderRecord.provisionalNumber = formatProvisionalWorkOrderNumber(
            settings.deviceShortCode,
            nextSeq
          );
          placeholderRecord.deviceId = settings.deviceId;
          await txDb.settings.put({
            ...settings,
            workOrderCounter: nextSeq,
          });
        },
      }
    );

    return saved;
  }

  async update(
    session: LocalSession,
    id: string,
    rawInput: WorkOrderInput
  ): Promise<WorkOrder> {
    assertPermission(session.role, 'workOrders', 'edit');
    const current = await repositories.workOrders.getById(id, this.database);
    if (!current || current.deletedAt) {
      throw new DomainRuleError('Ordem de trabalho não encontrada ou já excluída.');
    }

    const parsed = workOrderSchema.parse(rawInput);
    const openedAt = parsed.openedAt || current.openedAt;

    assertDateOrder(
      parsed.plannedStart,
      parsed.plannedEnd,
      'A data final planejada deve ser maior ou igual ao início planejado.'
    );
    assertDateOrder(
      openedAt,
      parsed.actualEnd,
      'A data de encerramento real deve ser maior ou igual à data de abertura.'
    );

    // Regra 5: Validação de conclusão da OT
    if (parsed.status === 'Concluída' && current.status !== 'Concluída') {
      const activities = await repositories.activities.listByWorkOrder(id, this.database);
      const { canComplete, pendingActivities } = checkWorkOrderCanComplete(activities);
      if (!canComplete) {
        throw new WorkOrderCompletionBlockedError(pendingActivities);
      }
    }

    const nowIso = new Date().toISOString();
    const statusChanged = current.status !== parsed.status;
    const actualEnd =
      parsed.status === 'Concluída' ? parsed.actualEnd || nowIso : parsed.actualEnd;

    const updated: WorkOrder = {
      ...current,
      number: null, // Regra 9: number permanece nulo na Etapa 1
      title: parsed.title,
      description: parsed.description,
      interventionType: parsed.interventionType,
      priority: parsed.priority,
      requesterId: parsed.requesterId,
      responsibleId: parsed.responsibleId,
      openedAt,
      plannedStart: parsed.plannedStart,
      plannedEnd: parsed.plannedEnd,
      actualEnd,
      status: parsed.status,
      updatedAt: nowIso,
      updatedBy: session.userId,
      version: current.version + 1,
    };

    const { record: saved } = await commitChange(
      {
        entity: 'workOrders',
        operation: statusChanged ? 'status_change' : 'update',
        record: updated,
        before: current,
        userId: session.userId,
      },
      this.database
    );

    return saved;
  }

  async changeStatus(
    session: LocalSession,
    id: string,
    nextStatus: WorkOrderStatus
  ): Promise<WorkOrder> {
    assertPermission(session.role, 'workOrders', 'edit');
    const current = await repositories.workOrders.getById(id, this.database);
    if (!current || current.deletedAt) {
      throw new DomainRuleError('Ordem de trabalho não encontrada.');
    }
    return this.update(session, id, {
      title: current.title,
      description: current.description,
      interventionType: current.interventionType,
      priority: current.priority,
      requesterId: current.requesterId,
      responsibleId: current.responsibleId,
      openedAt: current.openedAt,
      plannedStart: current.plannedStart,
      plannedEnd: current.plannedEnd,
      actualEnd: current.actualEnd,
      status: nextStatus,
    });
  }

  /**
   * Regra 7: Exclusão lógica de OT (somente Administrador, com justificativa).
   * Exclui logicamente a OT, suas atividades, subatividades e vínculos na MESMA transação.
   */
  async softDelete(
    session: LocalSession,
    id: string,
    justification: string
  ): Promise<{
    deletedActivities: number;
    deletedSubactivities: number;
    deletedLinks: number;
  }> {
    assertPermission(session.role, 'workOrders', 'delete');
    const { justification: validJustification } = justificationSchema.parse({ justification });

    const current = await repositories.workOrders.getById(id, this.database);
    if (!current || current.deletedAt) {
      throw new DomainRuleError('Ordem de trabalho não encontrada ou já excluída.');
    }

    const activities = await repositories.activities.listByWorkOrder(id, this.database);
    const nowIso = new Date().toISOString();
    const batch: CommitChangeParams[] = [];

    let deletedSubactivities = 0;
    let deletedLinks = 0;

    for (const act of activities) {
      const [subs, links, actAttachments] = await Promise.all([
        repositories.subactivities.listByActivity(act.id, this.database),
        repositories.activityEquipment.listActiveByActivity(act.id, this.database),
        repositories.attachments.listByRecord('activities', act.id, this.database),
      ]);

      for (const att of actAttachments) {
        batch.push({
          entity: 'attachments',
          operation: 'delete',
          before: att,
          record: {
            ...att,
            deletedAt: nowIso,
            deletedBy: session.userId,
            updatedAt: nowIso,
            updatedBy: session.userId,
            version: att.version + 1,
          },
          userId: session.userId,
          justification: `Cascata exclusão da OT ${current.provisionalNumber}: ${validJustification}`,
        });
      }

      for (const link of links) {
        deletedLinks += 1;
        batch.push({
          entity: 'activityEquipment',
          operation: 'delete',
          before: link,
          record: {
            ...link,
            deletedAt: nowIso,
            deletedBy: session.userId,
            updatedAt: nowIso,
            updatedBy: session.userId,
            version: link.version + 1,
          },
          userId: session.userId,
          justification: `Cascata exclusão da OT ${current.provisionalNumber}: ${validJustification}`,
        });
      }

      for (const sub of subs) {
        deletedSubactivities += 1;
        batch.push({
          entity: 'subactivities',
          operation: 'delete',
          before: sub,
          record: {
            ...sub,
            deletedAt: nowIso,
            deletedBy: session.userId,
            updatedAt: nowIso,
            updatedBy: session.userId,
            version: sub.version + 1,
          },
          userId: session.userId,
          justification: `Cascata exclusão da OT ${current.provisionalNumber}: ${validJustification}`,
        });
      }

      batch.push({
        entity: 'activities',
        operation: 'delete',
        before: act,
        record: {
          ...act,
          deletedAt: nowIso,
          deletedBy: session.userId,
          updatedAt: nowIso,
          updatedBy: session.userId,
          version: act.version + 1,
        },
        userId: session.userId,
        justification: `Cascata exclusão da OT ${current.provisionalNumber}: ${validJustification}`,
      });
    }

    batch.push({
      entity: 'workOrders',
      operation: 'delete',
      before: current,
      record: {
        ...current,
        deletedAt: nowIso,
        deletedBy: session.userId,
        updatedAt: nowIso,
        updatedBy: session.userId,
        version: current.version + 1,
      },
      userId: session.userId,
      justification: validJustification,
    });

    await commitChangeBatch(batch, this.database);

    return {
      deletedActivities: activities.length,
      deletedSubactivities,
      deletedLinks,
    };
  }
}

export const workOrderService = new WorkOrderService();
