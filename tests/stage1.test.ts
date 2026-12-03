import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { commitChange } from '../src/data/commitChange';
import { IMSDatabase } from '../src/data/db';
import { repositories } from '../src/data/repositories';
import { loadDemoData, removeDemoData } from '../src/data/seed';
import { PBKDF2_ITERATIONS, type UserRole } from '../src/domain/enums';
import { hasPermission, PermissionError } from '../src/domain/permissions';
import {
  applyActivityStatusTransition,
  checkWorkOrderCanComplete,
  computeEquipmentLinkDiff,
  computeWorkOrderProgress,
  DomainRuleError,
  isActivityDueSoon,
  isActivityOverdue,
  isValidDateOrder,
} from '../src/domain/rules';
import type { Equipment, LocalSession } from '../src/domain/types';
import { ActivityService } from '../src/services/ActivityService';
import { LocalAuthProvider } from '../src/services/AuthProvider';
import { hashPassword, verifyPassword } from '../src/services/crypto';
import { EquipmentService } from '../src/services/EquipmentService';
import {
  WorkOrderCompletionBlockedError,
  WorkOrderService,
} from '../src/services/WorkOrderService';

describe('IMS Etapa 1 — Suíte automatizada (Seção 11)', () => {
  let testDb: IMSDatabase;
  let auth: LocalAuthProvider;
  let eqService: EquipmentService;
  let woService: WorkOrderService;
  let actService: ActivityService;
  let adminSession: LocalSession;

  beforeEach(async () => {
    const dbName = `IMS_Test_${crypto.randomUUID()}`;
    testDb = new IMSDatabase(dbName);
    await testDb.open();
    auth = new LocalAuthProvider(testDb);
    eqService = new EquipmentService(testDb);
    woService = new WorkOrderService(testDb);
    actService = new ActivityService(testDb);

    adminSession = await auth.setupFirstAdmin({
      fullName: 'Administrador Teste',
      employeeId: 'ADM-001',
      email: 'admin@ims.local',
      department: 'Engenharia',
      jobTitle: 'Administrador',
      password: 'SenhaForte123!',
      confirmPassword: 'SenhaForte123!',
    });
  });

  afterEach(async () => {
    await testDb.delete();
  });

  // 1. commitChange é atômico: falha em qualquer parte não grava nada.
  it('1. commitChange é atômico: falha na auditoria ou fila reverte toda a transação', async () => {
    const initialAuditCount = await testDb.auditLogs.count();
    const initialQueueCount = await testDb.syncQueue.count();

    const eqRecord: Equipment = {
      id: crypto.randomUUID(),
      code: 'EQ-ROLLBACK',
      tag: 'TAG-RB',
      name: 'Equipamento Rollback',
      description: '',
      manufacturer: '',
      model: '',
      serialNumber: '',
      productionLine: 'L1',
      sector: 'S1',
      location: '',
      ipAddress: '',
      operatingSystem: '',
      status: 'Ativo',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      createdBy: adminSession.userId,
      updatedBy: adminSession.userId,
      version: 1,
      deletedAt: null,
      deletedBy: null,
      deviceId: crypto.randomUUID(),
      syncStatus: 'pending',
      isDemo: false,
    };

    // Falha após gravar o registro e antes da auditoria
    await expect(
      commitChange(
        {
          entity: 'equipment',
          operation: 'create',
          record: eqRecord,
          before: null,
          userId: adminSession.userId,
        },
        testDb,
        {
          onAfterRecordWrite: () => {
            throw new Error('Falha simulada antes da auditoria');
          },
        }
      )
    ).rejects.toThrow('Falha simulada antes da auditoria');

    expect(await testDb.equipment.count()).toBe(0);
    expect(await testDb.auditLogs.count()).toBe(initialAuditCount);
    expect(await testDb.syncQueue.count()).toBe(initialQueueCount);

    // Falha após gravar auditoria e antes da fila
    await expect(
      commitChange(
        {
          entity: 'equipment',
          operation: 'create',
          record: eqRecord,
          before: null,
          userId: adminSession.userId,
        },
        testDb,
        {
          onAfterAuditWrite: () => {
            throw new Error('Falha simulada antes da fila');
          },
        }
      )
    ).rejects.toThrow('Falha simulada antes da fila');

    expect(await testDb.equipment.count()).toBe(0);
    expect(await testDb.auditLogs.count()).toBe(initialAuditCount);
    expect(await testDb.syncQueue.count()).toBe(initialQueueCount);
  });

  // 2. Toda escrita gera auditoria e operação na fila.
  it('2. Toda escrita gera registro, auditoria e operação na fila com o mesmo operationId', async () => {
    const beforeAudits = await testDb.auditLogs.count();
    const beforeQueue = await testDb.syncQueue.count();

    const eq = await eqService.create(adminSession, {
      code: 'MQ-100',
      tag: 'TAG-100',
      name: 'Prensa Hidráulica 100',
      status: 'Ativo',
    });

    const afterAudits = await testDb.auditLogs.toArray();
    const afterQueue = await testDb.syncQueue.toArray();

    expect(afterAudits.length).toBe(beforeAudits + 1);
    expect(afterQueue.length).toBe(beforeQueue + 1);

    const lastAudit = afterAudits.find((a) => a.recordId === eq.id);
    const lastQueue = afterQueue.find((q) => q.recordId === eq.id);

    expect(lastAudit).toBeDefined();
    expect(lastQueue).toBeDefined();
    expect(lastAudit?.operationId).toBe(lastQueue?.operationId);
    expect(lastAudit?.origin).toBe('local');
    expect(lastQueue?.status).toBe('pending');
    expect(lastQueue?.attempts).toBe(0);
  });

  // 3. Matriz de permissões por perfil e operação.
  it('3. Matriz de permissões valida cada perfil e bloqueia operações nos serviços', async () => {
    // Administrador: acesso total
    expect(hasPermission('Administrador', 'equipment', 'delete')).toBe(true);
    expect(hasPermission('Administrador', 'workOrders', 'delete')).toBe(true);
    expect(hasPermission('Administrador', 'users', 'deactivate')).toBe(true);
    expect(hasPermission('Administrador', 'settings', 'manageAll')).toBe(true);

    // Gestor: cria/edita sem excluir; vê histórico e usuários; só dados do dispositivo em settings
    expect(hasPermission('Gestor', 'workOrders', 'create')).toBe(true);
    expect(hasPermission('Gestor', 'workOrders', 'delete')).toBe(false);
    expect(hasPermission('Gestor', 'history', 'view')).toBe(true);
    expect(hasPermission('Gestor', 'users', 'view')).toBe(true);
    expect(hasPermission('Gestor', 'users', 'create')).toBe(false);
    expect(hasPermission('Gestor', 'settings', 'manageAll')).toBe(false);

    // Técnico: cria/edita equipamentos e atividades; NÃO cria OT; sem histórico/usuários
    expect(hasPermission('Técnico', 'equipment', 'create')).toBe(true);
    expect(hasPermission('Técnico', 'activities', 'create')).toBe(true);
    expect(hasPermission('Técnico', 'workOrders', 'view')).toBe(true);
    expect(hasPermission('Técnico', 'workOrders', 'create')).toBe(false);
    expect(hasPermission('Técnico', 'history', 'view')).toBe(false);
    expect(hasPermission('Técnico', 'users', 'view')).toBe(false);

    // Compras e Consulta: somente leitura
    for (const roRole of ['Compras', 'Consulta'] as UserRole[]) {
      expect(hasPermission(roRole, 'dashboard', 'view')).toBe(true);
      expect(hasPermission(roRole, 'equipment', 'create')).toBe(false);
      expect(hasPermission(roRole, 'workOrders', 'create')).toBe(false);
      expect(hasPermission(roRole, 'activities', 'edit')).toBe(false);
      expect(hasPermission(roRole, 'history', 'view')).toBe(false);
    }

    // Enforcement no serviço: Técnico não cria OT
    const techSession: LocalSession = { ...adminSession, role: 'Técnico' };
    await expect(
      woService.create(techSession, {
        title: 'OT proibida para técnico',
        interventionType: 'Manutenção corretiva',
        priority: 'Alta',
        requesterId: techSession.userId,
        responsibleId: techSession.userId,
      })
    ).rejects.toThrow(PermissionError);
  });

  // 4. Regras: ordem das datas, conclusão de OT, atraso e vencimento próximo.
  it('4. Regras de domínio: ordem de datas, conclusão de OT, atraso, vencimento próximo e reabertura', async () => {
    // Ordem das datas
    expect(isValidDateOrder('2026-05-10', '2026-05-10')).toBe(true);
    expect(isValidDateOrder('2026-05-10', '2026-05-15')).toBe(true);
    expect(isValidDateOrder('2026-05-15', '2026-05-10')).toBe(false);

    // Atraso e vencimento próximo
    const refDate = new Date(2026, 4, 15); // 15/05/2026
    expect(
      isActivityOverdue(
        { plannedDeadline: '2026-05-14T00:00:00.000Z', status: 'Pendente', deletedAt: null },
        refDate
      )
    ).toBe(true);
    expect(
      isActivityOverdue(
        { plannedDeadline: '2026-05-14T00:00:00.000Z', status: 'Concluída', deletedAt: null },
        refDate
      )
    ).toBe(false);
    expect(
      isActivityDueSoon(
        { plannedDeadline: '2026-05-20T00:00:00.000Z', status: 'Em andamento', deletedAt: null },
        refDate,
        7
      )
    ).toBe(true);
    expect(
      isActivityDueSoon(
        { plannedDeadline: '2026-05-30T00:00:00.000Z', status: 'Pendente', deletedAt: null },
        refDate,
        7
      )
    ).toBe(false);

    // Regra 4: iniciar / concluir / reabrir atividade
    const started = applyActivityStatusTransition({
      current: {
        status: 'Pendente',
        progress: 0,
        actualStart: null,
        actualEnd: null,
        plannedStart: null,
        plannedDeadline: null,
      },
      nextStatus: 'Em andamento',
      actorRole: 'Técnico',
      nowIso: '2026-05-15T10:00:00.000Z',
    });
    expect(started.actualStart).toBe('2026-05-15T10:00:00.000Z');

    const completed = applyActivityStatusTransition({
      current: started,
      nextStatus: 'Concluída',
      actorRole: 'Técnico',
      nowIso: '2026-05-16T10:00:00.000Z',
    });
    expect(completed.progress).toBe(100);
    expect(completed.actualEnd).toBe('2026-05-16T10:00:00.000Z');

    // Técnico não pode reabrir atividade concluída
    expect(() =>
      applyActivityStatusTransition({
        current: completed,
        nextStatus: 'Em andamento',
        actorRole: 'Técnico',
        justification: 'Tentativa de reabertura',
      })
    ).toThrow(DomainRuleError);

    // Gestor sem justificativa também é bloqueado
    expect(() =>
      applyActivityStatusTransition({
        current: completed,
        nextStatus: 'Em andamento',
        actorRole: 'Gestor',
        justification: '',
      })
    ).toThrow(DomainRuleError);

    // Gestor com justificativa consegue reabrir
    const reopened = applyActivityStatusTransition({
      current: completed,
      nextStatus: 'Em andamento',
      nextProgress: 60,
      actorRole: 'Gestor',
      justification: 'Necessário ajuste adicional após inspeção',
    });
    expect(reopened.status).toBe('Em andamento');
    expect(reopened.progress).toBe(60);

    // Regra 5: OT só conclui quando todas atividades ativas estão Concluídas ou Canceladas
    const wo = await woService.create(adminSession, {
      title: 'OT Regra 5',
      interventionType: 'Inspeção técnica',
      priority: 'Alta',
      requesterId: adminSession.userId,
      responsibleId: adminSession.userId,
    });

    const a1 = await actService.create(adminSession, {
      workOrderId: wo.id,
      title: 'Atividade Pendente',
      responsibleId: adminSession.userId,
      priority: 'Alta',
      status: 'Pendente',
      progress: 20,
    });

    const checkBefore = checkWorkOrderCanComplete([a1]);
    expect(checkBefore.canComplete).toBe(false);
    expect(checkBefore.pendingActivities).toHaveLength(1);
    expect(computeWorkOrderProgress([a1])).toBe(20);

    await expect(
      woService.changeStatus(adminSession, wo.id, 'Concluída')
    ).rejects.toThrow(WorkOrderCompletionBlockedError);

    await actService.quickUpdateProgressAndStatus(adminSession, a1.id, {
      status: 'Concluída',
    });
    const completedWo = await woService.changeStatus(adminSession, wo.id, 'Concluída');
    expect(completedWo.status).toBe('Concluída');
  });

  // 5. Exclusão lógica: some das listas, permanece na auditoria, cascata correta.
  it('5. Exclusão lógica oculta das listas, mantém auditoria e executa cascata transacional', async () => {
    const eq = await eqService.create(adminSession, {
      code: 'MQ-DEL',
      name: 'Máquina Cascata',
      status: 'Ativo',
    });
    const wo = await woService.create(adminSession, {
      title: 'OT Cascata',
      interventionType: 'Manutenção preventiva',
      priority: 'Média',
      requesterId: adminSession.userId,
      responsibleId: adminSession.userId,
    });
    const act = await actService.create(adminSession, {
      workOrderId: wo.id,
      title: 'Atividade da OT Cascata',
      responsibleId: adminSession.userId,
      priority: 'Média',
      equipmentIds: [eq.id],
    });
    await actService.createSubactivity(adminSession, {
      activityId: act.id,
      title: 'Subatividade da OT Cascata',
      responsibleId: adminSession.userId,
    });

    // Exclui OT em cascata
    const res = await woService.softDelete(
      adminSession,
      wo.id,
      'Cancelamento operacional completo da OT'
    );
    expect(res.deletedActivities).toBe(1);
    expect(res.deletedSubactivities).toBe(1);
    expect(res.deletedLinks).toBe(1);

    // Somem de todas as listas ativas
    expect(await woService.listActive(adminSession)).toHaveLength(0);
    expect(await actService.listActive(adminSession)).toHaveLength(0);
    expect(await repositories.subactivities.listActive(testDb)).toHaveLength(0);
    expect(await repositories.activityEquipment.listActive(testDb)).toHaveLength(0);

    // Permanecem na auditoria
    const deleteLogs = (await testDb.auditLogs.toArray()).filter(
      (l) => l.operation === 'delete'
    );
    expect(deleteLogs.length).toBeGreaterThanOrEqual(4);
  });

  // 6. Seleção múltipla: persiste ao editar e grava apenas as diferenças.
  it('6. Seleção múltipla de equipamentos persiste e grava estritamente as diferenças', async () => {
    const eq1 = await eqService.create(adminSession, { code: 'MQ-001', name: 'M1' });
    const eq2 = await eqService.create(adminSession, { code: 'MQ-002', name: 'M2' });
    const eq3 = await eqService.create(adminSession, { code: 'MQ-003', name: 'M3' });

    const wo = await woService.create(adminSession, {
      title: 'OT Diff Equipamentos',
      interventionType: 'Atualização de programação',
      priority: 'Alta',
      requesterId: adminSession.userId,
      responsibleId: adminSession.userId,
    });

    // Cria atividade vinculada a MQ-001 e MQ-002
    const act = await actService.create(adminSession, {
      workOrderId: wo.id,
      title: 'AT-DIFF',
      responsibleId: adminSession.userId,
      priority: 'Alta',
      equipmentIds: [eq1.id, eq2.id],
    });

    const linksInitial = await repositories.activityEquipment.listActiveByActivity(
      act.id,
      testDb
    );
    expect(linksInitial.map((l) => l.equipmentId).sort()).toEqual([eq1.id, eq2.id].sort());
    const eq1LinkIdBefore = linksInitial.find((l) => l.equipmentId === eq1.id)!.id;

    // Verifica função pura de diff
    const pureDiff = computeEquipmentLinkDiff(linksInitial, [eq1.id, eq3.id]);
    expect(pureDiff.toAdd).toEqual([eq3.id]);
    expect(pureDiff.toRemove.map((r) => r.equipmentId)).toEqual([eq2.id]);

    const queueBeforeEdit = await testDb.syncQueue.count();

    // Edita para [MQ-001, MQ-003]: MQ-001 permanece intacto, MQ-002 é removido logicamente, MQ-003 é adicionado
    await actService.update(adminSession, act.id, {
      workOrderId: wo.id,
      title: 'AT-DIFF Editada',
      responsibleId: adminSession.userId,
      priority: 'Alta',
      status: 'Em andamento',
      progress: 30,
      equipmentIds: [eq1.id, eq3.id],
    });

    const linksAfter = await repositories.activityEquipment.listActiveByActivity(
      act.id,
      testDb
    );
    expect(linksAfter.map((l) => l.equipmentId).sort()).toEqual([eq1.id, eq3.id].sort());

    // O vínculo de MQ-001 manteve EXATAMENTE o mesmo UUID (nunca foi recriado!)
    const eq1LinkAfter = linksAfter.find((l) => l.equipmentId === eq1.id)!;
    expect(eq1LinkAfter.id).toBe(eq1LinkIdBefore);

    // Operações gravadas na fila: 1 (update activity) + 1 (delete link MQ-002) + 1 (create link MQ-003) = 3
    const queueAfterEdit = await testDb.syncQueue.count();
    expect(queueAfterEdit - queueBeforeEdit).toBe(3);
  });

  // 7. Hash e verificação de senha; expiração de sessão.
  it('7. Hash PBKDF2-SHA-256 (>=210k iterações), verificação de senha e expiração de sessão', async () => {
    const hashed = await hashPassword('SegredoIndustrial2026!', PBKDF2_ITERATIONS);
    expect(hashed.iterations).toBeGreaterThanOrEqual(210_000);
    expect(hashed.salt.length).toBeGreaterThanOrEqual(32);

    expect(
      await verifyPassword(
        'SegredoIndustrial2026!',
        hashed.hash,
        hashed.salt,
        hashed.iterations
      )
    ).toBe(true);
    expect(
      await verifyPassword('SenhaErrada', hashed.hash, hashed.salt, hashed.iterations)
    ).toBe(false);

    // Expiração absoluta da sessão
    const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000); // +24h (> 12h padrão)
    const statusExpired = await auth.getSessionStatus(futureDate);
    expect(statusExpired.session).toBeNull();
    expect(statusExpired.expired).toBe(true);

    // Login novamente por matrícula funciona offline
    const relogged = await auth.login('ADM-001', 'SenhaForte123!');
    expect(relogged.userId).toBe(adminSession.userId);
  });

  // 8. Numeração provisória sem duplicidade em criações consecutivas.
  it('8. Numeração provisória sequencial de OTs sem duplicidade e com number nulo', async () => {
    const created = [];
    for (let i = 1; i <= 5; i++) {
      const wo = await woService.create(adminSession, {
        title: `OT Consecutiva ${i}`,
        interventionType: 'Manutenção preventiva',
        priority: 'Média',
        requesterId: adminSession.userId,
        responsibleId: adminSession.userId,
      });
      created.push(wo);
    }

    const provisionalNumbers = created.map((w) => w.provisionalNumber);
    expect(new Set(provisionalNumbers).size).toBe(5);
    expect(provisionalNumbers[0]).toMatch(/^OT-L-[A-Z0-9]+-0001$/);
    expect(provisionalNumbers[4]).toMatch(/^OT-L-[A-Z0-9]+-0005$/);
    for (const wo of created) {
      expect(wo.number).toBeNull();
    }
  });

  // 9. Carga demonstrativa idempotente.
  it('9. Carga demonstrativa é idempotente e remoção lógica limpa os ativos com auditoria', async () => {
    const first = await loadDemoData(adminSession, testDb);
    expect(first.loaded).toBe(true);
    expect(first.alreadyExists).toBe(false);
    expect(first.createdCounts.equipment).toBe(3);
    expect(first.createdCounts.workOrders).toBe(1);
    expect(first.createdCounts.activities).toBe(3);
    expect(first.createdCounts.links).toBe(6);

    const second = await loadDemoData(adminSession, testDb);
    expect(second.loaded).toBe(false);
    expect(second.alreadyExists).toBe(true);

    expect(await eqService.listActive(adminSession)).toHaveLength(3);
    expect(await woService.listActive(adminSession)).toHaveLength(1);
    expect(await actService.listActive(adminSession)).toHaveLength(3);

    // Remoção lógica
    const removedCount = await removeDemoData(adminSession, testDb);
    expect(removedCount).toBe(13); // 6 links + 3 acts + 1 wo + 3 eqs
    expect(await eqService.listActive(adminSession)).toHaveLength(0);
    expect(await repositories.demo.hasActiveDemoData(testDb)).toBe(false);
  });
});
