import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IMSDatabase } from '../src/data/db';
import {
  countDirectSubAssets,
  getAvailableParentCandidates,
  getEquipmentAncestors,
  getLinkableSubAssetCandidates,
  wouldCreateEquipmentCycle,
} from '../src/domain/equipmentHierarchy';
import { buildEquipmentReportDataset } from '../src/domain/reportFormatters';
import type { Equipment, LocalSession } from '../src/domain/types';
import { EquipmentService } from '../src/services/EquipmentService';

const adminSession: LocalSession = {
  userId: 'user-admin-1',
  role: 'Administrador',
  fullName: 'Administrador Teste',
  employeeId: 'ADM-001',
  email: 'admin@ims.local',
  createdAt: '2026-01-01T00:00:00.000Z',
  expiresAt: '2099-01-01T00:00:00.000Z',
};

function makeEqFixture(id: string, code: string, parentEquipmentId: string | null = null): Equipment {
  return {
    id,
    parentEquipmentId,
    code,
    tag: `TAG-${code}`,
    name: `Equipamento ${code}`,
    description: '',
    manufacturer: '',
    model: '',
    serialNumber: '',
    productionLine: 'Linha A',
    sector: 'Usinagem',
    location: 'Galpão 1',
    ipAddress: '',
    operatingSystem: '',
    status: 'Ativo',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    createdBy: 'u1',
    updatedBy: 'u1',
    version: 1,
    deletedAt: null,
    deletedBy: null,
    deviceId: 'dev-1',
    syncStatus: 'pending',
    isDemo: false,
  };
}

describe('equipmentHierarchy — pure graph rules', () => {
  it('detects self-reference and multi-level cycles and builds ancestor breadcrumbs', () => {
    const root = makeEqFixture('root', 'MQ-001', null);
    const child = makeEqFixture('child', 'MQ-001-MOT', 'root');
    const grandChild = makeEqFixture('grand', 'MQ-001-ENC', 'child');
    const standalone = makeEqFixture('other', 'MQ-002', null);
    const all = [root, child, grandChild, standalone];

    expect(wouldCreateEquipmentCycle('root', 'root', all)).toBe(true);
    expect(wouldCreateEquipmentCycle('root', 'child', all)).toBe(true);
    expect(wouldCreateEquipmentCycle('root', 'grand', all)).toBe(true);
    expect(wouldCreateEquipmentCycle('root', 'other', all)).toBe(false);
    expect(wouldCreateEquipmentCycle('child', 'other', all)).toBe(false);

    const ancestors = getEquipmentAncestors('grand', all);
    expect(ancestors.map((e) => e.id)).toEqual(['root', 'child']);

    const counts = countDirectSubAssets(all);
    expect(counts.get('root')).toBe(1);
    expect(counts.get('child')).toBe(1);
    expect(counts.get('other')).toBeUndefined();

    const parentCandidatesForRoot = getAvailableParentCandidates('root', all);
    expect(parentCandidatesForRoot.map((e) => e.id)).toEqual(['other']);

    const linkableUnderChild = getLinkableSubAssetCandidates('child', all);
    expect(linkableUnderChild.map((e) => e.id)).toEqual(['other']);
  });
});

describe('EquipmentService — sub-asset CRUD, linking, unlinking and softDelete safety', () => {
  let testDb: IMSDatabase;
  let service: EquipmentService;

  beforeEach(() => {
    testDb = new IMSDatabase(`IMS_SubAssets_Test_${crypto.randomUUID()}`);
    service = new EquipmentService(testDb);
  });

  afterEach(async () => {
    await testDb.delete();
  });

  it('creates sub-assets under a parent, links/unlinks existing assets, prevents cycles, and promotes children on parent delete', async () => {
    const parent = await service.create(adminSession, {
      code: 'MQ-100',
      tag: '1000100',
      name: 'Centro de Usinagem Principal',
      productionLine: 'Linha A',
      sector: 'Usinagem',
      location: 'Galpão 1',
      status: 'Ativo',
    });

    const motor = await service.create(adminSession, {
      parentEquipmentId: parent.id,
      code: 'MQ-100-MOT01',
      tag: '1000101',
      name: 'Motor Principal Spindle 15kW',
      manufacturer: 'WEG',
      model: 'W22 IR3',
      productionLine: parent.productionLine,
      sector: parent.sector,
      location: parent.location,
      status: 'Ativo',
    });

    const inverter = await service.create(adminSession, {
      code: 'INV-200',
      tag: '1000200',
      name: 'Inversor de Frequência CFW11',
      status: 'Ativo',
    });

    // Link existing inverter as sub-asset of motor (2nd level hierarchy)
    await service.linkSubAsset(adminSession, motor.id, inverter.id);

    // Cycle protection: parent cannot become sub-asset of its own descendant (inverter)
    await expect(service.linkSubAsset(adminSession, inverter.id, parent.id)).rejects.toThrow(
      /circular/i,
    );

    // Detail returns parent, ancestors, and direct sub-assets
    const parentDetail = await service.getDetail(adminSession, parent.id);
    expect(parentDetail?.subAssets.map((s) => s.code)).toEqual(['MQ-100-MOT01']);

    const inverterDetail = await service.getDetail(adminSession, inverter.id);
    expect(inverterDetail?.parentEquipment?.id).toBe(motor.id);
    expect(inverterDetail?.ancestors.map((a) => a.code)).toEqual(['MQ-100', 'MQ-100-MOT01']);

    // Report dataset includes parent code/name
    const allList = await service.listActive(adminSession);
    const dataset = buildEquipmentReportDataset(allList, { allEquipment: allList });
    const motorRow = dataset.rows.find((r) => r[0] === 'MQ-100-MOT01');
    expect(motorRow?.[13]).toBe('MQ-100 — Centro de Usinagem Principal');

    // Unlink inverter -> becomes top-level asset
    await service.unlinkSubAsset(adminSession, inverter.id);
    const unlinked = await service.getById(adminSession, inverter.id);
    expect(unlinked?.parentEquipmentId).toBeNull();

    // Soft-deleting parent promotes direct sub-asset (motor) to top-level instead of deleting/orphaning it
    const delResult = await service.softDelete(
      adminSession,
      parent.id,
      'Desativação do equipamento principal para substituição',
    );
    expect(delResult.unlinkedSubAssetsCount).toBe(1);

    const motorAfterDelete = await service.getById(adminSession, motor.id);
    expect(motorAfterDelete).toBeDefined();
    expect(motorAfterDelete?.parentEquipmentId).toBeNull();
  });
});
