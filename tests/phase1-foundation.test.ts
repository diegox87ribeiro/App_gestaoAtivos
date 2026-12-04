import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IMSDatabase } from '../src/data/db';
import { PermissionError } from '../src/domain/permissions';
import {
  evaluateConflictResolutionPermission,
  evaluateIncomingOperation,
  evaluateServerOperationPermission,
} from '../src/domain/syncConflictRules';
import type { Equipment, LocalSession, SyncConflictRecord } from '../src/domain/types';
import { approvalService } from '../src/services/ApprovalService';
import { LocalAuthProvider } from '../src/services/AuthProvider';
import { notificationService } from '../src/services/NotificationService';
import { teamService } from '../src/services/TeamService';
import { resolveSyncConflict } from '../src/sync/cloudSyncClient';

describe('IMS FULL — Fase 1 (Fundação: Sincronização, RBAC, Equipes, Aprovações e Notificações)', () => {
  describe('Regras puras de idempotência, conflitos e RBAC no servidor', () => {
    it('ignora operação duplicada pelo operationId (idempotência estrita)', () => {
      const processed = new Set<string>(['op-dup-1']);
      const decision = evaluateIncomingOperation({
        operationId: 'op-dup-1',
        entity: 'equipment',
        recordId: 'eq-1',
        baseVersion: 1,
        incomingVersion: 2,
        incomingDeviceId: 'dev-a',
        incomingUpdatedAt: '2026-12-03T12:00:00.000Z',
        existingRecord: {
          version: 2,
          deviceId: 'dev-a',
          updatedAt: '2026-12-03T12:00:00.000Z',
        },
        processedOperationIds: processed,
      });
      expect(decision.action).toBe('duplicate');
    });

    it('detecta conflito real quando dois dispositivos editam a mesma baseVersion offline', () => {
      const decision = evaluateIncomingOperation({
        operationId: 'op-dev-b-2',
        entity: 'workOrders',
        recordId: 'wo-1',
        baseVersion: 1,
        incomingVersion: 2,
        incomingDeviceId: 'dev-b',
        incomingUpdatedAt: '2026-12-03T12:05:00.000Z',
        existingRecord: {
          version: 2,
          deviceId: 'dev-a',
          updatedAt: '2026-12-03T12:03:00.000Z',
        },
        processedOperationIds: new Set<string>(),
      });
      expect(decision.action).toBe('conflict');
    });

    it('permite avanço linear quando baseVersion corresponde à versão atual do servidor', () => {
      const decision = evaluateIncomingOperation({
        operationId: 'op-clean-3',
        entity: 'workOrders',
        recordId: 'wo-1',
        baseVersion: 2,
        incomingVersion: 3,
        incomingDeviceId: 'dev-b',
        incomingUpdatedAt: '2026-12-03T12:10:00.000Z',
        existingRecord: {
          version: 2,
          deviceId: 'dev-a',
          updatedAt: '2026-12-03T12:03:00.000Z',
        },
        processedOperationIds: new Set<string>(),
      });
      expect(decision.action).toBe('apply');
    });

    it('bloqueia operações não autorizadas no servidor (RBAC) e contas inativas', () => {
      const consultaWrite = evaluateServerOperationPermission({
        actorRole: 'Consulta',
        actorStatus: 'Ativo',
        entity: 'equipment',
        operation: 'create',
        isInitialBootstrap: false,
      });
      expect(consultaWrite.allowed).toBe(false);

      const inactiveAdmin = evaluateServerOperationPermission({
        actorRole: 'Administrador',
        actorStatus: 'Inativo',
        entity: 'equipment',
        operation: 'create',
        isInitialBootstrap: false,
      });
      expect(inactiveAdmin.allowed).toBe(false);

      const techDeleteWo = evaluateServerOperationPermission({
        actorRole: 'Técnico',
        actorStatus: 'Ativo',
        entity: 'workOrders',
        operation: 'delete',
        isInitialBootstrap: false,
      });
      expect(techDeleteWo.allowed).toBe(false);

      const adminAllowed = evaluateServerOperationPermission({
        actorRole: 'Administrador',
        actorStatus: 'Ativo',
        entity: 'teams',
        operation: 'create',
        isInitialBootstrap: false,
      });
      expect(adminAllowed.allowed).toBe(true);
    });

    it('restringe resolução de conflitos apenas a Administrador e Gestor ativos', () => {
      expect(evaluateConflictResolutionPermission('Administrador', 'Ativo').allowed).toBe(true);
      expect(evaluateConflictResolutionPermission('Gestor', 'Ativo').allowed).toBe(true);
      expect(evaluateConflictResolutionPermission('Técnico', 'Ativo').allowed).toBe(false);
      expect(evaluateConflictResolutionPermission('Consulta', 'Ativo').allowed).toBe(false);
      expect(evaluateConflictResolutionPermission('Gestor', 'Inativo').allowed).toBe(false);
    });
  });

  describe('Persistência IndexedDB v3 — Equipes, Perfis, Aprovações, Notificações e Resolução de Conflitos', () => {
    let testDb: IMSDatabase;
    let auth: LocalAuthProvider;
    let adminSession: LocalSession;
    let techSession: LocalSession;

    beforeEach(async () => {
      testDb = new IMSDatabase(`IMS_Phase1_Test_${crypto.randomUUID()}`);
      await testDb.open();
      auth = new LocalAuthProvider(testDb);

      adminSession = await auth.setupFirstAdmin({
        fullName: 'Carlos Administrador',
        employeeId: 'ADM-100',
        email: 'admin@ims.local',
        department: 'Engenharia',
        jobTitle: 'Coordenador',
        password: 'SenhaForte123!',
        confirmPassword: 'SenhaForte123!',
      });

      techSession = {
        userId: 'tech-user-1',
        role: 'Técnico',
        fullName: 'Marina Técnica',
        employeeId: 'TEC-200',
        email: 'marina@ims.local',
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      };
    });

    afterEach(async () => {
      await testDb.delete();
    });

    it('cria equipe, vincula/remove membro e cria perfil customizado com auditoria e RBAC', async () => {
      const team = await teamService.createTeam(
        adminSession,
        {
          code: 'eq-ele',
          name: 'Manutenção Elétrica',
          description: 'Atendimento de painéis e inversores',
          unit: 'Planta 01',
          sector: 'Utilidades',
          leaderId: adminSession.userId,
          status: 'Ativo',
        },
        testDb
      );

      expect(team.code).toBe('EQ-ELE');

      const member = await teamService.addMember(
        adminSession,
        {
          teamId: team.id,
          userId: adminSession.userId,
          roleInTeam: 'Líder técnico',
        },
        testDb
      );

      const members = await teamService.listMembers(adminSession, testDb);
      expect(members).toHaveLength(1);
      expect(members[0]?.id).toBe(member.id);

      await teamService.removeMember(adminSession, member.id, testDb);
      expect(await teamService.listMembers(adminSession, testDb)).toHaveLength(0);

      // Técnico não pode criar perfil customizado
      await expect(
        teamService.createCustomRole(
          techSession,
          {
            name: 'Supervisor',
            description: 'Teste',
            scopeUnit: 'Planta 01',
            scopeSector: 'Utilidades',
            permissions: { dashboard: ['view'] },
            status: 'Ativo',
          },
          testDb
        )
      ).rejects.toBeInstanceOf(PermissionError);

      // Administrador cria perfil customizado
      const customRole = await teamService.createCustomRole(
        adminSession,
        {
          name: 'Supervisor Elétrica',
          description: 'Acesso técnico ao setor de utilidades',
          scopeUnit: 'Planta 01',
          scopeSector: 'Utilidades',
          permissions: { equipment: ['view', 'edit'], approvals: ['view', 'approve'] },
          status: 'Ativo',
        },
        testDb
      );
      expect(customRole.name).toBe('Supervisor Elétrica');

      const auditLogs = await testDb.auditLogs.toArray();
      expect(auditLogs.some((l) => l.entity === 'teams' && l.recordId === team.id)).toBe(true);
      expect(
        auditLogs.some((l) => l.entity === 'customRoles' && l.recordId === customRole.id)
      ).toBe(true);
    });

    it('executa ciclo completo de aprovação com justificativa obrigatória, decisão imutável e notificações', async () => {
      const workflow = await approvalService.createWorkflow(
        adminSession,
        {
          name: 'Aprovação de OT Crítica',
          entityType: 'workOrders',
          operation: 'status_change',
          approverRole: 'Gestor',
          conditionDescription: 'Exigida para OTs de prioridade Crítica',
          requireJustification: true,
        },
        testDb
      );

      const instance = await approvalService.requestApproval(
        techSession,
        {
          workflowId: workflow.id,
          recordId: 'wo-999',
          recordTitle: 'OT-00099 — Parada de linha',
          requestNotes: 'Necessário liberar parada emergencial.',
        },
        testDb
      );

      expect(instance.status).toBe('Pendente');

      // Notificação enviada para o administrador/aprovador
      const adminNotifs = await notificationService.listForUser(adminSession.userId, testDb);
      expect(adminNotifs.length).toBeGreaterThanOrEqual(1);
      expect(adminNotifs[0]?.category).toBe('approval');

      // Técnico não tem permissão para aprovar
      await expect(
        approvalService.decideApproval(
          techSession,
          {
            instanceId: instance.id,
            decision: 'Aprovada',
            justification: 'Tentativa não autorizada',
          },
          testDb
        )
      ).rejects.toBeInstanceOf(PermissionError);

      // Justificativa curta é bloqueada
      await expect(
        approvalService.decideApproval(
          adminSession,
          {
            instanceId: instance.id,
            decision: 'Aprovada',
            justification: 'Ok',
          },
          testDb
        )
      ).rejects.toThrow(/justificativa/i);

      // Administrador aprova com justificativa válida
      const { instance: decided, decision } = await approvalService.decideApproval(
        adminSession,
        {
          instanceId: instance.id,
          decision: 'Aprovada',
          justification: 'Parada autorizada pela coordenação de manutenção.',
        },
        testDb
      );

      expect(decided.status).toBe('Aprovada');
      expect(decision.decision).toBe('Aprovada');

      // Solicitante recebe notificação da decisão e pode marcar como lida
      expect(await notificationService.countUnread(techSession.userId, testDb)).toBe(1);
      await notificationService.markAllAsRead(techSession.userId, testDb);
      expect(await notificationService.countUnread(techSession.userId, testDb)).toBe(0);
    });

    it('resolve conflito de sincronização com justificativa e bloqueia perfis não autorizados', async () => {
      const now = new Date().toISOString();
      const baseEq: Equipment = {
        id: 'eq-conflict-1',
        code: 'MQ-500',
        tag: 'TAG-500',
        name: 'Torno CNC Local',
        description: '',
        manufacturer: 'Romi',
        model: 'GL-240',
        serialNumber: 'SN-500',
        productionLine: 'Linha 1',
        sector: 'Usinagem',
        location: 'Galpão A',
        ipAddress: '10.0.0.50',
        operatingSystem: 'Fanuc',
        status: 'Ativo',
        createdAt: now,
        updatedAt: now,
        createdBy: adminSession.userId,
        updatedBy: adminSession.userId,
        version: 2,
        deletedAt: null,
        deletedBy: null,
        deviceId: 'dev-local',
        syncStatus: 'conflict',
        isDemo: false,
      };

      const serverEq: Equipment = {
        ...baseEq,
        name: 'Torno CNC Servidor',
        deviceId: 'dev-other',
        syncStatus: 'synced',
      };

      await testDb.equipment.put(baseEq);

      const conflict: SyncConflictRecord = {
        id: 'conflict-1',
        operationId: 'op-conflict-1',
        entity: 'equipment',
        recordId: baseEq.id,
        localVersion: 2,
        serverVersion: 2,
        localPayload: JSON.stringify(baseEq),
        serverPayload: JSON.stringify(serverEq),
        reason: 'Alteração concorrente em dois dispositivos',
        detectedAt: now,
        status: 'open',
      };
      await testDb.syncConflicts.put(conflict);

      // Técnico não pode resolver conflito
      await expect(
        resolveSyncConflict({
          session: techSession,
          conflictId: conflict.id,
          resolution: 'keep_server',
          justification: 'Tentativa sem permissão',
          database: testDb,
        })
      ).rejects.toBeInstanceOf(PermissionError);

      // Administrador resolve mantendo versão do servidor
      const resolved = await resolveSyncConflict({
        session: adminSession,
        conflictId: conflict.id,
        resolution: 'keep_server',
        justification: 'Dados do servidor refletem a placa revisada em campo.',
        database: testDb,
      });

      expect(resolved.status).toBe('resolved');
      expect(resolved.resolution).toBe('keep_server');

      const storedEq = await testDb.equipment.get(baseEq.id);
      expect(storedEq?.name).toBe('Torno CNC Servidor');
      expect(storedEq?.syncStatus).toBe('synced');

      const audits = await testDb.auditLogs.toArray();
      expect(
        audits.some(
          (a) =>
            a.recordId === baseEq.id &&
            a.justification?.includes('Resolução de conflito')
        )
      ).toBe(true);
    });
  });
});
