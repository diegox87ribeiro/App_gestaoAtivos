import { commitChange, commitChangeBatch, type CommitChangeParams } from '../data/commitChange';
import { db, getOrCreateSettings, type IMSDatabase } from '../data/db';
import { repositories } from '../data/repositories';
import type { AttachmentCategory } from '../domain/enums';
import { assertPermission } from '../domain/permissions';
import { DomainRuleError } from '../domain/rules';
import { justificationSchema } from '../domain/schemas';
import type { AttachmentEntityType, LocalSession, MediaAttachment } from '../domain/types';

export interface CreateAttachmentInput {
  entityType: AttachmentEntityType;
  recordId: string;
  category: AttachmentCategory;
  caption?: string;
  fileName: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  dataUrl: string;
  thumbnailUrl: string;
  ocrText?: string | null;
  ocrConfidence?: number | null;
}

export class AttachmentService {
  private readonly database: IMSDatabase;

  constructor(database: IMSDatabase = db) {
    this.database = database;
  }

  async listByRecord(
    session: LocalSession,
    entityType: AttachmentEntityType,
    recordId: string
  ): Promise<MediaAttachment[]> {
    assertPermission(session.role, entityType, 'view');
    return repositories.attachments.listByRecord(entityType, recordId, this.database);
  }

  async getCountsByEntityType(
    session: LocalSession,
    entityType: AttachmentEntityType
  ): Promise<Record<string, number>> {
    assertPermission(session.role, entityType, 'view');
    const items = await repositories.attachments.listByEntityType(entityType, this.database);
    const counts: Record<string, number> = {};
    for (const item of items) {
      counts[item.recordId] = (counts[item.recordId] ?? 0) + 1;
    }
    return counts;
  }

  async create(
    session: LocalSession,
    input: CreateAttachmentInput
  ): Promise<MediaAttachment> {
    assertPermission(session.role, input.entityType, 'edit');

    if (!input.dataUrl.startsWith('data:image/')) {
      throw new DomainRuleError('Conteúdo de imagem inválido.');
    }

    // Garante que o registro pai existe e está ativo
    if (input.entityType === 'equipment') {
      const parent = await repositories.equipment.getById(input.recordId, this.database);
      if (!parent || parent.deletedAt) {
        throw new DomainRuleError('Equipamento não encontrado ou excluído.');
      }
    } else {
      const parent = await repositories.activities.getById(input.recordId, this.database);
      if (!parent || parent.deletedAt) {
        throw new DomainRuleError('Atividade não encontrada ou excluída.');
      }
    }

    const settings = await getOrCreateSettings(this.database);
    const nowIso = new Date().toISOString();

    const record: MediaAttachment = {
      id: crypto.randomUUID(),
      entityType: input.entityType,
      recordId: input.recordId,
      category: input.category,
      caption: (input.caption ?? '').trim(),
      fileName: input.fileName.trim() || `foto-${Date.now()}.jpg`,
      mimeType: input.mimeType || 'image/jpeg',
      width: Math.max(1, Math.round(input.width)),
      height: Math.max(1, Math.round(input.height)),
      sizeBytes: Math.max(1, Math.round(input.sizeBytes)),
      dataUrl: input.dataUrl,
      thumbnailUrl: input.thumbnailUrl || input.dataUrl,
      ocrText: input.ocrText?.trim() || null,
      ocrConfidence:
        typeof input.ocrConfidence === 'number' && Number.isFinite(input.ocrConfidence)
          ? Math.max(0, Math.min(100, Math.round(input.ocrConfidence)))
          : null,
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
        entity: 'attachments',
        operation: 'create',
        record,
        before: null,
        userId: session.userId,
      },
      this.database
    );
    return saved;
  }

  async createBatch(
    session: LocalSession,
    inputs: readonly CreateAttachmentInput[]
  ): Promise<MediaAttachment[]> {
    if (inputs.length === 0) return [];
    const settings = await getOrCreateSettings(this.database);
    const nowIso = new Date().toISOString();
    const batch: CommitChangeParams[] = [];

    for (const input of inputs) {
      assertPermission(session.role, input.entityType, 'edit');
      if (!input.dataUrl.startsWith('data:image/')) {
        throw new DomainRuleError('Conteúdo de imagem inválido.');
      }
      const record: MediaAttachment = {
        id: crypto.randomUUID(),
        entityType: input.entityType,
        recordId: input.recordId,
        category: input.category,
        caption: (input.caption ?? '').trim(),
        fileName: input.fileName.trim() || `foto-${Date.now()}.jpg`,
        mimeType: input.mimeType || 'image/jpeg',
        width: Math.max(1, Math.round(input.width)),
        height: Math.max(1, Math.round(input.height)),
        sizeBytes: Math.max(1, Math.round(input.sizeBytes)),
        dataUrl: input.dataUrl,
        thumbnailUrl: input.thumbnailUrl || input.dataUrl,
        ocrText: input.ocrText?.trim() || null,
        ocrConfidence:
          typeof input.ocrConfidence === 'number' && Number.isFinite(input.ocrConfidence)
            ? Math.max(0, Math.min(100, Math.round(input.ocrConfidence)))
            : null,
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
        entity: 'attachments',
        operation: 'create',
        record,
        before: null,
        userId: session.userId,
      });
    }

    const results = await commitChangeBatch(batch, this.database);
    return results.map((r) => r.record as MediaAttachment);
  }

  async updateCaption(
    session: LocalSession,
    id: string,
    caption: string
  ): Promise<MediaAttachment> {
    const current = await repositories.attachments.getById(id, this.database);
    if (!current || current.deletedAt) {
      throw new DomainRuleError('Foto não encontrada ou já excluída.');
    }
    assertPermission(session.role, current.entityType, 'edit');

    const nowIso = new Date().toISOString();
    const updated: MediaAttachment = {
      ...current,
      caption: caption.trim(),
      updatedAt: nowIso,
      updatedBy: session.userId,
      version: current.version + 1,
    };

    const { record: saved } = await commitChange(
      {
        entity: 'attachments',
        operation: 'update',
        record: updated,
        before: current,
        userId: session.userId,
      },
      this.database
    );
    return saved;
  }

  async softDelete(
    session: LocalSession,
    id: string,
    justification: string
  ): Promise<void> {
    const current = await repositories.attachments.getById(id, this.database);
    if (!current || current.deletedAt) {
      throw new DomainRuleError('Foto não encontrada ou já excluída.');
    }
    assertPermission(session.role, current.entityType, 'edit');
    const { justification: validJustification } = justificationSchema.parse({ justification });

    const nowIso = new Date().toISOString();
    await commitChange(
      {
        entity: 'attachments',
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

export const attachmentService = new AttachmentService();
