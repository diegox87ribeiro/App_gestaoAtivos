import { commitChange, commitChangeBatch, type CommitChangeParams } from '../data/commitChange';
import { db, getOrCreateSettings, type IMSDatabase } from '../data/db';
import { repositories } from '../data/repositories';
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

    const links = await repositories.activityEquipment.listActiveByEquipment(id, this.database);
    const activityIds = new Set(links.map((l) => l.activityId));

    const allActivities = await repositories.activities.listActive(this.database);
    const relatedActivities = allActivities
      .filter((a) => activityIds.has(a.id))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    const workOrderIds = new Set(relatedActivities.map((a) => a.workOrderId));
    const allWorkOrders = await repositories.workOrders.listActive(this.database);
    const relatedWorkOrders = allWorkOrders
      .filter((w) => workOrderIds.has(w.id))
      .sort((a, b) => b.openedAt.localeCompare(a.openedAt));

    const auditHistory = await repositories.auditLogs.listByRecord(
      'equipment',
      id,
      this.database
    );

    return {
      equipment,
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

    const settings = await getOrCreateSettings(this.database);
    const nowIso = new Date().toISOString();

    const record: Equipment = {
      id: crypto.randomUUID(),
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

    const nowIso = new Date().toISOString();
    const statusChanged = current.status !== parsed.status;
    const updated: Equipment = {
      ...current,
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
   * Regra 7: Exclusão lógica somente Administrador, com justificativa obrigatória.
   * Remove logicamente também todos os vínculos ativos na mesma transação.
   */
  async softDelete(
    session: LocalSession,
    id: string,
    justification: string
  ): Promise<{ affectedLinksCount: number }> {
    assertPermission(session.role, 'equipment', 'delete');
    const { justification: validJustification } = justificationSchema.parse({ justification });

    const current = await repositories.equipment.getById(id, this.database);
    if (!current || current.deletedAt) {
      throw new DomainRuleError('Equipamento não encontrado ou já excluído.');
    }

    const [activeLinks, activeAttachments] = await Promise.all([
      repositories.activityEquipment.listActiveByEquipment(id, this.database),
      repositories.attachments.listByRecord('equipment', id, this.database),
    ]);

    const nowIso = new Date().toISOString();
    const batch: CommitChangeParams[] = [];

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
    return { affectedLinksCount: activeLinks.length };
  }
}

export const equipmentService = new EquipmentService();
