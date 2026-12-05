import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildActivitiesReportDataset,
  buildActivityDetailCsvDataset,
  buildAuditHistoryReportDataset,
  buildCsvContent,
  buildEquipmentReportDataset,
  buildWorkOrdersReportDataset,
  escapeCsvField,
  sanitizeCsvCell,
} from '../src/domain/reportFormatters';
import {
  exportActivityDetailCsv,
  exportActivityDetailPdf,
} from '../src/services/reportExportService';
import type { Activity, AuditLog, Equipment, Subactivity, WorkOrder } from '../src/domain/types';

function makeBaseEntity(id: string) {
  return {
    id,
    createdAt: '2026-01-10T10:00:00.000Z',
    updatedAt: '2026-01-15T14:30:00.000Z',
    createdBy: 'u-1',
    updatedBy: 'u-1',
    version: 1,
    deletedAt: null,
    deletedBy: null,
    deviceId: 'dev-test',
    syncStatus: 'pending' as const,
    isDemo: false,
  };
}

function makeEquipment(overrides: Partial<Equipment> = {}): Equipment {
  return {
    ...makeBaseEntity('eq-1'),
    parentEquipmentId: null,
    code: 'EQ-001',
    tag: '10000606',
    name: 'Prensa Hidráulica 01',
    description: 'Prensa principal da linha',
    manufacturer: 'Schuler',
    model: 'PH-400',
    serialNumber: 'SN-9988',
    sector: 'Estamparia',
    productionLine: 'Linha A',
    location: 'Galpão 1',
    status: 'Ativo',
    ipAddress: '10.10.20.15',
    operatingSystem: 'TIA Portal v17',
    ...overrides,
  };
}

function makeWorkOrder(overrides: Partial<WorkOrder> = {}): WorkOrder {
  return {
    ...makeBaseEntity('wo-1'),
    provisionalNumber: 'OT-2026-0001',
    number: null,
    title: 'Revisão elétrica painel CLP',
    description: 'Inspeção de bornes e fonte 24VDC',
    interventionType: 'Manutenção preventiva',
    priority: 'Alta',
    status: 'Em andamento',
    requesterId: 'u-1',
    responsibleId: 'u-1',
    openedAt: '2026-02-01T08:00:00.000Z',
    plannedStart: '2026-02-02',
    plannedEnd: '2026-02-10',
    actualEnd: null,
    ...overrides,
  };
}

function makeActivity(overrides: Partial<Activity> = {}): Activity {
  return {
    ...makeBaseEntity('act-1'),
    workOrderId: 'wo-1',
    title: 'Medir tensão de saída 24V',
    description: 'Checar ripple com multímetro',
    responsibleId: 'u-1',
    priority: 'Alta',
    status: 'Em andamento',
    progress: 50,
    plannedStart: '2026-02-02',
    plannedDeadline: '2026-02-05',
    actualStart: null,
    actualEnd: null,
    ...overrides,
  };
}

describe('reportFormatters — CSV sanitization & RFC 4180 formatting', () => {
  it('neutralizes spreadsheet formula injection prefixes (=, +, -, @, tab)', () => {
    expect(sanitizeCsvCell('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(sanitizeCsvCell('+cmd|/C calc')).toBe("'+cmd|/C calc");
    expect(sanitizeCsvCell('-2+3')).toBe("'-2+3");
    expect(sanitizeCsvCell('@HYPERLINK("http://evil")')).toBe("'@HYPERLINK(\"http://evil\")");
    expect(sanitizeCsvCell('\t1000')).toBe("'\t1000");
    expect(sanitizeCsvCell('10000606')).toBe('10000606');
    expect(sanitizeCsvCell(null)).toBe('');
    expect(sanitizeCsvCell(undefined)).toBe('');
  });

  it('escapes delimiters, quotes, newlines and leading/trailing spaces', () => {
    expect(escapeCsvField('Motor; Bomba', ';')).toBe('"Motor; Bomba"');
    expect(escapeCsvField('Motor, Bomba', ';')).toBe('Motor, Bomba');
    expect(escapeCsvField('Motor, Bomba', ',')).toBe('"Motor, Bomba"');
    expect(escapeCsvField('Tag "A1"', ';')).toBe('"Tag ""A1"""');
    expect(escapeCsvField('Linha 1\nLinha 2', ';')).toBe('"Linha 1\nLinha 2"');
    expect(escapeCsvField(' espaço ', ';')).toBe('" espaço "');
  });

  it('builds UTF-8 BOM CSV with semicolon delimiter for Excel PT-BR and supports comma', () => {
    const csvSemicolon = buildCsvContent(
      ['TAG', 'Descrição', 'Fórmula'],
      [['10000606', 'Prensa; Linha "A"', '=1+1']],
      { delimiter: ';', includeBom: true },
    );

    expect(csvSemicolon.startsWith('\uFEFF')).toBe(true);
    const lines = csvSemicolon.slice(1).split('\r\n');
    expect(lines).toEqual([
      'TAG;Descrição;Fórmula',
      '10000606;"Prensa; Linha ""A""";\'=1+1',
    ]);

    const csvComma = buildCsvContent(['A', 'B'], [['1,2', '3']], {
      delimiter: ',',
      includeBom: false,
    });
    expect(csvComma).toBe('A,B\r\n"1,2",3');
  });
});

describe('reportFormatters — IMS operational report datasets', () => {
  it('builds equipment report dataset with status KPIs and photo counts', () => {
    const list = [
      makeEquipment({ id: 'eq-1', status: 'Ativo', tag: '10000606' }),
      makeEquipment({ id: 'eq-2', status: 'Em manutenção', tag: '10000607', code: 'EQ-002' }),
      makeEquipment({ id: 'eq-3', status: 'Inativo', tag: '10000608', code: 'EQ-003' }),
    ];

    const dataset = buildEquipmentReportDataset(list, {
      photoCounts: { 'eq-1': 3, 'eq-2': 1 },
      appliedFilters: [{ label: 'Setor', value: 'Estamparia' }],
    });

    expect(dataset.title).toContain('Equipamentos');
    expect(dataset.headers).toContain('TAG (Code 128)');
    expect(dataset.rows).toHaveLength(3);
    expect(dataset.rows[0][1]).toBe('10000606');
    expect(dataset.rows[0][11]).toBe('3');
    expect(dataset.rows[2][11]).toBe('0');
    expect(dataset.summaryMetrics).toEqual([
      { label: 'Total', value: '3' },
      { label: 'Ativos', value: '1' },
      { label: 'Em manutenção', value: '1' },
      { label: 'Inativos', value: '1' },
    ]);
    expect(dataset.appliedFilters).toEqual([{ label: 'Setor', value: 'Estamparia' }]);
  });

  it('builds work orders report dataset with computed progress from non-deleted activities', () => {
    const wos = [
      makeWorkOrder({ id: 'wo-1', status: 'Em andamento', priority: 'Crítica' }),
      makeWorkOrder({
        id: 'wo-2',
        provisionalNumber: 'OT-2026-0002',
        status: 'Concluída',
        priority: 'Média',
      }),
    ];
    const acts = [
      makeActivity({ id: 'a1', workOrderId: 'wo-1', progress: 100, status: 'Concluída' }),
      makeActivity({ id: 'a2', workOrderId: 'wo-1', progress: 50, status: 'Em andamento' }),
      makeActivity({
        id: 'a3',
        workOrderId: 'wo-1',
        progress: 0,
        deletedAt: '2026-02-02T12:00:00.000Z',
      }),
    ];
    const users = new Map([['u-1', 'Carlos Silva']]);

    const dataset = buildWorkOrdersReportDataset(wos, acts, users);

    expect(dataset.rows).toHaveLength(2);
    expect(dataset.rows[0][5]).toBe('Carlos Silva');
    expect(dataset.rows[0][6]).toBe('75%');
    expect(dataset.rows[0][7]).toBe('2');
    expect(dataset.rows[1][6]).toBe('0%');
    expect(dataset.summaryMetrics).toEqual([
      { label: 'Total OTs', value: '2' },
      { label: 'Abertas', value: '0' },
      { label: 'Em andamento', value: '1' },
      { label: 'Concluídas', value: '1' },
      { label: 'Críticas', value: '1' },
    ]);
  });

  it('builds activities report dataset and flags overdue deadlines accurately', () => {
    const wo = makeWorkOrder({ id: 'wo-1', provisionalNumber: 'OT-2026-0001' });
    const acts = [
      makeActivity({ id: 'a1', status: 'Em andamento', plannedDeadline: '2026-02-05' }),
      makeActivity({ id: 'a2', status: 'Pendente', plannedDeadline: '2026-02-20' }),
      makeActivity({ id: 'a3', status: 'Concluída', progress: 100, plannedDeadline: '2026-02-01' }),
    ];
    const dataset = buildActivitiesReportDataset(
      acts,
      new Map([[wo.id, wo]]),
      new Map([['u-1', 'Ana Costa']]),
      new Map([['a1', '10000606']]),
      { now: new Date('2026-02-10T12:00:00.000Z') },
    );

    expect(dataset.rows[0][0]).toBe('OT-2026-0001');
    expect(dataset.rows[0][6]).toBe('10000606');
    expect(dataset.rows[0][8]).toBe('Atrasada');
    expect(dataset.rows[1][8]).toBe('No prazo');
    expect(dataset.rows[2][8]).toBe('Concluída');
    expect(dataset.summaryMetrics).toEqual([
      { label: 'Total', value: '3' },
      { label: 'Pendentes', value: '1' },
      { label: 'Em andamento', value: '1' },
      { label: 'Concluídas', value: '1' },
      { label: 'Atrasadas', value: '1' },
    ]);
  });

  it('builds audit history report dataset with localized entity and operation labels', () => {
    const logs: AuditLog[] = [
      {
        id: 'log-1',
        entity: 'equipment',
        recordId: 'eq-1',
        operation: 'create',
        userId: 'u-1',
        timestamp: '2026-02-01T10:00:00.000Z',
        before: null,
        after: '{}',
        justification: 'Cadastro inicial',
        origin: 'local',
        operationId: 'op-1',
      },
      {
        id: 'log-2',
        entity: 'workOrders',
        recordId: 'wo-1',
        operation: 'status_change',
        userId: 'u-2',
        timestamp: '2026-02-02T11:00:00.000Z',
        before: '{}',
        after: '{}',
        justification: null,
        origin: 'cloud',
        operationId: 'op-2',
      },
    ];

    const dataset = buildAuditHistoryReportDataset(logs, new Map([['u-1', 'Administrador']]));

    expect(dataset.rows).toHaveLength(2);
    expect(dataset.rows[0][1]).toBe('Equipamentos');
    expect(dataset.rows[0][2]).toBe('Criação');
    expect(dataset.rows[0][3]).toBe('Administrador');
    expect(dataset.rows[0][5]).toBe('Local');
    expect(dataset.rows[0][6]).toBe('Cadastro inicial');
    expect(dataset.rows[1][2]).toBe('Mudança de status');
    expect(dataset.rows[1][5]).toBe('Nuvem');
    expect(dataset.summaryMetrics).toEqual([
      { label: 'Eventos', value: '2' },
      { label: 'Criações', value: '1' },
      { label: 'Alterações', value: '0' },
      { label: 'Status', value: '1' },
      { label: 'Exclusões', value: '0' },
    ]);
  });

  it('enriches activities report dataset with optional subactivity summary and photo counts', () => {
    const wo = makeWorkOrder({ id: 'wo-1', provisionalNumber: 'OT-2026-0001' });
    const acts = [makeActivity({ id: 'a1', status: 'Em andamento', plannedDeadline: '2026-02-20' })];

    const dataset = buildActivitiesReportDataset(
      acts,
      new Map([[wo.id, wo]]),
      new Map([['u-1', 'Ana Costa']]),
      new Map([['a1', 'EQ-001 (10000606)']]),
      {
        subactivitySummaryByActivity: new Map([['a1', '1/2']]),
        photoCounts: { a1: 4 },
        appliedFilters: [{ label: 'OT', value: 'OT-2026-0001' }],
        now: new Date('2026-02-10T12:00:00.000Z'),
      },
    );

    expect(dataset.headers).toContain('Subatividades');
    expect(dataset.headers).toContain('Fotos');
    const subIdx = dataset.headers.indexOf('Subatividades');
    const photoIdx = dataset.headers.indexOf('Fotos');
    expect(dataset.rows[0][subIdx]).toBe('1/2');
    expect(dataset.rows[0][photoIdx]).toBe('4');
    expect(dataset.appliedFilters).toEqual([{ label: 'OT', value: 'OT-2026-0001' }]);
  });

  it('builds single activity detail CSV dataset with parent activity and subactivity rows', () => {
    const wo = makeWorkOrder({ id: 'wo-1', provisionalNumber: 'OT-2026-0009' });
    const eq = makeEquipment({ id: 'eq-1', code: 'MQ-001', tag: '10000606' });
    const act = makeActivity({
      id: 'act-9',
      workOrderId: wo.id,
      title: 'Calibrar sensor de segurança',
      description: 'Validar distância de atuação da cortina de luz',
      status: 'Em andamento',
      progress: 60,
      plannedDeadline: '2026-02-05',
    });
    const subactivities: Subactivity[] = [
      {
        ...makeBaseEntity('sub-1'),
        activityId: act.id,
        title: 'Conferir alinhamento óptico',
        description: 'Verificar LED verde',
        responsibleId: 'u-1',
        status: 'Concluída',
        progress: 100,
        plannedDeadline: '2026-02-04',
      },
      {
        ...makeBaseEntity('sub-2'),
        activityId: act.id,
        title: 'Testar intertravamento de parada',
        description: '',
        responsibleId: 'u-2',
        status: 'Pendente',
        progress: 20,
        plannedDeadline: '2026-02-05',
      },
    ];

    const dataset = buildActivityDetailCsvDataset({
      activity: act,
      workOrder: wo,
      linkedEquipment: [eq],
      subactivities,
      userNameMap: new Map([
        ['u-1', 'Carlos Silva'],
        ['u-2', 'Maria Souza'],
      ]),
      photoCount: 2,
      now: new Date('2026-02-10T12:00:00.000Z'),
    });

    expect(dataset.fileBaseName).toMatch(/^ims-atividade-OT-2026-0009-/);
    expect(dataset.rows).toHaveLength(3);
    expect(dataset.rows[0][0]).toBe('Atividade');
    expect(dataset.rows[0][1]).toBe('OT-2026-0009');
    expect(dataset.rows[0][2]).toBe('Calibrar sensor de segurança');
    expect(dataset.rows[0][8]).toBe('MQ-001 (10000606)');
    expect(dataset.rows[0][11]).toBe('Atrasada');
    expect(dataset.rows[0][14]).toBe('2');
    expect(dataset.rows[1][0]).toBe('Subatividade');
    expect(dataset.rows[1][2]).toBe('Conferir alinhamento óptico');
    expect(dataset.rows[1][11]).toBe('Concluída');
    expect(dataset.rows[2][0]).toBe('Subatividade');
    expect(dataset.rows[2][7]).toBe('Maria Souza');
  });
});

describe('reportExportService — Activity PDF & CSV saved to Downloads', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('saves activity detail CSV and PDF directly to Downloads via Android MediaStore bridge', async () => {
    const savedCalls: Array<{ base64: string; fileName: string; mimeType: string }> = [];
    vi.stubGlobal('window', {
      IMSAndroidDownloads: {
        saveToDownloads: (base64: string, fileName: string, mimeType: string) => {
          savedCalls.push({ base64, fileName, mimeType });
          return JSON.stringify({ ok: true, uri: `content://downloads/${fileName}` });
        },
      },
    });

    const wo = makeWorkOrder({ id: 'wo-1', provisionalNumber: 'OT-2026-0042' });
    const eq = makeEquipment({ id: 'eq-1', code: 'MQ-042', tag: '10000606' });
    const act = makeActivity({
      id: 'act-42',
      workOrderId: wo.id,
      title: 'Inspeção térmica do inversor',
      description: 'Medir temperatura dos bornes sob carga nominal',
    });
    const sub: Subactivity = {
      ...makeBaseEntity('sub-42'),
      activityId: act.id,
      title: 'Registrar termografia do barramento',
      description: 'Limite máximo 65°C',
      responsibleId: 'u-1',
      status: 'Concluída',
      progress: 100,
      plannedDeadline: '2026-02-05',
    };
    const userNameMap = new Map([['u-1', 'Eng. Roberto']]);

    const csvResult = await exportActivityDetailCsv({
      activity: act,
      workOrder: wo,
      linkedEquipment: [eq],
      subactivities: [sub],
      userNameMap,
      photoCount: 1,
    });

    expect(csvResult.fileName).toMatch(/^ims-atividade-OT-2026-0042-.*\.csv$/);
    expect(csvResult.rowCount).toBe(2);
    expect(csvResult.savedLocation).toBe('pasta Downloads do Android');

    const pdfResult = await exportActivityDetailPdf(
      {
        activity: act,
        workOrder: wo,
        linkedEquipment: [eq],
        subactivities: [sub],
        attachments: [],
        auditHistory: [],
        userNameMap,
      },
      { emittedBy: 'Eng. Roberto', role: 'Administrador' },
    );

    expect(pdfResult.fileName).toMatch(/^ims-atividade-OT-2026-0042-.*\.pdf$/);
    expect(pdfResult.savedLocation).toBe('pasta Downloads do Android');

    expect(savedCalls).toHaveLength(2);
    expect(savedCalls[0].mimeType).toContain('text/csv');
    const decodedCsv = Buffer.from(savedCalls[0].base64, 'base64').toString('utf-8');
    expect(decodedCsv.startsWith('\uFEFF')).toBe(true);
    expect(decodedCsv).toContain('Inspeção térmica do inversor');
    expect(decodedCsv).toContain('Registrar termografia do barramento');

    expect(savedCalls[1].mimeType).toBe('application/pdf');
    const decodedPdfHeader = Buffer.from(savedCalls[1].base64, 'base64')
      .subarray(0, 5)
      .toString('ascii');
    expect(decodedPdfHeader).toBe('%PDF-');
  });
});
