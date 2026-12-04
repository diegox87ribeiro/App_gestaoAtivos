import { describe, expect, it } from 'vitest';
import {
  encodeCode128,
  matchEquipmentFromBarcode,
  normalizeBarcodeValue,
} from '../src/domain/code128';
import { decodeCode128FromLuminance } from '../src/services/barcodeService';
import type { Equipment } from '../src/domain/types';

function makeEquipment(overrides: Partial<Equipment>): Equipment {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    code: 'EQ-001',
    tag: '10000606',
    name: 'Equipamento Teste',
    description: '',
    manufacturer: '',
    model: '',
    serialNumber: '',
    productionLine: 'Linha 1',
    sector: 'Montagem',
    location: 'Galpão A',
    ipAddress: '',
    operatingSystem: '',
    status: 'Ativo',
    isDemo: false,
    version: 1,
    createdAt: now,
    updatedAt: now,
    createdBy: 'u1',
    updatedBy: 'u1',
    deletedAt: null,
    deletedBy: null,
    deviceId: 'test-device',
    syncStatus: 'pending',
    ...overrides,
  };
}

function renderCode128ToGrayscale(
  value: string,
  modulePx = 3,
  height = 80,
): { data: Uint8ClampedArray; width: number; height: number } {
  const encoded = encodeCode128(value, 12);
  if (!encoded) throw new Error(`Failed to encode ${value}`);

  const width = encoded.totalModules * modulePx;
  const data = new Uint8ClampedArray(width * height);
  data.fill(255);

  const barTop = Math.floor(height * 0.15);
  const barBottom = Math.floor(height * 0.85);

  for (let y = barTop; y < barBottom; y += 1) {
    const rowOffset = y * width;
    for (let m = 0; m < encoded.totalModules; m += 1) {
      if (encoded.modules[m] === 1) {
        const startX = m * modulePx;
        for (let dx = 0; dx < modulePx; dx += 1) {
          data[rowOffset + startX + dx] = 10;
        }
      }
    }
  }

  return { data, width, height };
}

function rotate90CW(
  src: Uint8ClampedArray,
  width: number,
  height: number,
): { data: Uint8ClampedArray; width: number; height: number } {
  const outW = height;
  const outH = width;
  const out = new Uint8ClampedArray(outW * outH);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      out[x * outW + (height - 1 - y)] = src[y * width + x];
    }
  }
  return { data: out, width: outW, height: outH };
}

describe('Code 128 encoder, decoder & equipment matcher', () => {
  it('encodes numeric tag 10000606 using compact Code C and valid mod-103 checksum', () => {
    const encoded = encodeCode128('10000606');
    expect(encoded).not.toBeNull();
    expect(encoded!.value).toBe('10000606');
    // Start C (105), 10, 00, 06, 06, checksum, Stop (106)
    expect(encoded!.codeValues[0]).toBe(105);
    expect(encoded!.codeValues.slice(1, 5)).toEqual([10, 0, 6, 6]);
    expect(encoded!.codeValues[encoded!.codeValues.length - 1]).toBe(106);

    const expectedChecksum = (105 + 10 * 1 + 0 * 2 + 6 * 3 + 6 * 4) % 103;
    expect(encoded!.checksum).toBe(expectedChecksum);
  });

  it('round-trips Code 128 numeric tag 10000606 horizontally (0°) and vertically (90°)', () => {
    const horizontal = renderCode128ToGrayscale('10000606', 3, 90);
    const decodedH = decodeCode128FromLuminance(horizontal.data, horizontal.width, horizontal.height);
    expect(decodedH).not.toBeNull();
    expect(decodedH!.value).toBe('10000606');
    expect(decodedH!.format).toBe('CODE_128');

    const vertical = rotate90CW(horizontal.data, horizontal.width, horizontal.height);
    const decodedV = decodeCode128FromLuminance(vertical.data, vertical.width, vertical.height);
    expect(decodedV).not.toBeNull();
    expect(decodedV!.value).toBe('10000606');
    expect(decodedV!.format).toBe('CODE_128');
  });

  it('round-trips alphanumeric Code 128 tag TAG-MQ001', () => {
    const horizontal = renderCode128ToGrayscale('TAG-MQ001', 3, 90);
    const decoded = decodeCode128FromLuminance(horizontal.data, horizontal.width, horizontal.height);
    expect(decoded).not.toBeNull();
    expect(decoded!.value).toBe('TAG-MQ001');
  });

  it('returns null for blank / non-ASCII empty input', () => {
    expect(encodeCode128('   ')).toBeNull();
    expect(normalizeBarcodeValue('  tag-10000606  ')).toBe('TAG-10000606');
  });

  it('matches equipment strictly by TAG > Code > Serial and ignores deleted records', () => {
    const eqTag = makeEquipment({ code: 'EQ-01', tag: '10000606', name: 'Prensa 01' });
    const eqCode = makeEquipment({ code: '10000606', tag: 'OTHER', name: 'Prensa 02' });
    const eqSerial = makeEquipment({
      code: 'EQ-03',
      tag: 'TAG-03',
      serialNumber: '10000606',
      name: 'Prensa 03',
    });
    const eqDeleted = makeEquipment({
      code: 'EQ-DEL',
      tag: '10000606',
      name: 'Excluído',
      deletedAt: new Date().toISOString(),
    });

    const results = matchEquipmentFromBarcode('10000606', [
      eqSerial,
      eqCode,
      eqTag,
      eqDeleted,
    ]);

    expect(results).toHaveLength(3);
    expect(results[0].equipment.id).toBe(eqTag.id);
    expect(results[0].score).toBe(100);
    expect(results[1].equipment.id).toBe(eqCode.id);
    expect(results[1].score).toBe(98);
    expect(results[2].equipment.id).toBe(eqSerial.id);
    expect(results[2].score).toBe(92);
  });
});
