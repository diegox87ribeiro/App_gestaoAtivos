import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Plus,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/ToastProvider';
import {
  APPROVAL_ENTITY_LABELS,
  APPROVAL_ENTITY_TYPES,
  APPROVAL_STATUSES,
  AUDIT_OPERATIONS,
  OPERATION_LABELS,
  USER_ROLES,
  type ApprovalDecisionType,
  type ApprovalEntityType,
  type ApprovalStatus,
  type AuditOperation,
  type UserRole,
} from '../../domain/enums';
import { hasPermission } from '../../domain/permissions';
import { formatDateTimeBR } from '../../domain/rules';
import type { ApprovalInstance, ApprovalWorkflow } from '../../domain/types';
import { approvalService } from '../../services/ApprovalService';
import {
  useActivitiesList,
  useApprovalDecisions,
  useApprovalInstances,
  useApprovalWorkflows,
  useEquipmentList,
  useUserDirectory,
  useWorkOrderList,
} from '../../services/queries';

type ApprovalsTab = 'requests' | 'workflows';

const APPROVAL_STATUS_COLOR: Record<ApprovalStatus, string> = {
  Pendente: 'text-purple-700',
  Aprovada: 'text-emerald-700',
  Reprovada: 'text-red-700',
  Cancelada: 'text-slate-500',
};

export const ApprovalsPage: React.FC = () => {
  const { session } = useAuth();
  const { showToast } = useToast();

  const workflows = useApprovalWorkflows(session) ?? [];
  const instances = useApprovalInstances(session) ?? [];
  const decisions = useApprovalDecisions(session) ?? [];
  const users = useUserDirectory() ?? [];
  const workOrders = useWorkOrderList(session) ?? [];
  const activities = useActivitiesList(session) ?? [];
  const equipment = useEquipmentList(session) ?? [];

  const [activeTab, setActiveTab] = useState<ApprovalsTab>('requests');
  const [statusFilter, setStatusFilter] = useState<'all' | ApprovalStatus>('all');

  // Modal: Novo fluxo
  const [workflowModalOpen, setWorkflowModalOpen] = useState(false);
  const [wfName, setWfName] = useState('');
  const [wfEntity, setWfEntity] = useState<ApprovalEntityType>('workOrders');
  const [wfOperation, setWfOperation] = useState<AuditOperation>('status_change');
  const [wfApproverRole, setWfApproverRole] = useState<UserRole>('Gestor');
  const [wfApproverUserId, setWfApproverUserId] = useState('');
  const [wfStepOrder, setWfStepOrder] = useState('1');
  const [wfMinValue, setWfMinValue] = useState('');
  const [wfCondition, setWfCondition] = useState('');
  const [wfRequireJustification, setWfRequireJustification] = useState(true);
  const [savingWorkflow, setSavingWorkflow] = useState(false);

  // Modal: Nova solicitação
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [reqWorkflowId, setReqWorkflowId] = useState('');
  const [reqRecordId, setReqRecordId] = useState('');
  const [reqRecordTitle, setReqRecordTitle] = useState('');
  const [reqNotes, setReqNotes] = useState('');
  const [savingRequest, setSavingRequest] = useState(false);

  // Modal: Decisão (Aprovar / Reprovar)
  const [decisionTarget, setDecisionTarget] = useState<{
    instance: ApprovalInstance;
    decision: ApprovalDecisionType;
  } | null>(null);
  const [decisionJustification, setDecisionJustification] = useState('');
  const [savingDecision, setSavingDecision] = useState(false);

  // Modal: Excluir fluxo
  const [deleteWorkflowTarget, setDeleteWorkflowTarget] = useState<ApprovalWorkflow | null>(
    null
  );
  const [deleteJustification, setDeleteJustification] = useState('');

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u.fullName])), [users]);
  const workflowMap = useMemo(
    () => new Map(workflows.map((w) => [w.id, w])),
    [workflows]
  );
  const activeWorkflows = useMemo(
    () => workflows.filter((w) => w.active),
    [workflows]
  );

  const selectedWorkflowForReq = useMemo(
    () => activeWorkflows.find((w) => w.id === reqWorkflowId) ?? activeWorkflows[0],
    [activeWorkflows, reqWorkflowId]
  );

  const recordOptions = useMemo(() => {
    const entity = selectedWorkflowForReq?.entityType;
    if (entity === 'workOrders') {
      return workOrders.map((w) => ({
        id: w.id,
        label: `${w.number ?? w.provisionalNumber} — ${w.title}`,
      }));
    }
    if (entity === 'activities') {
      return activities.map((a) => ({ id: a.id, label: a.title }));
    }
    if (entity === 'equipment') {
      return equipment.map((e) => ({ id: e.id, label: `${e.code} — ${e.name}` }));
    }
    return [];
  }, [selectedWorkflowForReq, workOrders, activities, equipment]);

  const filteredInstances = useMemo(() => {
    if (statusFilter === 'all') return instances;
    return instances.filter((i) => i.status === statusFilter);
  }, [instances, statusFilter]);

  const stats = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const item of instances) {
      if (item.status === 'Pendente') pending += 1;
      else if (item.status === 'Aprovada') approved += 1;
      else if (item.status === 'Reprovada') rejected += 1;
    }
    return { pending, approved, rejected, activeWorkflows: activeWorkflows.length };
  }, [instances, activeWorkflows]);

  if (!session) return null;

  const canConfigureWorkflows = hasPermission(session.role, 'approvals', 'edit');
  const canDeleteWorkflows = hasPermission(session.role, 'approvals', 'delete');
  const canCreateRequest = hasPermission(session.role, 'approvals', 'create');
  const canApprove = hasPermission(session.role, 'approvals', 'approve');
  const canReject = hasPermission(session.role, 'approvals', 'reject');

  const canDecideInstance = (instance: ApprovalInstance): boolean => {
    if (instance.status !== 'Pendente') return false;
    if (!canApprove && !canReject) return false;
    return (
      session.role === 'Administrador' ||
      session.role === instance.approverRole ||
      (instance.approverUserId !== null && instance.approverUserId === session.userId)
    );
  };

  const handleCreateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWorkflow(true);
    try {
      await approvalService.createWorkflow(session, {
        name: wfName,
        entityType: wfEntity,
        operation: wfOperation,
        approverRole: wfApproverRole,
        approverUserId: wfApproverUserId || null,
        stepOrder: Number(wfStepOrder) || 1,
        minValueLimit: wfMinValue.trim() ? Number(wfMinValue) : null,
        conditionDescription: wfCondition,
        requireJustification: wfRequireJustification,
        active: true,
      });
      showToast('Fluxo de aprovação configurado com sucesso.', 'success');
      setWorkflowModalOpen(false);
      setWfName('');
      setWfCondition('');
      setWfMinValue('');
      setWfApproverUserId('');
      setWfStepOrder('1');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar fluxo.', 'error');
    } finally {
      setSavingWorkflow(false);
    }
  };

  const openRequestModal = () => {
    const first = activeWorkflows[0];
    setReqWorkflowId(first?.id ?? '');
    setReqRecordId('');
    setReqRecordTitle('');
    setReqNotes('');
    setRequestModalOpen(true);
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetWorkflowId = reqWorkflowId || activeWorkflows[0]?.id;
    if (!targetWorkflowId) {
      showToast('Configure ao menos um fluxo ativo antes de abrir uma solicitação.', 'error');
      return;
    }
    setSavingRequest(true);
    try {
      await approvalService.requestApproval(session, {
        workflowId: targetWorkflowId,
        recordId: reqRecordId.trim() || crypto.randomUUID(),
        recordTitle: reqRecordTitle,
        requestNotes: reqNotes,
      });
      showToast('Solicitação enviada para aprovação.', 'success');
      setRequestModalOpen(false);
      setActiveTab('requests');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao solicitar aprovação.', 'error');
    } finally {
      setSavingRequest(false);
    }
  };

  const handleSubmitDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionTarget) return;
    setSavingDecision(true);
    try {
      await approvalService.decideApproval(session, {
        instanceId: decisionTarget.instance.id,
        decision: decisionTarget.decision,
        justification: decisionJustification,
      });
      showToast(
        decisionTarget.decision === 'Aprovada'
          ? 'Solicitação aprovada e registrada no histórico.'
          : 'Solicitação reprovada com justificativa registrada.',
        'success'
      );
      setDecisionTarget(null);
      setDecisionJustification('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao registrar decisão.', 'error');
    } finally {
      setSavingDecision(false);
    }
  };

  const handleDeleteWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteWorkflowTarget) return;
    try {
      await approvalService.deleteWorkflow(
        session,
        deleteWorkflowTarget.id,
        deleteJustification
      );
      showToast('Fluxo de aprovação removido com registro em auditoria.', 'success');
      setDeleteWorkflowTarget(null);
      setDeleteJustification('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao excluir fluxo.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Central de aprovações
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Fluxos configuráveis por entidade, decisões com justificativa obrigatória e trilha de auditoria imutável.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canConfigureWorkflows && (
            <button
              type="button"
              onClick={() => setWorkflowModalOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              <ShieldCheck className="h-4 w-4 text-[#0E5A6D]" aria-hidden="true" />
              <span>Novo fluxo</span>
            </button>
          )}
          {canCreateRequest && (
            <button
              type="button"
              onClick={openRequestModal}
              disabled={activeWorkflows.length === 0}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nova solicitação</span>
            </button>
          )}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Pendentes</p>
          <p className="mt-1 text-2xl font-bold text-purple-700 tabular-nums">{stats.pending}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Aprovadas</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">
            {stats.approved}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Reprovadas</p>
          <p className="mt-1 text-2xl font-bold text-red-700 tabular-nums">{stats.rejected}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Fluxos ativos</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {stats.activeWorkflows}
          </p>
        </div>
      </div>

      {/* Abas */}
      <div className="border-b border-slate-200">
        <nav className="flex gap-6" aria-label="Seções de aprovações">
          <button
            type="button"
            onClick={() => setActiveTab('requests')}
            className={`min-h-[44px] border-b-2 pb-3 text-sm font-semibold transition-colors ${
              activeTab === 'requests'
                ? 'border-[#0E5A6D] text-[#0E5A6D]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Solicitações e decisões ({instances.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('workflows')}
            className={`min-h-[44px] border-b-2 pb-3 text-sm font-semibold transition-colors ${
              activeTab === 'workflows'
                ? 'border-[#0E5A6D] text-[#0E5A6D]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Fluxos configuráveis ({workflows.length})
          </button>
        </nav>
      </div>

      {activeTab === 'requests' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                statusFilter === 'all'
                  ? 'border-[#0E5A6D] bg-[#E6F2F5] text-[#0E5A6D]'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              Todas ({instances.length})
            </button>
            {APPROVAL_STATUSES.map((st) => {
              const count = instances.filter((i) => i.status === st).length;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                    statusFilter === st
                      ? 'border-[#0E5A6D] bg-[#E6F2F5] text-[#0E5A6D]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {st} ({count})
                </button>
              );
            })}
          </div>

          {filteredInstances.length === 0 ? (
            <EmptyState
              title="Nenhuma solicitação de aprovação"
              description={
                activeWorkflows.length === 0
                  ? 'Crie primeiro um fluxo configurável para começar a registrar aprovações.'
                  : 'Clique em "Nova solicitação" para encaminhar uma OT, atividade ou alteração para aprovação.'
              }
              action={
                activeWorkflows.length === 0 && canConfigureWorkflows ? (
                  <button
                    type="button"
                    onClick={() => setWorkflowModalOpen(true)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B]"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Criar primeiro fluxo</span>
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-3">
              {filteredInstances.map((instance) => {
                const wf = workflowMap.get(instance.workflowId);
                const instanceDecisions = decisions.filter(
                  (d) => d.instanceId === instance.id
                );
                const eligible = canDecideInstance(instance);
                return (
                  <div
                    key={instance.id}
                    className="rounded-xl border border-slate-200 bg-white p-5"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-sm font-bold text-slate-900">
                            {instance.recordTitle}
                          </h2>
                          <span className="text-slate-300">·</span>
                          <span
                            className={`text-xs font-semibold ${
                              APPROVAL_STATUS_COLOR[instance.status]
                            }`}
                          >
                            {instance.status}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600">
                          {wf?.name ?? 'Fluxo de aprovação'} ·{' '}
                          {APPROVAL_ENTITY_LABELS[instance.entityType]} ·{' '}
                          {OPERATION_LABELS[instance.operation]}
                        </p>
                        <p className="text-xs text-slate-500">
                          Solicitado por{' '}
                          <span className="font-medium text-slate-700">
                            {userMap.get(instance.requestedBy) ?? instance.requestedBy}
                          </span>{' '}
                          em {formatDateTimeBR(instance.requestedAt)} · Aprovador:{' '}
                          <span className="font-medium text-slate-700">
                            {instance.approverUserId
                              ? userMap.get(instance.approverUserId) ?? instance.approverRole
                              : instance.approverRole}
                          </span>
                        </p>
                        {instance.requestNotes && (
                          <p className="pt-1 text-xs text-slate-700">
                            Observação: {instance.requestNotes}
                          </p>
                        )}
                      </div>

                      {eligible && (
                        <div className="flex shrink-0 items-center gap-2">
                          {canApprove && (
                            <button
                              type="button"
                              onClick={() => {
                                setDecisionTarget({ instance, decision: 'Aprovada' });
                                setDecisionJustification('');
                              }}
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                            >
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                              <span>Aprovar</span>
                            </button>
                          )}
                          {canReject && (
                            <button
                              type="button"
                              onClick={() => {
                                setDecisionTarget({ instance, decision: 'Reprovada' });
                                setDecisionJustification('');
                              }}
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-800 hover:bg-red-100"
                            >
                              <XCircle className="h-4 w-4" aria-hidden="true" />
                              <span>Reprovar</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {instanceDecisions.length > 0 && (
                      <div className="mt-4 border-t border-slate-100 pt-3 space-y-2">
                        <p className="text-[11px] font-semibold text-slate-500">
                          Registro imutável de decisão
                        </p>
                        {instanceDecisions.map((dec) => (
                          <div
                            key={dec.id}
                            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"
                          >
                            <span
                              className={`font-semibold ${
                                dec.decision === 'Aprovada'
                                  ? 'text-emerald-700'
                                  : 'text-red-700'
                              }`}
                            >
                              {dec.decision}
                            </span>{' '}
                            por {userMap.get(dec.decidedBy) ?? dec.decidedBy} em{' '}
                            <span className="font-mono tabular-nums">
                              {formatDateTimeBR(dec.decidedAt)}
                            </span>
                            <p className="mt-1 text-slate-800">
                              Justificativa: {dec.justification}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {workflows.length === 0 ? (
            <EmptyState
              title="Nenhum fluxo de aprovação configurado"
              description="Defina regras por entidade, operação, perfil aprovador, alçada e obrigatoriedade de justificativa."
              action={
                canConfigureWorkflows ? (
                  <button
                    type="button"
                    onClick={() => setWorkflowModalOpen(true)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B]"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Configurar fluxo</span>
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Fluxo</th>
                    <th className="px-4 py-3">Entidade · Operação</th>
                    <th className="px-4 py-3">Aprovador</th>
                    <th className="px-4 py-3">Etapa · Alçada</th>
                    <th className="px-4 py-3">Status</th>
                    {canConfigureWorkflows && (
                      <th className="px-4 py-3 text-right">Ações</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {workflows.map((wf) => (
                    <tr key={wf.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{wf.name}</p>
                        {wf.conditionDescription && (
                          <p className="text-xs text-slate-500">{wf.conditionDescription}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {APPROVAL_ENTITY_LABELS[wf.entityType]} ·{' '}
                        {OPERATION_LABELS[wf.operation]}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {wf.approverRole}
                        {wf.approverUserId && (
                          <span className="block text-slate-500">
                            {userMap.get(wf.approverUserId) ?? wf.approverUserId}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 tabular-nums">
                        Etapa {wf.stepOrder}
                        {wf.minValueLimit !== null &&
                          ` · Alçada R$ ${wf.minValueLimit.toLocaleString('pt-BR')}`}
                        {wf.requireJustification && ' · Justificativa obrigatória'}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold">
                        <span className={wf.active ? 'text-emerald-700' : 'text-slate-500'}>
                          {wf.active ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      {canConfigureWorkflows && (
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                void approvalService
                                  .toggleWorkflowActive(session, wf.id, !wf.active)
                                  .then(() =>
                                    showToast(
                                      wf.active ? 'Fluxo desativado.' : 'Fluxo ativado.',
                                      'info'
                                    )
                                  )
                              }
                              className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              {wf.active ? 'Desativar' : 'Ativar'}
                            </button>
                            {canDeleteWorkflows && (
                              <button
                                type="button"
                                aria-label={`Excluir fluxo ${wf.name}`}
                                onClick={() => {
                                  setDeleteWorkflowTarget(wf);
                                  setDeleteJustification('');
                                }}
                                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-red-200 bg-white text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal: Novo fluxo configurável */}
      <Modal
        open={workflowModalOpen}
        onClose={() => setWorkflowModalOpen(false)}
        title="Novo fluxo de aprovação"
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={(e) => void handleCreateWorkflow(e)} className="space-y-4">
          <div>
            <label htmlFor="wf-name" className="block text-xs font-semibold text-slate-700">
              Nome do fluxo
            </label>
            <input
              id="wf-name"
              type="text"
              required
              value={wfName}
              onChange={(e) => setWfName(e.target.value)}
              placeholder="Ex.: Aprovação de encerramento de OT crítica"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none focus:ring-2 focus:ring-[#0E5A6D]/20"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="wf-entity" className="block text-xs font-semibold text-slate-700">
                Entidade
              </label>
              <select
                id="wf-entity"
                value={wfEntity}
                onChange={(e) => setWfEntity(e.target.value as ApprovalEntityType)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
              >
                {APPROVAL_ENTITY_TYPES.map((ent) => (
                  <option key={ent} value={ent}>
                    {APPROVAL_ENTITY_LABELS[ent]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="wf-op" className="block text-xs font-semibold text-slate-700">
                Operação
              </label>
              <select
                id="wf-op"
                value={wfOperation}
                onChange={(e) => setWfOperation(e.target.value as AuditOperation)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
              >
                {AUDIT_OPERATIONS.map((op) => (
                  <option key={op} value={op}>
                    {OPERATION_LABELS[op]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="wf-role" className="block text-xs font-semibold text-slate-700">
                Perfil aprovador
              </label>
              <select
                id="wf-role"
                value={wfApproverRole}
                onChange={(e) => setWfApproverRole(e.target.value as UserRole)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
              >
                {USER_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="wf-user" className="block text-xs font-semibold text-slate-700">
                Aprovador específico (opcional)
              </label>
              <select
                id="wf-user"
                value={wfApproverUserId}
                onChange={(e) => setWfApproverUserId(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
              >
                <option value="">Qualquer usuário do perfil</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.role})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="wf-step" className="block text-xs font-semibold text-slate-700">
                Ordem da etapa
              </label>
              <input
                id="wf-step"
                type="number"
                min={1}
                value={wfStepOrder}
                onChange={(e) => setWfStepOrder(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="wf-limit" className="block text-xs font-semibold text-slate-700">
                Alçada mínima R$ (opcional)
              </label>
              <input
                id="wf-limit"
                type="number"
                min={0}
                step="0.01"
                value={wfMinValue}
                onChange={(e) => setWfMinValue(e.target.value)}
                placeholder="Ex.: 5000"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
              />
            </div>
          </div>

          <div>
            <label htmlFor="wf-cond" className="block text-xs font-semibold text-slate-700">
              Condição / regra operacional
            </label>
            <input
              id="wf-cond"
              type="text"
              value={wfCondition}
              onChange={(e) => setWfCondition(e.target.value)}
              placeholder="Ex.: Obrigatória para prioridade Crítica ou parada de linha"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
            />
          </div>

          <label className="flex items-center gap-2.5 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={wfRequireJustification}
              onChange={(e) => setWfRequireJustification(e.target.checked)}
            />
            <span>Exigir justificativa obrigatória ao aprovar</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setWorkflowModalOpen(false)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingWorkflow}
              className="min-h-[44px] rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
            >
              {savingWorkflow ? 'Salvando...' : 'Salvar fluxo'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Nova solicitação */}
      <Modal
        open={requestModalOpen}
        onClose={() => setRequestModalOpen(false)}
        title="Nova solicitação de aprovação"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={(e) => void handleCreateRequest(e)} className="space-y-4">
          <div>
            <label htmlFor="req-wf" className="block text-xs font-semibold text-slate-700">
              Fluxo de aprovação
            </label>
            <select
              id="req-wf"
              value={reqWorkflowId}
              onChange={(e) => {
                setReqWorkflowId(e.target.value);
                setReqRecordId('');
              }}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
            >
              {activeWorkflows.map((wf) => (
                <option key={wf.id} value={wf.id}>
                  {wf.name} ({APPROVAL_ENTITY_LABELS[wf.entityType]} · {wf.approverRole})
                </option>
              ))}
            </select>
          </div>

          {recordOptions.length > 0 && (
            <div>
              <label htmlFor="req-select-rec" className="block text-xs font-semibold text-slate-700">
                Vincular registro existente (opcional)
              </label>
              <select
                id="req-select-rec"
                value={reqRecordId}
                onChange={(e) => {
                  const id = e.target.value;
                  setReqRecordId(id);
                  const found = recordOptions.find((o) => o.id === id);
                  if (found) setReqRecordTitle(found.label);
                }}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
              >
                <option value="">Selecionar registro...</option>
                {recordOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="req-title" className="block text-xs font-semibold text-slate-700">
              Título / referência do item
            </label>
            <input
              id="req-title"
              type="text"
              required
              value={reqRecordTitle}
              onChange={(e) => setReqRecordTitle(e.target.value)}
              placeholder="Ex.: OT-00012 — Troca de inversor da Linha 2"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="req-notes" className="block text-xs font-semibold text-slate-700">
              Observações para o aprovador
            </label>
            <textarea
              id="req-notes"
              rows={3}
              value={reqNotes}
              onChange={(e) => setReqNotes(e.target.value)}
              placeholder="Descreva o contexto técnico ou urgência da solicitação..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRequestModalOpen(false)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingRequest}
              className="min-h-[44px] rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
            >
              {savingRequest ? 'Enviando...' : 'Enviar para aprovação'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Decisão (Aprovar / Reprovar) */}
      <Modal
        open={Boolean(decisionTarget)}
        onClose={() => setDecisionTarget(null)}
        title={
          decisionTarget?.decision === 'Aprovada'
            ? 'Confirmar aprovação'
            : 'Confirmar reprovação'
        }
        maxWidthClass="max-w-lg"
      >
        {decisionTarget && (
          <form onSubmit={(e) => void handleSubmitDecision(e)} className="space-y-4">
            <p className="text-sm text-slate-700">
              Item: <span className="font-semibold">{decisionTarget.instance.recordTitle}</span>
            </p>
            <div>
              <label
                htmlFor="decision-justification"
                className="block text-xs font-semibold text-slate-700"
              >
                Justificativa da decisão
              </label>
              <textarea
                id="decision-justification"
                rows={3}
                required
                minLength={5}
                value={decisionJustification}
                onChange={(e) => setDecisionJustification(e.target.value)}
                placeholder="Informe a justificativa técnica ou gerencial (mínimo 5 caracteres)..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDecisionTarget(null)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingDecision}
                className={`min-h-[44px] rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${
                  decisionTarget.decision === 'Aprovada'
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-red-700 hover:bg-red-800'
                }`}
              >
                {savingDecision
                  ? 'Registrando...'
                  : decisionTarget.decision === 'Aprovada'
                    ? 'Confirmar aprovação'
                    : 'Confirmar reprovação'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Excluir fluxo */}
      <Modal
        open={Boolean(deleteWorkflowTarget)}
        onClose={() => setDeleteWorkflowTarget(null)}
        title="Excluir fluxo de aprovação"
        maxWidthClass="max-w-md"
      >
        {deleteWorkflowTarget && (
          <form onSubmit={(e) => void handleDeleteWorkflow(e)} className="space-y-4">
            <p className="text-sm text-slate-700">
              O fluxo <span className="font-semibold">{deleteWorkflowTarget.name}</span> será
              excluído logicamente preservando o histórico de decisões já registradas.
            </p>
            <div>
              <label
                htmlFor="del-wf-just"
                className="block text-xs font-semibold text-slate-700"
              >
                Justificativa
              </label>
              <input
                id="del-wf-just"
                type="text"
                required
                minLength={3}
                value={deleteJustification}
                onChange={(e) => setDeleteJustification(e.target.value)}
                placeholder="Motivo da exclusão do fluxo"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteWorkflowTarget(null)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[44px] rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800"
              >
                Confirmar exclusão
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
