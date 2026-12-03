import { describe, expect, it } from 'vitest';
import type { Activity, ActivityEquipment, Equipment, WorkOrder } from '../src/domain/types';
import {
  buildActivityWorkflowBoard,
  buildWorkOrderWorkflowBoard,
  computeOperationalLifecycleSummary,
  getActivityTransitions,
  getWorkOrderTransitions,
} from '../src/domain/workflow';

const BASE = {
  createdAt: '2026-05-01T10:00:00.000Z',
  updatedAt: '2026-05-02T10:00:00.000Z',
  createdBy: 'u-admin',
  updatedBy: 'u-admin',
  version: 1,
  deletedAt: null,
  deletedBy: null,
  deviceId: 'dev-1',
  syncStatus: 'pending' as const,
  isDemo: false,
};

const sampleEquipment: Equipment[] = [
  {
    ...BASE,
    id: 'eq-1',
    code: 'MQ-001',
    tag: 'TAG-01',
    name: 'Torno CNC 01',
    description: '',
    manufacturer: '',
    model: '',
    serialNumber: '',
    productionLine: 'L1',
    sector: 'Usinagem',
    location: '',
    ipAddress: '',
    operatingSystem: '',
    status: 'Ativo',
  },
  {
    ...BASE,
    id: 'eq-2',
    code: 'MQ-002',
    tag: 'TAG-02',
    name: 'Prensa 02',
    description: '',
    manufacturer: '',
    model: '',
    serialNumber: '',
    productionLine: 'L1',
    sector: 'Estamparia',
    location: '',
    ipAddress: '',
    operatingSystem: '',
    status: 'Em manutenção',
  },
];

const sampleWorkOrders: WorkOrder[] = [
  {
    ...BASE,
    id: 'wo-1',
    provisionalNumber: 'OT-L-DEV1-0001',
    number: null,
    title: 'Revisão Torno CNC',
    description: '',
    interventionType: 'Manutenção preventiva',
    priority: 'Alta',
    requesterId: 'u-admin',
    responsibleId: 'u-admin',
    openedAt: '2026-05-01T10:00:00.000Z',
    plannedStart: '2026-05-02T00:00:00.000Z',
    plannedEnd: '2026-05-10T00:00:00.000Z',
    actualEnd: null,
    status: 'Em andamento',
  },
  {
    ...BASE,
    id: 'wo-2',
    provisionalNumber: 'OT-L-DEV1-0002',
    number: null,
    title: 'Calibração Prensa',
    description: '',
    interventionType: 'Inspeção técnica',
    priority: 'Média',
    requesterId: 'u-admin',
    responsibleId: 'u-tec',
    openedAt: '2026-05-01T10:00:00.000Z',
    plannedStart: null,
    plannedEnd: null,
    actualEnd: null,
    status: 'Aberta',
  },
];

const sampleActivities: Activity[] = [
  {
    ...BASE,
    id: 'act-1',
    workOrderId: 'wo-1',
    title: 'Troca de rolamento',
    description: '',
    responsibleId: 'u-tec',
    priority: 'Crítica',
    status: 'Pendente',
    plannedStart: '2026-05-01T00:00:00.000Z',
    plannedDeadline: '2026-05-05T00:00:00.000Z',
    actualStart: null,
    actualEnd: null,
    progress: 0,
  },
  {
    ...BASE,
    id: 'act-2',
    workOrderId: 'wo-1',
    title: 'Limpeza de sensores',
    description: '',
    responsibleId: 'u-admin',
    priority: 'Baixa',
    status: 'Concluída',
    plannedStart: '2026-05-01T00:00:00.000Z',
    plannedDeadline: '2026-05-08T00:00:00.000Z',
    actualStart: '2026-05-01T12:00:00.000Z',
    actualEnd: '2026-05-02T12:00:00.000Z',
    progress: 100,
  },
];

const sampleLinks: ActivityEquipment[] = [
  { ...BASE, id: 'lnk-1', activityId: 'act-1', equipmentId: 'eq-1' },
  { ...BASE, id: 'lnk-2', activityId: 'act-1', equipmentId: 'eq-2' },
];

describe('Workflow Operacional — Motor de transições e quadros', () => {
  it('aplica permissões RBAC nas transições de OTs e Atividades (incluindo Regra 4)', () => {
    // Consulta não possui transições
    expect(getWorkOrderTransitions('Aberta', 'Consulta')).toEqual([]);
    expect(getActivityTransitions('Pendente', 'Consulta')).toEqual([]);

    // Técnico não transiciona OT, mas transiciona atividades (sem poder reabrir Concluída)
    expect(getWorkOrderTransitions('Aberta', 'Técnico')).toEqual([]);
    expect(getActivityTransitions('Pendente', 'Técnico').map((t) => t.to)).toContain('Em andamento');
    expect(getActivityTransitions('Concluída', 'Técnico')).toEqual([]);

    // Gestor e Administrador podem reabrir atividade concluída (com justificativa obrigatória)
    const reopenGestor = getActivityTransitions('Concluída', 'Gestor');
    expect(reopenGestor).toHaveLength(1);
    expect(reopenGestor[0]?.requiresReopenJustification).toBe(true);

    // Gestor pode concluir OT em andamento (sinalizando checagem Regra 5)
    const woTransitions = getWorkOrderTransitions('Em andamento', 'Gestor');
    expect(woTransitions.find((t) => t.to === 'Concluída')?.requiresAllActivitiesClosed).toBe(true);
  });

  it('constrói o quadro de OTs calculando progresso, equipamentos vinculados e bloqueio da Regra 5', () => {
    const board = buildWorkOrderWorkflowBoard({
      workOrders: sampleWorkOrders,
      activities: sampleActivities,
      links: sampleLinks,
      equipment: sampleEquipment,
      role: 'Administrador',
    });

    // Cancelada oculta por padrão -> 3 colunas
    expect(board.map((c) => c.stage.status)).toEqual(['Aberta', 'Em andamento', 'Concluída']);

    const inProgressCol = board.find((c) => c.stage.status === 'Em andamento');
    expect(inProgressCol?.items).toHaveLength(1);

    const wo1Card = inProgressCol!.items[0];
    expect(wo1Card.computedProgress).toBe(50); // média de 0 e 100
    expect(wo1Card.totalActivities).toBe(2);
    expect(wo1Card.closedActivities).toBe(1);
    expect(wo1Card.canComplete).toBe(false); // act-1 está Pendente (Regra 5)
    expect(wo1Card.pendingActivities.map((a) => a.id)).toEqual(['act-1']);
    expect(wo1Card.linkedEquipmentCodes).toEqual(['MQ-001', 'MQ-002']);
  });

  it('constrói o quadro de Atividades com detecção de atraso, filtros e ordenação por prioridade', () => {
    const refDate = new Date(2026, 4, 10); // 10/05/2026 -> act-1 (prazo 05/05) atrasada
    const board = buildActivityWorkflowBoard({
      activities: sampleActivities,
      workOrders: sampleWorkOrders,
      links: sampleLinks,
      equipment: sampleEquipment,
      role: 'Técnico',
      referenceDate: refDate,
    });

    const pendingCol = board.find((c) => c.stage.status === 'Pendente');
    expect(pendingCol?.items).toHaveLength(1);
    expect(pendingCol?.overdueCount).toBe(1);
    expect(pendingCol?.items[0].overdue).toBe(true);
    expect(pendingCol?.items[0].linkedEquipment.map((e) => e.code)).toEqual(['MQ-001', 'MQ-002']);

    // Filtro por busca de equipamento
    const filtered = buildActivityWorkflowBoard({
      activities: sampleActivities,
      workOrders: sampleWorkOrders,
      links: sampleLinks,
      equipment: sampleEquipment,
      role: 'Administrador',
      filter: { search: 'MQ-002' },
      referenceDate: refDate,
    });
    expect(filtered.flatMap((c) => c.items).map((i) => i.activity.id)).toEqual(['act-1']);
  });

  it('calcula sumário operacional de ponta a ponta corretamente', () => {
    const summary = computeOperationalLifecycleSummary({
      equipment: sampleEquipment,
      workOrders: sampleWorkOrders,
      activities: sampleActivities,
      referenceDate: new Date(2026, 4, 10),
    });

    expect(summary.activeEquipmentCount).toBe(1); // eq-2 está Em manutenção
    expect(summary.openWorkOrdersCount).toBe(1);
    expect(summary.inProgressWorkOrdersCount).toBe(1);
    expect(summary.pendingActivitiesCount).toBe(1);
    expect(summary.completedActivitiesCount).toBe(1);
    expect(summary.overdueActivitiesCount).toBe(1);
    expect(summary.blockedWorkOrdersCount).toBe(1); // wo-1 bloqueada por act-1
  });
});
