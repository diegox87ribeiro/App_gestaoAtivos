import { commitChange, commitChangeBatch, type CommitChangeParams } from '../data/commitChange';
import { db, getOrCreateSettings, type IMSDatabase } from '../data/db';
import { repositories } from '../data/repositories';
import {
  getEquipmentAncestors,
  wouldCreateEquipmentCycle,
} from '../domain/equipmentHierarchy';
import { assertPermission } from '../domain/permissions';
import { DomainRuleError } from '../domain/rules';
import { equipmentSchema, justificationSchema } from '../domain/schemas';
import type {
  Activity,
  AuditLog,
  Equipment,
  LocalSession,
  WorkOrder,
} from '../domain/types';

export type EquipmentInput = {
  parentEquipmentId?: string | null;
  code: string;
  tag?: string;
  name: string;
  description?: string;
  manufacturer?: string;
  model?: string;
  serialNumber?: string;
  productionLine?: string;
  sector?: string;
  location?: string;
  ipAddress?: string;
  operatingSystem?: string;
  status?: Equipment['status'];
};

export interface EquipmentDetailData {
  equipment: Equipment;
  parentEquipment: Equipment | null;
  ancestors: Equipment[];
  subAssets: Equipment[];
  relatedActivities: Activity[];
  relatedWorkOrders: WorkOrder[];
  auditHistory: AuditLog[];
}

export class EquipmentService {
  private readonly database: IMSDatabase;

  constructor(database: IMSDatabase = db) {
    this.database = database;
  }

  async listActive(session: LocalSession): Promise<Equipment[]> {
    assertPermission(session.role, 'equipment', 'view');
    const items = await repositories.equipment.listActive(this.database);
    return items.sort((a, b) => a.code.localeCompare(b.code, 'pt-BR'));
  }

  async getById(session: LocalSession, id: string): Promise<Equipment | undefined> {
    assertPermission(session.role, 'equipment', 'view');
    const item = await repositories.equipment.getById(id, this.database);
    if (!item || item.deletedAt) return undefined;
    return item;
  }

  async getDetail(session: LocalSession, id: string): Promise<EquipmentDetailData | null> {
    assertPermission(session.role, 'equipment', 'view');
    const equipment = await repositories.equipment.getById(id, this.database);
    if (!equipment || equipment.deletedAt) return null;

    const [allActiveEquipment, links, allActivities, allWorkOrders, auditHistory] =
      await Promise.all([
        repositories.equipment.listActive(this.database),
        repositories.activityEquipment.listActiveByEquipment(id, this.database),
        repositories.activities.listActive(this.database),
        repositories.workOrders.listActive(this.database),
        repositories.auditLogs.listByRecord('equipment', id, this.database),
      ]);

    const ancestors = getEquipmentAncestors(id, allActiveEquipment);
    const parentEquipment =
      equipment.parentEquipmentId
        ? allActiveEquipment.find((e) => e.id === equipment.parentEquipmentId) ?? null
        : null;
    const subAssets = allActiveEquipment
      .filter((e) => e.parentEquipmentId === id)
      .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR'));

    const activityIds = new Set(links.map((l) => l.activityId));
    const relatedActivities = allActivities
      .filter((a) => activityIds.has(a.id))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    const workOrderIds = new Set(relatedActivities.map((a) => a.workOrderId));
    const relatedWorkOrders = allWorkOrders
      .filter((w) => workOrderIds.has(w.id))
      .sort((a, b) => b.openedAt.localeCompare(a.openedAt));

    return {
      equipment,
      parentEquipment,
      ancestors,
      subAssets,
      relatedActivities,
      relatedWorkOrders,
      auditHistory,
    };
  }

  async getAffectedActivities(session: LocalSession, equipmentId: string): Promise<Activity[]> {
    assertPermission(session.role, 'equipment', 'view');
    const links = await repositories.activityEquipment.listActiveByEquipment(
      equipmentId,
      this.database
    );
    const actIds = new Set(links.map((l) => l.activityId));
    const activeActivities = await repositories.activities.listActive(this.database);
    return activeActivities.filter((a) => actIds.has(a.id));
  }

  async create(session: LocalSession, rawInput: EquipmentInput): Promise<Equipment> {
    assertPermission(session.role, 'equipment', 'create');
    const parsed = equipmentSchema.parse(rawInput);

    // Regra 1: código único entre ativos
    const duplicate = await repositories.equipment.findActiveByCode(
      parsed.code,
      undefined,
      this.database
    );
    if (duplicate) {
      throw new DomainRuleError(
        `Já existe um equipamento ativo com o código "${parsed.code}".`
      );
    }

    const parentEquipmentId = parsed.parentEquipmentId ?? null;
    if (parentEquipmentId) {
      const parent = await repositories.equipment.getById(parentEquipmentId, this.database);
      if (!parent || parent.deletedAt) {
        throw new DomainRuleError('Equipamento pai selecionado não encontrado ou inativo.');
      }
    }

    const settings = await getOrCreateSettings(this.database);
    const nowIso = new Date().toISOString();

    const record: Equipment = {
      id: crypto.randomUUID(),
      parentEquipmentId,
      code: parsed.code,
      tag: parsed.tag,
      name: parsed.name,
      description: parsed.description,
      manufacturer: parsed.manufacturer,
      model: parsed.model,
      serialNumber: parsed.serialNumber,
      productionLine: parsed.productionLine,
      sector: parsed.sector,
      location: parsed.location,
      ipAddress: parsed.ipAddress,
      operatingSystem: parsed.operatingSystem,
      status: parsed.status,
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
        entity: 'equipment',
        operation: 'create',
        record,
        before: null,
        userId: session.userId,
      },
      this.database
    );
    return saved;
  }

  async update(
    session: LocalSession,
    id: string,
    rawInput: EquipmentInput
  ): Promise<Equipment> {
    assertPermission(session.role, 'equipment', 'edit');
    const current = await repositories.equipment.getById(id, this.database);
    if (!current || current.deletedAt) {
      throw new DomainRuleError('Equipamento não encontrado ou já excluído.');
    }

    const parsed = equipmentSchema.parse(rawInput);

    const duplicate = await repositories.equipment.findActiveByCode(
      parsed.code,
      id,
      this.database
    );
    if (duplicate) {
      throw new DomainRuleError(
        `Já existe outro equipamento ativo com o código "${parsed.code}".`
      );
    }

    const parentEquipmentId =
      rawInput.parentEquipmentId !== undefined
        ? (parsed.parentEquipmentId ?? null)
        : (current.parentEquipmentId ?? null);

    if (parentEquipmentId) {
      const allActive = await repositories.equipment.listActive(this.database);
      const parent = allActive.find((e) => e.id === parentEquipmentId);
      if (!parent) {
        throw new DomainRuleError('Equipamento pai selecionado não encontrado.');
      }
      if (wouldCreateEquipmentCycle(id, parentEquipmentId, allActive)) {
        throw new DomainRuleError(
          'Hierarquia inválida: um equipamento não pode ser sub-ativo de si mesmo ou de um de seus próprios sub-ativos.'
        );
      }
    }

    const nowIso = new Date().toISOString();
    const statusChanged = current.status !== parsed.status;
    const updated: Equipment = {
      ...current,
      parentEquipmentId,
      code: parsed.code,
      tag: parsed.tag,
      name: parsed.name,
      description: parsed.description,
      manufacturer: parsed.manufacturer,
      model: parsed.model,
      serialNumber: parsed.serialNumber,
      productionLine: parsed.productionLine,
      sector: parsed.sector,
      location: parsed.location,
      ipAddress: parsed.ipAddress,
      operatingSystem: parsed.operatingSystem,
      status: parsed.status,
      updatedAt: nowIso,
      updatedBy: session.userId,
      version: current.version + 1,
    };

    const { record: saved } = await commitChange(
      {
        entity: 'equipment',
        operation: statusChanged ? 'status_change' : 'update',
        record: updated,
        before: current,
        userId: session.userId,
      },
      this.database
    );
    return saved;
  }

  /**
   * Vincula um equipamento já existente como sub-ativo de um equipamento pai,
   * bloqueando ciclos na hierarquia e registrando auditoria.
   */
  async linkSubAsset(
    session: LocalSession,
    parentId: string,
    childId: string
  ): Promise<Equipment> {
    assertPermission(session.role, 'equipment', 'edit');
    const allActive = await repositories.equipment.listActive(this.database);
    const parent = allActive.find((e) => e.id === parentId);
    const child = allActive.find((e) => e.id === childId);

    if (!parent) {
      throw new DomainRuleError('Equipamento pai não encontrado.');
    }
    if (!child) {
      throw new DomainRuleError('Sub-ativo selecionado não encontrado.');
    }
    if (wouldCreateEquipmentCycle(childId, parentId, allActive)) {
      throw new DomainRuleError(
        'Hierarquia inválida: este vínculo criaria uma referência circular entre equipamentos.'
      );
    }
    if (child.parentEquipmentId === parentId) {
      return child;
    }

    const nowIso = new Date().toISOString();
    const updated: Equipment = {
      ...child,
      parentEquipmentId: parentId,
      updatedAt: nowIso,
      updatedBy: session.userId,
      version: child.version + 1,
    };

    const { record: saved } = await commitChange(
      {
        entity: 'equipment',
        operation: 'update',
        record: updated,
        before: child,
        userId: session.userId,
        justification: `Vinculado como sub-ativo do equipamento ${parent.code}`,
      },
      this.database
    );
    return saved;
  }

  /**
   * Remove o vínculo hierárquico de um sub-ativo, promovendo-o a equipamento principal
   * sem excluir o registro nem seu histórico.
   */
  async unlinkSubAsset(session: LocalSession, childId: string): Promise<Equipment> {
    assertPermission(session.role, 'equipment', 'edit');
    const child = await repositories.equipment.getById(childId, this.database);
    if (!child || child.deletedAt) {
      throw new DomainRuleError('Sub-ativo não encontrado ou já excluído.');
    }
    if (!child.parentEquipmentId) {
      return child;
    }

    const parent = await repositories.equipment.getById(
      child.parentEquipmentId,
      this.database
    );
    const nowIso = new Date().toISOString();
    const updated: Equipment = {
      ...child,
      parentEquipmentId: null,
      updatedAt: nowIso,
      updatedBy: session.userId,
      version: child.version + 1,
    };

    const { record: saved } = await commitChange(
      {
        entity: 'equipment',
        operation: 'update',
        record: updated,
        before: child,
        userId: session.userId,
        justification: parent
          ? `Desvinculado como sub-ativo do equipamento ${parent.code}`
          : 'Desvinculado da hierarquia de sub-ativos',
      },
      this.database
    );
    return saved;
  }

  /**
   * Regra 7: Exclusão lógica somente Administrador, com justificativa obrigatória.
   * Remove logicamente vínculos e anexos, e desvincula sub-ativos diretos (promovendo-os a principais)
   * na mesma transação atômica.
   */
  async softDelete(
    session: LocalSession,
    id: string,
    justification: string
  ): Promise<{ affectedLinksCount: number; unlinkedSubAssetsCount: number }> {
    assertPermission(session.role, 'equipment', 'delete');
    const { justification: validJustification } = justificationSchema.parse({ justification });

    const current = await repositories.equipment.getById(id, this.database);
    if (!current || current.deletedAt) {
      throw new DomainRuleError('Equipamento não encontrado ou já excluído.');
    }

    const [activeLinks, activeAttachments, directSubAssets] = await Promise.all([
      repositories.activityEquipment.listActiveByEquipment(id, this.database),
      repositories.attachments.listByRecord('equipment', id, this.database),
      repositories.equipment.listActiveByParent(id, this.database),
    ]);

    const nowIso = new Date().toISOString();
    const batch: CommitChangeParams[] = [];

    for (const sub of directSubAssets) {
      batch.push({
        entity: 'equipment',
        operation: 'update',
        before: sub,
        record: {
          ...sub,
          parentEquipmentId: null,
          updatedAt: nowIso,
          updatedBy: session.userId,
          version: sub.version + 1,
        },
        userId: session.userId,
        justification: `Desvinculado automaticamente pela exclusão do equipamento pai ${current.code}: ${validJustification}`,
      });
    }

    for (const att of activeAttachments) {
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
        justification: `Remoção em cascata pela exclusão do equipamento ${current.code}: ${validJustification}`,
      });
    }

    for (const link of activeLinks) {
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
        justification: `Remoção em cascata pela exclusão do equipamento ${current.code}: ${validJustification}`,
      });
    }

    batch.push({
      entity: 'equipment',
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
      affectedLinksCount: activeLinks.length,
      unlinkedSubAssetsCount: directSubAssets.length,
    };
  }
}

export const equipmentService = new EquipmentService();
