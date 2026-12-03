import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IMSDatabase } from '../src/data/db';
import {
  matchEquipmentFromOcrText,
  normalizeOcrKey,
  parseEquipmentOcrText,
} from '../src/domain/ocrParser';
import { PermissionError } from '../src/domain/permissions';
import type { Equipment, LocalSession } from '../src/domain/types';
import { ActivityService } from '../src/services/ActivityService';
import { AttachmentService } from '../src/services/AttachmentService';
import { LocalAuthProvider } from '../src/services/AuthProvider';
import { EquipmentService } from '../src/services/EquipmentService';
import { WorkOrderService } from '../src/services/WorkOrderService';

const SAMPLE_JPEG_DATA_URL =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';

function makeEquipmentStub(overrides: Partial<Equipment>): Equipment {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    code: 'MQ-001',
    tag: 'TAG-MQ001',
    name: 'Máquina CNC Usinagem 01',
    description: '',
    manufacturer: 'Romi Industrial',
    model: 'D-800',
    serialNumber: 'SN-DEMO-001',
    productionLine: 'Linha A',
    sector: 'Usinagem',
    location: 'Galpão 1',
    ipAddress: '10.20.1.11',
    operatingSystem: 'SINUMERIK',
    status: 'Ativo',
    createdAt: now,
    updatedAt: now,
    createdBy: 'u1',
    updatedBy: 'u1',
    version: 1,
    deletedAt: null,
    deletedBy: null,
    deviceId: 'd1',
    syncStatus: 'pending',
    isDemo: false,
    ...overrides,
  };
}

describe('IMS — Parser OCR de equipamentos e serviço de fotos/anexos', () => {
  describe('Parser e correspondência OCR (funções puras)', () => {
    it('extrai campos estruturados de uma placa industrial rotulada', () => {
      const raw = `
        EQUIPAMENTO: Centro de Usinagem CNC
        CÓDIGO: MQ-001
        TAG: TAG-MQ001
        FABRICANTE: Romi Industrial
        MODELO: D-800
        S/N: SN-DEMO-001
        IP: 10.20.1.11
      `;

      const parsed = parseEquipmentOcrText(raw);
      expect(parsed.code).toBe('MQ-001');
      expect(parsed.tag).toBe('TAG-MQ001');
      expect(parsed.manufacturer).toBe('Romi Industrial');
      expect(parsed.model).toBe('D-800');
      expect(parsed.serialNumber).toBe('SN-DEMO-001');
      expect(parsed.ipAddress).toBe('10.20.1.11');
      expect(parsed.name).toBe('Centro de Usinagem CNC');
    });

    it('extrai padrões industriais sem rótulos e infere código a partir da TAG', () => {
      const parsedUnlabeled = parseEquipmentOcrText(
        'ABB IRB-6700\nMQ-002\nTAG-MQ002\nSN-DEMO-002\n10.20.1.12'
      );
      expect(parsedUnlabeled.code).toBe('MQ-002');
      expect(parsedUnlabeled.tag).toBe('TAG-MQ002');
      expect(parsedUnlabeled.manufacturer).toBe('ABB');
      expect(parsedUnlabeled.model).toBe('IRB-6700');
      expect(parsedUnlabeled.serialNumber).toBe('SN-DEMO-002');
      expect(parsedUnlabeled.ipAddress).toBe('10.20.1.12');

      const inferred = parseEquipmentOcrText('ETIQUETA DE PATRIMÔNIO\nTAG-MQ004\nSIEMENS');
      expect(inferred.tag).toBe('TAG-MQ004');
      expect(inferred.code).toBe('MQ-004');
      expect(inferred.manufacturer).toBe('Siemens');
    });

    it('identifica equipamentos por código, TAG, série, IP e tolera confusões comuns de OCR (O/0, I/1)', () => {
      const eq1 = makeEquipmentStub({
        code: 'MQ-001',
        tag: 'TAG-MQ001',
        serialNumber: 'SN-DEMO-001',
        ipAddress: '10.20.1.11',
      });
      const eq2 = makeEquipmentStub({
        code: 'MQ-002',
        tag: 'TAG-MQ002',
        manufacturer: 'ABB Robotics',
        model: 'IRB-6700',
        serialNumber: 'SN-DEMO-002',
        ipAddress: '10.20.1.12',
      });
      const eqDeleted = makeEquipmentStub({
        code: 'MQ-999',
        tag: 'TAG-MQ999',
        deletedAt: new Date().toISOString(),
      });

      const list = [eq1, eq2, eqDeleted];

      // Código exato
      const byCode = matchEquipmentFromOcrText('PLACA MQ-001 ROMI', list);
      expect(byCode[0]?.equipment.id).toBe(eq1.id);
      expect(byCode[0]?.score).toBe(100);

      // Tolerância OCR: O no lugar de 0 e I no lugar de 1
      expect(normalizeOcrKey('MQ-OOI')).toBe(normalizeOcrKey('MQ-001'));
      const byNoisyOcr = matchEquipmentFromOcrText('ATIVO MQ-OOI SETOR USINAGEM', list);
      expect(byNoisyOcr[0]?.equipment.id).toBe(eq1.id);
      expect(byNoisyOcr[0]?.score).toBeGreaterThanOrEqual(80);

      // Série e IP
      const bySerial = matchEquipmentFromOcrText('S/N: SN-DEMO-002', list);
      expect(bySerial[0]?.equipment.id).toBe(eq2.id);
      expect(bySerial[0]?.score).toBe(92);

      const byIp = matchEquipmentFromOcrText('REDE INDUSTRIAL 10.20.1.12', list);
      expect(byIp[0]?.equipment.id).toBe(eq2.id);
      expect(byIp[0]?.score).toBe(88);

      // Equipamento excluído não aparece
      expect(matchEquipmentFromOcrText('MQ-999', list)).toHaveLength(0);
      expect(matchEquipmentFromOcrText('   ', list)).toHaveLength(0);
    });
  });

  describe('AttachmentService — Persistência offline, auditoria sanitizada, RBAC e cascata', () => {
    let testDb: IMSDatabase;
    let auth: LocalAuthProvider;
    let eqService: EquipmentService;
    let woService: WorkOrderService;
    let actService: ActivityService;
    let attService: AttachmentService;
    let adminSession: LocalSession;

    beforeEach(async () => {
      testDb = new IMSDatabase(`IMS_Media_Test_${crypto.randomUUID()}`);
      await testDb.open();
      auth = new LocalAuthProvider(testDb);
      eqService = new EquipmentService(testDb);
      woService = new WorkOrderService(testDb);
      actService = new ActivityService(testDb);
      attService = new AttachmentService(testDb);

      adminSession = await auth.setupFirstAdmin({
        fullName: 'Admin Mídia',
        employeeId: 'ADM-M01',
        email: 'midia@ims.local',
        department: 'Manutenção',
        jobTitle: 'Administrador',
        password: 'SenhaForte123!',
        confirmPassword: 'SenhaForte123!',
      });
    });

    afterEach(async () => {
      await testDb.delete();
    });

    it('salva foto OCR no equipamento e sanitiza base64 na auditoria e na fila local', async () => {
      const eq = await eqService.create(adminSession, {
        code: 'MQ-001',
        tag: 'TAG-MQ001',
        name: 'Torno CNC',
        status: 'Ativo',
      });

      const saved = await attService.create(adminSession, {
        entityType: 'equipment',
        recordId: eq.id,
        category: 'equipment_ocr',
        caption: 'Placa frontal',
        fileName: 'placa-mq001.jpg',
        mimeType: 'image/jpeg',
        width: 800,
        height: 600,
        sizeBytes: 42_000,
        dataUrl: SAMPLE_JPEG_DATA_URL,
        thumbnailUrl: SAMPLE_JPEG_DATA_URL,
        ocrText: 'MQ-001\nTAG-MQ001',
        ocrConfidence: 91,
      });

      const listed = await attService.listByRecord(adminSession, 'equipment', eq.id);
      expect(listed).toHaveLength(1);
      expect(listed[0]?.dataUrl).toBe(SAMPLE_JPEG_DATA_URL);
      expect(listed[0]?.ocrText).toBe('MQ-001\nTAG-MQ001');

      const counts = await attService.getCountsByEntityType(adminSession, 'equipment');
      expect(counts[eq.id]).toBe(1);

      // Auditoria e syncQueue existem com mesmo operationId, mas sem duplicar base64 pesado
      const audit = (await testDb.auditLogs.toArray()).find((a) => a.recordId === saved.id);
      const queue = (await testDb.syncQueue.toArray()).find((q) => q.recordId === saved.id);
      expect(audit).toBeDefined();
      expect(queue).toBeDefined();
      expect(audit?.operationId).toBe(queue?.operationId);
      expect(audit?.after ?? '').not.toContain('data:image/jpeg;base64');
      expect(audit?.after ?? '').toContain('"hasImageData":true');
      expect(queue?.payload ?? '').not.toContain('data:image/jpeg;base64');
    });

    it('permite fotos de atividade (Antes/Depois), edição de legenda, exclusão lógica e bloqueia perfis somente leitura', async () => {
      const wo = await woService.create(adminSession, {
        title: 'OT Fotos',
        interventionType: 'Manutenção preventiva',
        priority: 'Alta',
        requesterId: adminSession.userId,
        responsibleId: adminSession.userId,
      });
      const act = await actService.create(adminSession, {
        workOrderId: wo.id,
        title: 'Inspeção de painel',
        responsibleId: adminSession.userId,
        priority: 'Alta',
      });

      // Técnico pode anexar fotos
      const techSession: LocalSession = { ...adminSession, role: 'Técnico' };
      const created = await attService.createBatch(techSession, [
        {
          entityType: 'activities',
          recordId: act.id,
          category: 'activity_before',
          caption: 'Antes da limpeza',
          fileName: 'antes.jpg',
          mimeType: 'image/jpeg',
          width: 640,
          height: 480,
          sizeBytes: 18_500,
          dataUrl: SAMPLE_JPEG_DATA_URL,
          thumbnailUrl: SAMPLE_JPEG_DATA_URL,
        },
        {
          entityType: 'activities',
          recordId: act.id,
          category: 'activity_after',
          caption: 'Depois da revisão',
          fileName: 'depois.jpg',
          mimeType: 'image/jpeg',
          width: 640,
          height: 480,
          sizeBytes: 19_200,
          dataUrl: SAMPLE_JPEG_DATA_URL,
          thumbnailUrl: SAMPLE_JPEG_DATA_URL,
        },
      ]);
      expect(created).toHaveLength(2);

      // Perfil Consulta não pode criar, editar legenda nem excluir foto
      const viewerSession: LocalSession = { ...adminSession, role: 'Consulta' };
      expect(await attService.listByRecord(viewerSession, 'activities', act.id)).toHaveLength(2);
      await expect(
        attService.create(viewerSession, {
          entityType: 'activities',
          recordId: act.id,
          category: 'activity_evidence',
          fileName: 'blocked.jpg',
          mimeType: 'image/jpeg',
          width: 100,
          height: 100,
          sizeBytes: 1000,
          dataUrl: SAMPLE_JPEG_DATA_URL,
          thumbnailUrl: SAMPLE_JPEG_DATA_URL,
        })
      ).rejects.toThrow(PermissionError);

      await expect(
        attService.updateCaption(viewerSession, created[0].id, 'Tentativa bloqueada')
      ).rejects.toThrow(PermissionError);

      // Edição de legenda e exclusão lógica pelo Técnico
      const renamed = await attService.updateCaption(
        techSession,
        created[0].id,
        'Antes da limpeza técnica'
      );
      expect(renamed.caption).toBe('Antes da limpeza técnica');
      expect(renamed.version).toBe(2);

      await attService.softDelete(techSession, created[1].id, 'Foto duplicada fora de foco');
      const remaining = await attService.listByRecord(adminSession, 'activities', act.id);
      expect(remaining).toHaveLength(1);
    });

    it('exclui fotos em cascata na mesma transação ao excluir equipamento, atividade ou OT', async () => {
      const eq = await eqService.create(adminSession, {
        code: 'MQ-CASC',
        name: 'Prensa Cascata',
        status: 'Ativo',
      });
      await attService.create(adminSession, {
        entityType: 'equipment',
        recordId: eq.id,
        category: 'equipment_photo',
        fileName: 'eq.jpg',
        mimeType: 'image/jpeg',
        width: 300,
        height: 200,
        sizeBytes: 5000,
        dataUrl: SAMPLE_JPEG_DATA_URL,
        thumbnailUrl: SAMPLE_JPEG_DATA_URL,
      });

      const wo = await woService.create(adminSession, {
        title: 'OT Cascata Fotos',
        interventionType: 'Inspeção técnica',
        priority: 'Média',
        requesterId: adminSession.userId,
        responsibleId: adminSession.userId,
      });
      const act = await actService.create(adminSession, {
        workOrderId: wo.id,
        title: 'Atividade com foto',
        responsibleId: adminSession.userId,
        priority: 'Média',
      });
      await attService.create(adminSession, {
        entityType: 'activities',
        recordId: act.id,
        category: 'activity_during',
        fileName: 'act.jpg',
        mimeType: 'image/jpeg',
        width: 300,
        height: 200,
        sizeBytes: 5000,
        dataUrl: SAMPLE_JPEG_DATA_URL,
        thumbnailUrl: SAMPLE_JPEG_DATA_URL,
      });

      await eqService.softDelete(adminSession, eq.id, 'Equipamento desativado permanentemente');
      expect(await attService.listByRecord(adminSession, 'equipment', eq.id)).toHaveLength(0);

      await woService.softDelete(adminSession, wo.id, 'Cancelamento completo da OT');
      expect(await attService.listByRecord(adminSession, 'activities', act.id)).toHaveLength(0);
    });
  });
});
