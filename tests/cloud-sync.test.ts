import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IMSDatabase } from '../src/data/db';
import type { Equipment, LocalSession } from '../src/domain/types';
import { LocalAuthProvider } from '../src/services/AuthProvider';
import { EquipmentService } from '../src/services/EquipmentService';
import {
  collectLocalSyncPayload,
  mergeRemoteSnapshotLocally,
  selectRecordsToUpsertLocally,
  type SyncSnapshotDTO,
} from '../src/sync/cloudSyncClient';

function makeEquipment(overrides: Partial<Equipment>): Equipment {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    code: 'MQ-010',
    tag: 'TAG-MQ010',
    name: 'Prensa Hidráulica',
    description: '',
    manufacturer: 'Schuler',
    model: 'PH-400',
    serialNumber: 'SN-010',
    productionLine: 'Linha B',
    sector: 'Estamparia',
    location: 'Galpão 2',
    ipAddress: '10.20.2.10',
    operatingSystem: 'PLC S7-1500',
    status: 'Ativo',
    createdAt: now,
    updatedAt: now,
    createdBy: 'u1',
    updatedBy: 'u1',
    version: 1,
    deletedAt: null,
    deletedBy: null,
    deviceId: 'dev-1',
    syncStatus: 'synced',
    isDemo: false,
    ...overrides,
  };
}

function emptySnapshot(): SyncSnapshotDTO {
  return {
    users: [],
    equipment: [],
    workOrders: [],
    activities: [],
    subactivities: [],
    activityEquipment: [],
    attachments: [],
    auditLogs: [],
  };
}

describe('IMS — Sincronização em nuvem (Cloud SQL ↔ IndexedDB)', () => {
  describe('selectRecordsToUpsertLocally (regras puras de resolução de versão)', () => {
    it('insere registros ausentes e atualiza apenas versões remotas mais recentes', () => {
      const localA = makeEquipment({ id: 'eq-a', version: 2, name: 'Local v2' });
      const localB = makeEquipment({ id: 'eq-b', version: 3, name: 'Local v3' });

      const remoteA = makeEquipment({ id: 'eq-a', version: 4, name: 'Remoto v4' });
      const remoteB = makeEquipment({ id: 'eq-b', version: 2, name: 'Remoto antigo v2' });
      const remoteC = makeEquipment({ id: 'eq-c', version: 1, name: 'Novo remoto v1' });

      const selected = selectRecordsToUpsertLocally(
        [localA, localB],
        [remoteA, remoteB, remoteC],
        new Set<string>()
      );

      expect(selected.map((r) => r.id)).toEqual(['eq-a', 'eq-c']);
      expect(selected[0]?.name).toBe('Remoto v4');
    });

    it('nunca sobrescreve registros com edição pendente na fila local', () => {
      const localEdited = makeEquipment({ id: 'eq-pending', version: 2, name: 'Edição offline' });
      const remoteNewer = makeEquipment({ id: 'eq-pending', version: 5, name: 'Remoto v5' });

      const selected = selectRecordsToUpsertLocally(
        [localEdited],
        [remoteNewer],
        new Set<string>(['eq-pending'])
      );

      expect(selected).toHaveLength(0);
    });
  });

  describe('collectLocalSyncPayload e mergeRemoteSnapshotLocally (IndexedDB)', () => {
    let testDb: IMSDatabase;
    let auth: LocalAuthProvider;
    let eqService: EquipmentService;
    let adminSession: LocalSession;

    beforeEach(async () => {
      testDb = new IMSDatabase(`IMS_CloudSync_Test_${crypto.randomUUID()}`);
      await testDb.open();
      auth = new LocalAuthProvider(testDb);
      eqService = new EquipmentService(testDb);

      adminSession = await auth.setupFirstAdmin({
        fullName: 'Admin Cloud',
        employeeId: 'ADM-C01',
        email: 'cloud@ims.local',
        department: 'Engenharia',
        jobTitle: 'Administrador',
        password: 'SenhaForte123!',
        confirmPassword: 'SenhaForte123!',
      });
    });

    afterEach(async () => {
      await testDb.delete();
    });

    it('coleta payload local removendo syncStatus interno e mescla registros remotos sem duplicar auditoria', async () => {
      const createdEq = await eqService.create(adminSession, {
        code: 'MQ-100',
        tag: 'TAG-MQ100',
        name: 'Injetora 100',
        status: 'Ativo',
      });

      const payload = await collectLocalSyncPayload(testDb);
      expect(payload.users).toHaveLength(1);
      expect(payload.equipment).toHaveLength(1);
      expect('syncStatus' in payload.equipment[0]).toBe(false);

      // Simula que a fila local do equipamento MQ-100 ainda tem operação pendente
      const pendingOps = await testDb.syncQueue.toArray();
      expect(pendingOps.some((op) => op.recordId === createdEq.id)).toBe(true);

      const remoteEqNew = makeEquipment({
        id: 'eq-remote-200',
        code: 'MQ-200',
        tag: 'TAG-MQ200',
        name: 'Compressor Parafuso Remoto',
        version: 1,
      });
      const remoteEqConflicting = makeEquipment({
        ...createdEq,
        name: 'Nome Remoto Conflitante',
        version: 99,
      });

      const { syncStatus: _s1, ...remoteNewDto } = remoteEqNew;
      const { syncStatus: _s2, ...remoteConflictDto } = remoteEqConflicting;

      const snapshot: SyncSnapshotDTO = {
        ...emptySnapshot(),
        equipment: [remoteNewDto, remoteConflictDto],
        auditLogs: [
          {
            id: 'audit-remote-1',
            userId: adminSession.userId,
            timestamp: new Date().toISOString(),
            entity: 'equipment',
            recordId: remoteEqNew.id,
            operation: 'create',
            before: null,
            after: '{"code":"MQ-200"}',
            justification: null,
            origin: 'local',
            operationId: 'op-remote-1',
          },
        ],
      };

      const merged = await mergeRemoteSnapshotLocally(snapshot, testDb);
      // Deve mesclar o equipamento novo + 1 log de auditoria, protegendo o equipamento pendente local
      expect(merged).toBe(2);

      const localProtected = await testDb.equipment.get(createdEq.id);
      expect(localProtected?.name).toBe('Injetora 100');

      const localInserted = await testDb.equipment.get('eq-remote-200');
      expect(localInserted?.code).toBe('MQ-200');
      expect(localInserted?.syncStatus).toBe('synced');

      // Reaplicar mesmo snapshot não duplica registros nem logs de auditoria
      const mergedAgain = await mergeRemoteSnapshotLocally(snapshot, testDb);
      expect(mergedAgain).toBe(0);
    });
  });
});
