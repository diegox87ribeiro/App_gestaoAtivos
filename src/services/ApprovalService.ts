import { commitChange } from '../data/commitChange';
import { db, getOrCreateSettings, type IMSDatabase } from '../data/db';
import { repositories } from '../data/repositories';
import type {
  ApprovalDecisionType,
  ApprovalEntityType,
  AuditOperation,
  UserRole,
} from '../domain/enums';
import { assertPermission, PermissionError } from '../domain/permissions';
import type {
  ApprovalDecision,
  ApprovalInstance,
  ApprovalWorkflow,
  LocalSession,
} from '../domain/types';
import { notificationService } from './NotificationService';

export interface CreateApprovalWorkflowInput {
  name: string;
  entityType: ApprovalEntityType;
  operation: AuditOperation;
  approverRole: UserRole;
  approverUserId?: string | null;
  stepOrder?: number;
  minValueLimit?: number | null;
  conditionDescription: string;
  requireJustification: boolean;
  active?: boolean;
}

export interface RequestApprovalInput {
  workflowId: string;
  recordId: string;
  recordTitle: string;
  requestNotes: string;
}

export interface DecideApprovalInput {
  instanceId: string;
  decision: ApprovalDecisionType;
  justification: string;
}

export const approvalService = {
  async listWorkflows(
    session: LocalSession,
    database: IMSDatabase = db
  ): Promise<ApprovalWorkflow[]> {
    assertPermission(session.role, 'approvals', 'view');
    const items = await repositories.approvals.listWorkflowsActive(database);
    return items.sort((a, b) => a.stepOrder - b.stepOrder || a.name.localeCompare(b.name));
  },

  async listInstances(
    session: LocalSession,
    database: IMSDatabase = db
  ): Promise<ApprovalInstance[]> {
    assertPermission(session.role, 'approvals', 'view');
    const items = await repositories.approvals.listInstancesActive(database);
    return items.sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  },

  async listDecisions(
    session: LocalSession,
    database: IMSDatabase = db
  ): Promise<ApprovalDecision[]> {
    assertPermission(session.role, 'approvals', 'view');
    return repositories.approvals.listDecisions(database);
  },

  async createWorkflow(
    session: LocalSession,
    input: CreateApprovalWorkflowInput,
    database: IMSDatabase = db
  ): Promise<ApprovalWorkflow> {
    assertPermission(session.role, 'approvals', 'edit');

    const name = input.name.trim();
    if (!name) throw new Error('Informe o nome do fluxo de aprovação.');

    const settings = await getOrCreateSettings(database);
    const now = new Date().toISOString();
    const record: ApprovalWorkflow = {
      id: crypto.randomUUID(),
      name,
      entityType: input.entityType,
      operation: input.operation,
      approverRole: input.approverRole,
      approverUserId: input.approverUserId || null,
      stepOrder: Math.max(1, Math.round(input.stepOrder ?? 1)),
      minValueLimit:
        typeof input.minValueLimit === 'number' && Number.isFinite(input.minValueLimit)
          ? input.minValueLimit
          : null,
      conditionDescription: input.conditionDescription.trim(),
      requireJustification: input.requireJustification,
      active: input.active ?? true,
      createdAt: now,
      updatedAt: now,
      createdBy: session.userId,
      updatedBy: session.userId,
      version: 1,
      deletedAt: null,
      deletedBy: null,
      deviceId: settings.deviceId,
      syncStatus: 'pending',
      isDemo: false,
    };

    const result = await commitChange(
      {
        entity: 'approvalWorkflows',
        operation: 'create',
        record,
        before: null,
        userId: session.userId,
      },
      database
    );
    return result.record;
  },

  async toggleWorkflowActive(
    session: LocalSession,
    workflowId: string,
    active: boolean,
    database: IMSDatabase = db
  ): Promise<ApprovalWorkflow> {
    assertPermission(session.role, 'approvals', 'edit');

    const current = await database.approvalWorkflows.get(workflowId);
    if (!current || current.deletedAt) {
      throw new Error('Fluxo de aprovação não encontrado.');
    }

    const settings = await getOrCreateSettings(database);
    const now = new Date().toISOString();
    const updated: ApprovalWorkflow = {
      ...current,
      active,
      updatedAt: now,
      updatedBy: session.userId,
      version: current.version + 1,
      deviceId: settings.deviceId,
      syncStatus: 'pending',
    };

    const result = await commitChange(
      {
        entity: 'approvalWorkflows',
        operation: 'status_change',
        record: updated,
        before: current,
        userId: session.userId,
      },
      database
    );
    return result.record;
  },

  async deleteWorkflow(
    session: LocalSession,
    workflowId: string,
    justification: string,
    database: IMSDatabase = db
  ): Promise<void> {
    assertPermission(session.role, 'approvals', 'delete');
    const cleanJustification = justification.trim();
    if (cleanJustification.length < 3) {
      throw new Error('Informe uma justificativa para excluir o fluxo de aprovação.');
    }

    const current = await database.approvalWorkflows.get(workflowId);
    if (!current || current.deletedAt) {
      throw new Error('Fluxo de aprovação não encontrado.');
    }

    const settings = await getOrCreateSettings(database);
    const now = new Date().toISOString();
    await commitChange(
      {
        entity: 'approvalWorkflows',
        operation: 'delete',
        record: {
          ...current,
          deletedAt: now,
          deletedBy: session.userId,
          updatedAt: now,
          updatedBy: session.userId,
          version: current.version + 1,
          deviceId: settings.deviceId,
          syncStatus: 'pending',
        },
        before: current,
        userId: session.userId,
        justification: cleanJustification,
      },
      database
    );
  },

  async requestApproval(
    session: LocalSession,
    input: RequestApprovalInput,
    database: IMSDatabase = db
  ): Promise<ApprovalInstance> {
    assertPermission(session.role, 'approvals', 'create');

    const workflow = await database.approvalWorkflows.get(input.workflowId);
    if (!workflow || workflow.deletedAt || !workflow.active) {
      throw new Error('Selecione um fluxo de aprovação ativo.');
    }

    const recordTitle = input.recordTitle.trim();
    const recordId = input.recordId.trim();
    if (!recordId || !recordTitle) {
      throw new Error('Informe o registro de referência para a solicitação.');
    }

    const settings = await getOrCreateSettings(database);
    const now = new Date().toISOString();
    const record: ApprovalInstance = {
      id: crypto.randomUUID(),
      workflowId: workflow.id,
      entityType: workflow.entityType,
      recordId,
      recordTitle,
      operation: workflow.operation,
      requestedBy: session.userId,
      requestedAt: now,
      approverRole: workflow.approverRole,
      approverUserId: workflow.approverUserId,
      status: 'Pendente',
      requestNotes: input.requestNotes.trim(),
      decidedAt: null,
      decidedBy: null,
      createdAt: now,
      updatedAt: now,
      createdBy: session.userId,
      updatedBy: session.userId,
      version: 1,
      deletedAt: null,
      deletedBy: null,
      deviceId: settings.deviceId,
      syncStatus: 'pending',
      isDemo: false,
    };

    const result = await commitChange(
      {
        entity: 'approvalInstances',
        operation: 'create',
        record,
        before: null,
        userId: session.userId,
      },
      database
    );

    // Notifica aprovadores elegíveis
    const allUsers = await repositories.users.listAll(database);
    const recipients = workflow.approverUserId
      ? allUsers.filter((u) => u.id === workflow.approverUserId && u.status === 'Ativo')
      : allUsers.filter(
          (u) =>
            u.status === 'Ativo' &&
            (u.role === workflow.approverRole || u.role === 'Administrador')
        );

    const recipientIds =
      recipients.length > 0 ? Array.from(new Set(recipients.map((u) => u.id))) : ['*'];

    for (const userId of recipientIds) {
      await notificationService.createNotification(
        {
          userId,
          title: `Nova aprovação pendente: ${workflow.name}`,
          message: `${session.fullName} solicitou aprovação para "${recordTitle}".`,
          category: 'approval',
          severity: 'warning',
          entityType: 'approvalInstances',
          recordId: record.id,
          actionPath: '/approvals',
        },
        database
      );
    }

    return result.record;
  },

  async decideApproval(
    session: LocalSession,
    input: DecideApprovalInput,
    database: IMSDatabase = db
  ): Promise<{ instance: ApprovalInstance; decision: ApprovalDecision }> {
    const action = input.decision === 'Aprovada' ? 'approve' : 'reject';
    assertPermission(session.role, 'approvals', action);

    const current = await database.approvalInstances.get(input.instanceId);
    if (!current || current.deletedAt) {
      throw new Error('Solicitação de aprovação não encontrada.');
    }
    if (current.status !== 'Pendente') {
      throw new Error(`Esta solicitação já foi decidida (${current.status}).`);
    }

    const canDecide =
      session.role === 'Administrador' ||
      session.role === current.approverRole ||
      (current.approverUserId !== null && current.approverUserId === session.userId);

    if (!canDecide) {
      throw new PermissionError(session.role, 'approvals', action);
    }

    const workflow = await database.approvalWorkflows.get(current.workflowId);
    const cleanJustification = input.justification.trim();
    const needsJustification =
      input.decision === 'Reprovada' || Boolean(workflow?.requireJustification);

    if (needsJustification && cleanJustification.length < 5) {
      throw new Error('Informe uma justificativa com pelo menos 5 caracteres para registrar a decisão.');
    }

    const settings = await getOrCreateSettings(database);
    const now = new Date().toISOString();

    const updatedInstance: ApprovalInstance = {
      ...current,
      status: input.decision,
      decidedAt: now,
      decidedBy: session.userId,
      updatedAt: now,
      updatedBy: session.userId,
      version: current.version + 1,
      deviceId: settings.deviceId,
      syncStatus: 'pending',
    };

    const decisionRecord: ApprovalDecision = {
      id: crypto.randomUUID(),
      instanceId: current.id,
      workflowId: current.workflowId,
      decision: input.decision,
      decidedBy: session.userId,
      decidedAt: now,
      justification: cleanJustification || 'Decisão registrada sem observação adicional.',
      deviceId: settings.deviceId,
    };

    const result = await commitChange(
      {
        entity: 'approvalInstances',
        operation: 'status_change',
        record: updatedInstance,
        before: current,
        userId: session.userId,
        justification: `Decisão de aprovação (${input.decision}): ${decisionRecord.justification}`,
      },
      database
    );

    await database.approvalDecisions.add(decisionRecord);

    await notificationService.createNotification(
      {
        userId: current.requestedBy,
        title: `Solicitação ${input.decision.toLowerCase()}: ${current.recordTitle}`,
        message: `${session.fullName} registrou "${input.decision}" — ${decisionRecord.justification}`,
        category: 'approval',
        severity: input.decision === 'Aprovada' ? 'success' : 'critical',
        entityType: 'approvalInstances',
        recordId: current.id,
        actionPath: '/approvals',
      },
      database
    );

    return {
      instance: result.record,
      decision: decisionRecord,
    };
  },
};
