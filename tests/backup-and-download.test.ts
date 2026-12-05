import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IMSDatabase, getOrCreateSettings } from '../src/data/db';
import type { LocalSession, User } from '../src/domain/types';
import {
  BACKUP_FORMAT_ID,
  buildFullBackupPayload,
  importFullBackup,
  parseAndValidateBackupJson,
} from '../src/services/backupService';
import { EquipmentService } from '../src/services/EquipmentService';
import { sanitizeExportFileName, saveFileToDownloads } from '../src/services/fileDownloadService';

const adminSession: LocalSession = {
  userId: 'user-admin-backup',
  role: 'Administrador',
  fullName: 'Administrador Backup',
  employeeId: 'ADM-100',
  email: 'admin.backup@ims.local',
  createdAt: '2026-01-01T00:00:00.000Z',
  expiresAt: '2099-01-01T00:00:00.000Z',
};

const adminUserFixture: User = {
  id: 'user-admin-backup',
  fullName: 'Administrador Backup',
  employeeId: 'ADM-100',
  email: 'admin.backup@ims.local',
  department: 'Engenharia',
  jobTitle: 'Coordenador',
  role: 'Administrador',
  status: 'Ativo',
  passwordHash: 'deadbeef',
  passwordSalt: 'cafebabe',
  iterations: 210000,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  createdBy: 'user-admin-backup',
  updatedBy: 'user-admin-backup',
  version: 1,
  deletedAt: null,
  deletedBy: null,
  deviceId: 'dev-src',
  syncStatus: 'pending',
  isDemo: false,
};

describe('backupService — validation, export payload & atomic restore', () => {
  let sourceDb: IMSDatabase;
  let targetDb: IMSDatabase;

  beforeEach(() => {
    sourceDb = new IMSDatabase(`IMS_BackupSrc_${crypto.randomUUID()}`);
    targetDb = new IMSDatabase(`IMS_BackupDst_${crypto.randomUUID()}`);
  });

  afterEach(async () => {
    await sourceDb.delete();
    await targetDb.delete();
  });

  it('rejects invalid JSON and non-IMS JSON files with clear Portuguese errors', () => {
    expect(() => parseAndValidateBackupJson('not-json{')).toThrow(/não é um JSON válido/i);
    expect(() => parseAndValidateBackupJson(JSON.stringify({ hello: 'world' }))).toThrow(
      /não é um backup oficial do IMS/i,
    );
  });

  it('normalizes legacy equipment records without parentEquipmentId and computes accurate counts', () => {
    const raw = JSON.stringify({
      format: BACKUP_FORMAT_ID,
      backupVersion: 1,
      schemaVersion: 3,
      exportedAt: '2026-12-01T10:00:00.000Z',
      workOrderCounter: 5,
      data: {
        users: [adminUserFixture],
        equipment: [
          { id: 'eq-1', code: 'MQ-01', name: 'Prensa', deletedAt: null },
          { id: 'eq-2', code: 'MQ-01-SUB01', name: 'Motor', parentEquipmentId: 'eq-1', deletedAt: null },
        ],
      },
    });

    const parsed = parseAndValidateBackupJson(raw);
    expect(parsed.payload.data.equipment[0].parentEquipmentId).toBeNull();
    expect(parsed.payload.data.equipment[1].parentEquipmentId).toBe('eq-1');
    expect(parsed.summary.activeUsers).toBe(1);
    expect(parsed.summary.rootEquipment).toBe(1);
    expect(parsed.summary.subAssets).toBe(1);
    expect(parsed.summary.equipment).toBe(2);
    expect(parsed.summary.totalRecords).toBe(3);
  });

  it('performs full round-trip export and atomic replace restore into an empty DB (reinstall scenario)', async () => {
    await sourceDb.users.put(adminUserFixture);
    const srcSettings = await getOrCreateSettings(sourceDb);
    await sourceDb.settings.put({ ...srcSettings, workOrderCounter: 17 });

    const eqService = new EquipmentService(sourceDb);
    const parent = await eqService.create(adminSession, {
      code: 'PR-500',
      tag: '10000900',
      name: 'Prensa Hidráulica 500T',
      productionLine: 'Linha Estamparia',
      sector: 'Estamparia',
      location: 'Galpão 2',
      status: 'Ativo',
    });

    const sub1 = await eqService.create(adminSession, {
      parentEquipmentId: parent.id,
      code: 'PR-500-CLP01',
      tag: '10000901',
      name: 'CLP Principal Siemens',
      manufacturer: 'Siemens',
      model: 'S7-1500',
      ipAddress: '10.20.5.10',
      operatingSystem: 'TIA Portal v18',
      productionLine: parent.productionLine,
      sector: parent.sector,
      location: parent.location,
      status: 'Ativo',
    });

    const sub2 = await eqService.create(adminSession, {
      parentEquipmentId: parent.id,
      code: 'PR-500-INV01',
      tag: '10000902',
      name: 'Inversor Bomba Hidráulica',
      manufacturer: 'WEG',
      model: 'CFW500',
      ipAddress: '10.20.5.11',
      productionLine: parent.productionLine,
      sector: parent.sector,
      location: parent.location,
      status: 'Ativo',
    });

    const payload = await buildFullBackupPayload(adminSession, sourceDb);
    const serialized = JSON.stringify(payload);
    const parsed = parseAndValidateBackupJson(serialized);

    expect(parsed.summary.rootEquipment).toBe(1);
    expect(parsed.summary.subAssets).toBe(2);
    expect(parsed.summary.activeUsers).toBe(1);

    const restoreRes = await importFullBackup(
      parsed,
      { mode: 'replace', preserveCurrentSession: false },
      targetDb,
    );

    expect(restoreRes.mode).toBe('replace');
    expect(restoreRes.importedRecords).toBeGreaterThanOrEqual(4);

    const restoredUsers = await targetDb.users.toArray();
    expect(restoredUsers).toHaveLength(1);
    expect(restoredUsers[0].employeeId).toBe('ADM-100');

    const restoredEquipment = await targetDb.equipment.toArray();
    expect(restoredEquipment).toHaveLength(3);
    const restoredSub1 = restoredEquipment.find((e) => e.id === sub1.id);
    const restoredSub2 = restoredEquipment.find((e) => e.id === sub2.id);
    expect(restoredSub1?.parentEquipmentId).toBe(parent.id);
    expect(restoredSub1?.ipAddress).toBe('10.20.5.10');
    expect(restoredSub1?.operatingSystem).toBe('TIA Portal v18');
    expect(restoredSub2?.parentEquipmentId).toBe(parent.id);

    const targetSettings = await getOrCreateSettings(targetDb);
    expect(targetSettings.workOrderCounter).toBe(17);
  });

  it('merges records by version without overwriting newer local edits in merge mode', async () => {
    await sourceDb.users.put(adminUserFixture);
    const srcEqService = new EquipmentService(sourceDb);
    const eqA = await srcEqService.create(adminSession, {
      code: 'CNC-01',
      name: 'CNC Versão Antiga',
      status: 'Ativo',
    });
    const eqB = await srcEqService.create(adminSession, {
      code: 'CNC-02',
      name: 'CNC Somente no Backup',
      status: 'Ativo',
    });

    // Target has newer version of eqA
    await targetDb.users.put(adminUserFixture);
    await targetDb.equipment.put({
      ...eqA,
      name: 'CNC Versão Mais Recente Local',
      version: 5,
    });
    const dstSettings = await getOrCreateSettings(targetDb);
    await targetDb.settings.put({ ...dstSettings, workOrderCounter: 10 });

    const payload = await buildFullBackupPayload(adminSession, sourceDb);
    payload.workOrderCounter = 4;
    const bundle = parseAndValidateBackupJson(JSON.stringify(payload));

    await importFullBackup(bundle, { mode: 'merge', preserveCurrentSession: true }, targetDb);

    const mergedA = await targetDb.equipment.get(eqA.id);
    const mergedB = await targetDb.equipment.get(eqB.id);
    expect(mergedA?.name).toBe('CNC Versão Mais Recente Local');
    expect(mergedA?.version).toBe(5);
    expect(mergedB?.code).toBe('CNC-02');

    const finalSettings = await getOrCreateSettings(targetDb);
    expect(finalSettings.workOrderCounter).toBe(10);
  });

  it('blocks replace restore if backup contains zero users', async () => {
    const emptyBackup = parseAndValidateBackupJson(
      JSON.stringify({
        format: BACKUP_FORMAT_ID,
        backupVersion: 1,
        schemaVersion: 4,
        exportedAt: '2026-12-01T10:00:00.000Z',
        workOrderCounter: 0,
        data: {},
      }),
    );

    await expect(
      importFullBackup(emptyBackup, { mode: 'replace' }, targetDb),
    ).rejects.toThrow(/não possui nenhum usuário/i);
  });
});

describe('fileDownloadService — Downloads saving & filename sanitization', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sanitizes unsafe path characters from export filenames', () => {
    expect(sanitizeExportFileName('../relatorio:2026/01?.pdf')).toBe('_relatorio_2026_01_.pdf');
    expect(sanitizeExportFileName('   ims-backup-2026.json  ')).toBe('ims-backup-2026.json');
  });

  it('uses native Android MediaStore bridge when available in APK WebView', async () => {
    const saveSpy = vi
      .fn()
      .mockReturnValue(JSON.stringify({ ok: true, uri: 'content://downloads/123' }));
    vi.stubGlobal('window', { IMSAndroidDownloads: { saveToDownloads: saveSpy } });

    const blob = new Blob(['codigo;nome\nMQ-01;Prensa'], { type: 'text/csv;charset=utf-8' });
    const res = await saveFileToDownloads(blob, 'ims-equipamentos.csv', 'text/csv;charset=utf-8');

    expect(saveSpy).toHaveBeenCalledTimes(1);
    const [base64Arg, fileNameArg, mimeArg] = saveSpy.mock.calls[0];
    expect(typeof base64Arg).toBe('string');
    expect(atob(base64Arg)).toBe('codigo;nome\nMQ-01;Prensa');
    expect(fileNameArg).toBe('ims-equipamentos.csv');
    expect(mimeArg).toBe('text/csv;charset=utf-8');
    expect(res.platform).toBe('android-mediastore');
    expect(res.savedLocation).toContain('Downloads');
  });

  it('falls back cleanly to Web browser Downloads on desktop/mobile browsers', async () => {
    const clickSpy = vi.fn();
    const appendSpy = vi.fn();
    const setTimeoutSpy = vi.fn();
    const fakeLink = {
      href: '',
      download: '',
      rel: '',
      style: { display: '' },
      parentNode: null,
      click: clickSpy,
    };

    vi.stubGlobal('window', { setTimeout: setTimeoutSpy });
    vi.stubGlobal('document', {
      createElement: () => fakeLink,
      body: { appendChild: appendSpy },
    });
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-download');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const blob = new Blob(['%PDF-1.4 mock'], { type: 'application/pdf' });
    const res = await saveFileToDownloads(blob, 'ims-relatorio.pdf', 'application/pdf');

    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(appendSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(fakeLink.download).toBe('ims-relatorio.pdf');
    expect(revokeSpy).not.toHaveBeenCalled(); // Retained for 60s so downloads never abort prematurely
    expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 60_000);
    expect(res.platform).toBe('web-download');
    expect(res.savedLocation).toBe('pasta Downloads');
  });
});
