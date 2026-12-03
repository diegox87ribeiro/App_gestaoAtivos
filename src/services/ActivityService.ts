import { commitChange, commitChangeBatch, type CommitChangeParams } from '../data/commitChange';
import { db, getOrCreateSettings, type IMSDatabase } from '../data/db';
import { repositories } from '../data/repositories';
import type { ActivityStatus, Priority } from '../domain/enums';
import { assertPermission } from '../domain/permissions';
import {
  applyActivityStatusTransition,
  computeEquipmentLinkDiff,
  DomainRuleError,
} from '../domain/rules';
import {
  activitySchema,
  justificationSchema,
  subactivitySchema,
} from '../domain/schemas';
import type {
  Activity,
  ActivityEquipment,
  AuditLog,
  Equipment,
  LocalSession,
  Subactivity,
  WorkOrder,
} from '../domain/types';

export interface ActivityInput {
  workOrderId: string;
  title: string;
  description?: string;
  responsibleId: string;
  priority: Priority;
  status?: ActivityStatus;
  plannedStart?: string | null;
  plannedDeadline?: string | null;
  actualStart?: string | null;
  actualEnd?: string | null;
  progress?: number;
  equipmentIds?: string[];
  justification?: string | null;
}

export interface SubactivityInput {
  activityId: string;
  title: string;
  description?: string;
  responsibleId: string;
  status?: ActivityStatus;
  plannedDeadline?: string | null;
  progress?: number;
}

export interface ActivityDetailData {
  activity: Activity;
  workOrder: WorkOrder | null;
  linkedEquipment: Equipment[];
  linkedEquipmentIds: string[];
  subactivities: Subactivity[];
  auditHistory: AuditLog[];
}

export class ActivityService {
  private readonly database: IMSDatabase;

  constructor(database: IMSDatabase = db) {
    this.database = database;
  }

  async listActive(session: LocalSession): Promise<Activity[]> {
    assertPermission(session.role, 'activities', 'view');
    const items = await repositories.activities.listActive(this.database);
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async listActiveLinks(session: LocalSession): Promise<ActivityEquipment[]> {
    assertPermission(session.role, 'activities', 'view');
    return repositories.activityEquipment.listActive(this.database);
  }

  async getLinkedEquipmentIds(
    session: LocalSession,
    activityId: string
  ): Promise<string[]> {
    assertPermission(session.role, 'activities', 'view');
    const links = await repositories.activityEquipment.listActiveByActivity(
      activityId,
      this.database
    );
    return links.map((l) => l.equipmentId);
  }

  async getDetail(session: LocalSession, id: string): Promise<ActivityDetailData | null> {
    assertPermission(session.role, 'activities', 'view');
    const activity = await repositories.activities.getById(id, this.database);
    if (!activity || activity.deletedAt) return null;

    const [workOrder, links, allEquipment, subactivities, auditHistory] = await Promise.all([
      repositories.workOrders.getById(activity.workOrderId, this.database),
      repositories.activityEquipment.listActiveByActivity(id, this.database),
      repositories.equipment.listActive(this.database),
      repositories.subactivities.listByActivity(id, this.database),
      repositories.auditLogs.listByRecord('activities', id, this.database),
    ]);

    const eqMap = new Map(allEquipment.map((e) => [e.id, e]));
    const linkedEquipment: Equipment[] = [];
    const linkedEquipmentIds: string[] = [];

    for (const link of links) {
      const eq = eqMap.get(link.equipmentId);
      if (eq) {
        linkedEquipment.push(eq);
        linkedEquipmentIds.push(eq.id);
      }
    }

    return {
      activity,
      workOrder: workOrder && !workOrder.deletedAt ? workOrder : null,
      linkedEquipment,
      linkedEquipmentIds,
      subactivities: subactivities.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      auditHistory,
    };
  }

  async create(session: LocalSession, rawInput: ActivityInput): Promise<Activity> {
    assertPermission(session.role, 'activities', 'create');
    const parsed = activitySchema.parse({
      ...rawInput,
      progress: rawInput.progress ?? 0,
      status: rawInput.status ?? 'Pendente',
      equipmentIds: rawInput.equipmentIds ?? [],
    });

    // Regra 2: Atividade exige OT ativa
    const workOrder = await repositories.workOrders.getById(
      parsed.workOrderId,
      this.database
    );
    if (!workOrder || workOrder.deletedAt) {
      throw new DomainRuleError('A Ordem de Trabalho selecionada não existe ou foi excluída.');
    }

    const settings = await getOrCreateSettings(this.database);
    const nowIso = new Date().toISOString();

    const transition = applyActivityStatusTransition({
      current: {
        status: 'Pendente',
        progress: 0,
        actualStart: null,
        actualEnd: null,
        plannedStart: null,
        plannedDeadline: null,
      },
      nextStatus: parsed.status,
      nextProgress: parsed.progress,
      nextActualStart: parsed.actualStart,
      nextActualEnd: parsed.actualEnd,
      nextPlannedStart: parsed.plannedStart,
      nextPlannedDeadline: parsed.plannedDeadline,
      actorRole: session.role,
      nowIso,
    });

    const activity: Activity = {
      id: crypto.randomUUID(),
      workOrderId: parsed.workOrderId,
      title: parsed.title,
      description: parsed.description,
      responsibleId: parsed.responsibleId,
      priority: parsed.priority,
      status: transition.status,
      plannedStart: transition.plannedStart,
      plannedDeadline: transition.plannedDeadline,
      actualStart: transition.actualStart,
      actualEnd: transition.actualEnd,
      progress: transition.progress,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: session.userId,
      updatedBy: session.userId,
      version: 1,
      deletedAt: null,
      deletedBy: null,
      deviceId: settings.deviceId,
      syncStatus: 'pending',
      isDemo: false,
    };

    const batch: CommitChangeParams[] = [
      {
        entity: 'activities',
        operation: 'create',
        record: activity,
        before: null,
        userId: session.userId,
      },
    ];

    // Vínculos N:N iniciais
    const uniqueEqIds = Array.from(new Set(parsed.equipmentIds));
    for (const eqId of uniqueEqIds) {
      const eq = await repositories.equipment.getById(eqId, this.database);
      if (!eq || eq.deletedAt) {
        throw new DomainRuleError('Um dos equipamentos selecionados não está ativo.');
      }
      const link: ActivityEquipment = {
        id: crypto.randomUUID(),
        activityId: activity.id,
        equipmentId: eqId,
        createdAt: nowIso,
        updatedAt: nowIso,
        createdBy: session.userId,
        updatedBy: session.userId,
        version: 1,
        deletedAt: null,
        deletedBy: null,
        deviceId: settings.deviceId,
        syncStatus: 'pending',
        isDemo: false,
      };
      batch.push({
        entity: 'activityEquipment',
        operation: 'create',
        record: link,
        before: null,
        userId: session.userId,
      });
    }

    const results = await commitChangeBatch(batch, this.database);
    return results[0].record as Activity;
  }

  /**
   * Atualiza atividade aplicando Regras 3, 4 e 8 (diff mínimo nos vínculos de equipamentos).
   */
  async update(
    session: LocalSession,
    id: string,
    rawInput: ActivityInput
  ): Promise<Activity> {
    assertPermission(session.role, 'activities', 'edit');
    const current = await repositories.activities.getById(id, this.database);
    if (!current || current.deletedAt) {
      throw new DomainRuleError('Atividade não encontrada ou já excluída.');
    }

    const parsed = activitySchema.parse({
      ...rawInput,
      progress: rawInput.progress ?? current.progress,
      status: rawInput.status ?? current.status,
      equipmentIds: rawInput.equipmentIds ?? [],
    });

    const workOrder = await repositories.workOrders.getById(
      parsed.workOrderId,
      this.database
    );
    if (!workOrder || workOrder.deletedAt) {
      throw new DomainRuleError('A Ordem de Trabalho selecionada não existe ou foi excluída.');
    }

    const nowIso = new Date().toISOString();
    const transition = applyActivityStatusTransition({
      current,
      nextStatus: parsed.status,
      nextProgress: parsed.progress,
      nextActualStart: parsed.actualStart,
      nextActualEnd: parsed.actualEnd,
      nextPlannedStart: parsed.plannedStart,
      nextPlannedDeadline: parsed.plannedDeadline,
      actorRole: session.role,
      justification: parsed.justification,
      nowIso,
    });

    const statusChanged = current.status !== transition.status;
    const updated: Activity = {
      ...current,
      workOrderId: parsed.workOrderId,
      title: parsed.title,
      description: parsed.description,
      responsibleId: parsed.responsibleId,
      priority: parsed.priority,
      status: transition.status,
      plannedStart: transition.plannedStart,
      plannedDeadline: transition.plannedDeadline,
      actualStart: transition.actualStart,
      actualEnd: transition.actualEnd,
      progress: transition.progress,
      updatedAt: nowIso,
      updatedBy: session.userId,
      version: current.version + 1,
    };

    const batch: CommitChangeParams[] = [
      {
        entity: 'activities',
        operation: statusChanged ? 'status_change' : 'update',
        record: updated,
        before: current,
        userId: session.userId,
        justification: transition.isReopening ? parsed.justification : null,
      },
    ];

    // Regra 8: Somente se equipmentIds foi fornecido, calcula e grava apenas o diff!
    if (rawInput.equipmentIds !== undefined) {
      const currentLinks = await repositories.activityEquipment.listActiveByActivity(
        id,
        this.database
      );
      const { toAdd, toRemove } = computeEquipmentLinkDiff(
        currentLinks,
        parsed.equipmentIds
      );

      const settings = await getOrCreateSettings(this.database);

      for (const removedLink of toRemove) {
        batch.push({
          entity: 'activityEquipment',
          operation: 'delete',
          before: removedLink,
          record: {
            ...removedLink,
            deletedAt: nowIso,
            deletedBy: session.userId,
            updatedAt: nowIso,
            updatedBy: session.userId,
            version: removedLink.version + 1,
          },
          userId: session.userId,
          justification: 'Desvinculação de equipamento na edição da atividade',
        });
      }

      for (const addedEqId of toAdd) {
        const eq = await repositories.equipment.getById(addedEqId, this.database);
        if (!eq || eq.deletedAt) {
          throw new DomainRuleError('Um dos equipamentos selecionados não está ativo.');
        }
        const newLink: ActivityEquipment = {
          id: crypto.randomUUID(),
          activityId: id,
          equipmentId: addedEqId,
          createdAt: nowIso,
          updatedAt: nowIso,
          createdBy: session.userId,
          updatedBy: session.userId,
          version: 1,
          deletedAt: null,
          deletedBy: null,
          deviceId: settings.deviceId,
          syncStatus: 'pending',
          isDemo: false,
        };
        batch.push({
          entity: 'activityEquipment',
          operation: 'create',
          record: newLink,
          before: null,
          userId: session.userId,
        });
      }
    }

    const results = await commitChangeBatch(batch, this.database);
    return results[0].record as Activity;
  }

  /**
   * Atualização rápida de status/progresso (otimizada para celular — Seção 7.3).
   */
  async quickUpdateProgressAndStatus(
    session: LocalSession,
    id: string,
    payload: {
      status?: ActivityStatus;
      progress?: number;
      justification?: string | null;
      actualEnd?: string | null;
    }
  ): Promise<Activity> {
    assertPermission(session.role, 'activities', 'edit');
    const current = await repositories.activities.getById(id, this.database);
    if (!current || current.deletedAt) {
      throw new DomainRuleError('Atividade não encontrada.');
    }

    const nextStatus = payload.status ?? current.status;
    const nextProgress = payload.progress ?? current.progress;

    return this.update(session, id, {
      workOrderId: current.workOrderId,
      title: current.title,
      description: current.description,
      responsibleId: current.responsibleId,
      priority: current.priority,
      status: nextStatus,
      plannedStart: current.plannedStart,
      plannedDeadline: current.plannedDeadline,
      actualStart: current.actualStart,
      actualEnd: payload.actualEnd !== undefined ? payload.actualEnd : current.actualEnd,
      progress: nextProgress,
      justification: payload.justification,
    });
  }

  async softDelete(
    session: LocalSession,
    id: string,
    justification: string
  ): Promise<{ deletedSubactivities: number; deletedLinks: number }> {
    assertPermission(session.role, 'activities', 'delete');
    const { justification: validJustification } = justificationSchema.parse({ justification });

    const current = await repositories.activities.getById(id, this.database);
    if (!current || current.deletedAt) {
      throw new DomainRuleError('Atividade não encontrada ou já excluída.');
    }

    const [subs, links, attachments] = await Promise.all([
      repositories.subactivities.listByActivity(id, this.database),
      repositories.activityEquipment.listActiveByActivity(id, this.database),
      repositories.attachments.listByRecord('activities', id, this.database),
    ]);

    const nowIso = new Date().toISOString();
    const batch: CommitChangeParams[] = [];

    for (const att of attachments) {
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
        justification: `Cascata exclusão da atividade "${current.title}": ${validJustification}`,
      });
    }

    for (const link of links) {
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
        justification: `Cascata exclusão da atividade "${current.title}": ${validJustification}`,
      });
    }

    for (const sub of subs) {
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
        justification: `Cascata exclusão da atividade "${current.title}": ${validJustification}`,
      });
    }

    batch.push({
      entity: 'activities',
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
    return { deletedSubactivities: subs.length, deletedLinks: links.length };
  }

  // --- Subatividades (nível único dentro da atividade) ---

  async createSubactivity(
    session: LocalSession,
    rawInput: SubactivityInput
  ): Promise<Subactivity> {
    assertPermission(session.role, 'activities', 'create');
    const parsed = subactivitySchema.parse({
      ...rawInput,
      status: rawInput.status ?? 'Pendente',
      progress: rawInput.progress ?? 0,
    });

    // Regra 2: Subatividade exige atividade ativa
    const parent = await repositories.activities.getById(parsed.activityId, this.database);
    if (!parent || parent.deletedAt) {
      throw new DomainRuleError('Atividade principal não encontrada ou já excluída.');
    }

    const settings = await getOrCreateSettings(this.database);
    const nowIso = new Date().toISOString();
    const progress = parsed.status === 'Concluída' ? 100 : parsed.progress;

    const record: Subactivity = {
      id: crypto.randomUUID(),
      activityId: parsed.activityId,
      title: parsed.title,
      description: parsed.description,
      responsibleId: parsed.responsibleId,
      status: parsed.status,
      plannedDeadline: parsed.plannedDeadline,
      progress,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: session.userId,
      updatedBy: session.userId,
      version: 1,
      deletedAt: null,
      deletedBy: null,
      deviceId: settings.deviceId,
      syncStatus: 'pending',
      isDemo: false,
    };

    const { record: saved } = await commitChange(
      {
        entity: 'subactivities',
        operation: 'create',
        record,
        before: null,
        userId: session.userId,
      },
      this.database
    );
    return saved;
  }

  async updateSubactivity(
    session: LocalSession,
    id: string,
    rawInput: Partial<SubactivityInput>
  ): Promise<Subactivity> {
    assertPermission(session.role, 'activities', 'edit');
    const current = await repositories.subactivities.getById(id, this.database);
    if (!current || current.deletedAt) {
      throw new DomainRuleError('Subatividade não encontrada.');
    }

    const parsed = subactivitySchema.parse({
      activityId: current.activityId,
      title: rawInput.title ?? current.title,
      description: rawInput.description ?? current.description,
      responsibleId: rawInput.responsibleId ?? current.responsibleId,
      status: rawInput.status ?? current.status,
      plannedDeadline:
        rawInput.plannedDeadline !== undefined
          ? rawInput.plannedDeadline
          : current.plannedDeadline,
      progress: rawInput.progress ?? current.progress,
    });

    const nowIso = new Date().toISOString();
    const statusChanged = current.status !== parsed.status;
    const progress = parsed.status === 'Concluída' ? 100 : parsed.progress;

    const updated: Subactivity = {
      ...current,
      title: parsed.title,
      description: parsed.description,
      responsibleId: parsed.responsibleId,
      status: parsed.status,
      plannedDeadline: parsed.plannedDeadline,
      progress,
      updatedAt: nowIso,
      updatedBy: session.userId,
      version: current.version + 1,
    };

    const { record: saved } = await commitChange(
      {
        entity: 'subactivities',
        operation: statusChanged ? 'status_change' : 'update',
        record: updated,
        before: current,
        userId: session.userId,
      },
      this.database
    );
    return saved;
  }

  async softDeleteSubactivity(
    session: LocalSession,
    id: string,
    justification: string
  ): Promise<void> {
    assertPermission(session.role, 'activities', 'delete');
    const { justification: validJustification } = justificationSchema.parse({ justification });

    const current = await repositories.subactivities.getById(id, this.database);
    if (!current || current.deletedAt) {
      throw new DomainRuleError('Subatividade não encontrada.');
    }

    const nowIso = new Date().toISOString();
    await commitChange(
      {
        entity: 'subactivities',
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
      },
      this.database
    );
  }
}

export const activityService = new ActivityService();
