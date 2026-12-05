import { assertPermission } from '../domain/permissions';
import { formatProvisionalWorkOrderNumber } from '../domain/rules';
import type {
  Activity,
  ActivityEquipment,
  Equipment,
  LocalSession,
  WorkOrder,
} from '../domain/types';
import { commitChangeBatch, type CommitChangeParams } from './commitChange';
import { db, getOrCreateSettings, type IMSDatabase } from './db';
import { repositories } from './repositories';

export interface SeedDemoResult {
  loaded: boolean;
  alreadyExists: boolean;
  createdCounts: {
    equipment: number;
    workOrders: number;
    activities: number;
    links: number;
  };
}

/**
 * Carga demonstrativa idempotente (Seção 10).
 * Executa exclusivamente via commitChangeBatch (auditoria + fila local).
 * Executar duas vezes não duplica nenhum registro.
 */
export async function loadDemoData(
  session: LocalSession,
  database: IMSDatabase = db
): Promise<SeedDemoResult> {
  assertPermission(session.role, 'settings', 'manageAll');

  const alreadyHasDemo = await repositories.demo.hasActiveDemoData(database);
  if (alreadyHasDemo) {
    return {
      loaded: false,
      alreadyExists: true,
      createdCounts: { equipment: 0, workOrders: 0, activities: 0, links: 0 },
    };
  }

  // Verifica também se já existem equipamentos ativos com códigos MQ-001/002/003 criados manualmente
  const existingEqs = await repositories.equipment.listActive(database);
  const existingCodes = new Set(existingEqs.map((e) => e.code.trim().toUpperCase()));

  const settings = await getOrCreateSettings(database);
  const nowIso = new Date().toISOString();
  const today = new Date();
  const addDaysIso = (days: number) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}T00:00:00.000Z`;
  };

  const makeBase = () => ({
    id: crypto.randomUUID(),
    createdAt: nowIso,
    updatedAt: nowIso,
    createdBy: session.userId,
    updatedBy: session.userId,
    version: 1,
    deletedAt: null,
    deletedBy: null,
    deviceId: settings.deviceId,
    syncStatus: 'pending' as const,
    isDemo: true,
  });

  const demoEquipmentSpecs = [
    {
      code: 'MQ-001',
      tag: 'TAG-MQ001',
      name: 'Máquina CNC Usinagem 01',
      description: 'Centro de usinagem vertical de alta precisão (registro demonstrativo).',
      manufacturer: 'Romi Industrial',
      model: 'D-800',
      serialNumber: 'SN-DEMO-001',
      productionLine: 'Linha A',
      sector: 'Usinagem',
      location: 'Galpão 1 · Baia 01',
      ipAddress: '10.20.1.11',
      operatingSystem: 'Siemens SINUMERIK 840D',
    },
    {
      code: 'MQ-002',
      tag: 'TAG-MQ002',
      name: 'Célula Robótica Solda 02',
      description: 'Célula automatizada de soldagem ponto (registro demonstrativo).',
      manufacturer: 'ABB Robotics',
      model: 'IRB-6700',
      serialNumber: 'SN-DEMO-002',
      productionLine: 'Linha A',
      sector: 'Soldagem',
      location: 'Galpão 1 · Baia 02',
      ipAddress: '10.20.1.12',
      operatingSystem: 'RobotWare 6.15',
    },
    {
      code: 'MQ-003',
      tag: 'TAG-MQ003',
      name: 'Estação Teste Funcional 03',
      description: 'Bancada de inspeção e teste automatizado (registro demonstrativo).',
      manufacturer: 'Bosch Rexroth',
      model: 'TS2plus-TF',
      serialNumber: 'SN-DEMO-003',
      productionLine: 'Linha B',
      sector: 'Qualidade',
      location: 'Galpão 2 · Baia 04',
      ipAddress: '10.20.2.13',
      operatingSystem: 'Linux RT Embedded',
    },
  ];

  const batch: CommitChangeParams[] = [];
  const eqByCode = new Map<string, Equipment>();

  for (const spec of demoEquipmentSpecs) {
    const existing = existingEqs.find(
      (e) => e.code.trim().toUpperCase() === spec.code.toUpperCase()
    );
    if (existing) {
      eqByCode.set(spec.code, existing);
    } else if (!existingCodes.has(spec.code.toUpperCase())) {
      const record: Equipment = {
        ...makeBase(),
        parentEquipmentId: null,
        ...spec,
        status: 'Ativo',
      };
      eqByCode.set(spec.code, record);
      batch.push({
        entity: 'equipment',
        operation: 'create',
        record,
        before: null,
        userId: session.userId,
        justification: 'Carga de dados demonstrativos (Etapa 1)',
      });
    }
  }

  const nextCounter = settings.workOrderCounter + 1;
  const workOrder: WorkOrder = {
    ...makeBase(),
    provisionalNumber: formatProvisionalWorkOrderNumber(
      settings.deviceShortCode,
      nextCounter
    ),
    number: null,
    title: 'OT-TESTE-001 — Atualização de modelos industriais',
    description:
      'Ordem de trabalho demonstrativa para validação de atualização de programação e teste funcional integrado.',
    interventionType: 'Atualização de programação',
    priority: 'Alta',
    requesterId: session.userId,
    responsibleId: session.userId,
    openedAt: nowIso,
    plannedStart: addDaysIso(0),
    plannedEnd: addDaysIso(5),
    actualEnd: null,
    status: 'Aberta',
  };

  batch.push({
    entity: 'workOrders',
    operation: 'create',
    record: workOrder,
    before: null,
    userId: session.userId,
    justification: 'Carga de dados demonstrativos (Etapa 1)',
  });

  const mq1 = eqByCode.get('MQ-001')!;
  const mq2 = eqByCode.get('MQ-002')!;
  const mq3 = eqByCode.get('MQ-003')!;

  const activitiesSpec: Array<{
    title: string;
    description: string;
    deadlineOffset: number;
    equipment: Equipment[];
  }> = [
    {
      title: 'AT-001 — Programação da máquina MQ-001',
      description: 'Carregar parâmetros do novo modelo e validar referenciamento de eixos.',
      deadlineOffset: 2,
      equipment: [mq1],
    },
    {
      title: 'AT-002 — Programação das máquinas MQ-002 e MQ-003',
      description: 'Sincronizar rotinas de solda e protocolo de leitura da estação de teste.',
      deadlineOffset: 4,
      equipment: [mq2, mq3],
    },
    {
      title: 'AT-003 — Teste funcional dos três equipamentos',
      description: 'Executar lote piloto integrado nas máquinas MQ-001, MQ-002 e MQ-003.',
      deadlineOffset: 5,
      equipment: [mq1, mq2, mq3],
    },
  ];

  let linkCount = 0;

  for (const actSpec of activitiesSpec) {
    const activity: Activity = {
      ...makeBase(),
      workOrderId: workOrder.id,
      title: actSpec.title,
      description: actSpec.description,
      responsibleId: session.userId,
      priority: 'Alta',
      status: 'Pendente',
      plannedStart: addDaysIso(0),
      plannedDeadline: addDaysIso(actSpec.deadlineOffset),
      actualStart: null,
      actualEnd: null,
      progress: 0,
    };

    batch.push({
      entity: 'activities',
      operation: 'create',
      record: activity,
      before: null,
      userId: session.userId,
      justification: 'Carga de dados demonstrativos (Etapa 1)',
    });

    for (const eq of actSpec.equipment) {
      const link: ActivityEquipment = {
        ...makeBase(),
        activityId: activity.id,
        equipmentId: eq.id,
      };
      linkCount += 1;
      batch.push({
        entity: 'activityEquipment',
        operation: 'create',
        record: link,
        before: null,
        userId: session.userId,
        justification: 'Carga de dados demonstrativos (Etapa 1)',
      });
    }
  }

  await commitChangeBatch(batch, database, {
    beforeWriteInTx: async (txDb) => {
      const currentSettings = await getOrCreateSettings(txDb);
      await txDb.settings.put({
        ...currentSettings,
        workOrderCounter: currentSettings.workOrderCounter + 1,
      });
    },
  });

  return {
    loaded: true,
    alreadyExists: false,
    createdCounts: {
      equipment: batch.filter((b) => b.entity === 'equipment').length,
      workOrders: 1,
      activities: activitiesSpec.length,
      links: linkCount,
    },
  };
}

/**
 * Remoção lógica dos dados demonstrativos com auditoria (Seção 10).
 */
export async function removeDemoData(
  session: LocalSession,
  database: IMSDatabase = db
): Promise<number> {
  assertPermission(session.role, 'settings', 'manageAll');

  const nowIso = new Date().toISOString();
  const justification = 'Remoção de dados demonstrativos pelo Administrador';

  const [links, subactivities, activities, workOrders, equipment] = await Promise.all([
    database.activityEquipment.filter((r) => r.isDemo && !r.deletedAt).toArray(),
    database.subactivities.filter((r) => r.isDemo && !r.deletedAt).toArray(),
    database.activities.filter((r) => r.isDemo && !r.deletedAt).toArray(),
    database.workOrders.filter((r) => r.isDemo && !r.deletedAt).toArray(),
    database.equipment.filter((r) => r.isDemo && !r.deletedAt).toArray(),
  ]);

  const batch: CommitChangeParams[] = [];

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
      justification,
    });
  }

  for (const sub of subactivities) {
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
      justification,
    });
  }

  for (const act of activities) {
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
      justification,
    });
  }

  for (const wo of workOrders) {
    batch.push({
      entity: 'workOrders',
      operation: 'delete',
      before: wo,
      record: {
        ...wo,
        deletedAt: nowIso,
        deletedBy: session.userId,
        updatedAt: nowIso,
        updatedBy: session.userId,
        version: wo.version + 1,
      },
      userId: session.userId,
      justification,
    });
  }

  for (const eq of equipment) {
    batch.push({
      entity: 'equipment',
      operation: 'delete',
      before: eq,
      record: {
        ...eq,
        deletedAt: nowIso,
        deletedBy: session.userId,
        updatedAt: nowIso,
        updatedBy: session.userId,
        version: eq.version + 1,
      },
      userId: session.userId,
      justification,
    });
  }

  if (batch.length === 0) return 0;
  await commitChangeBatch(batch, database);
  return batch.length;
}
