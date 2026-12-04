import type { Equipment } from './types';

/**
 * ISO/IEC 15417 Code 128 symbol patterns (values 0..106).
 * Each digit represents module width alternating [bar, space, bar, space, bar, space]
 * (plus a final 2-module termination bar for Stop symbol 106).
 */
export const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const CODE_C_SWITCH = 99;
const CODE_B_SWITCH = 100;
const START_B = 104;
const START_C = 105;
const STOP_CODE = 106;

export interface Code128Bar {
  x: number;
  width: number;
}

export interface Code128Encoded {
  value: string;
  codeValues: number[];
  checksum: number;
  /** Quiet zone modules on each side (standard minimum is 10) */
  quietZoneModules: number;
  /** Total module width including quiet zones on both sides */
  totalModules: number;
  /** Individual black bar runs in module coordinates (already offset by quietZoneModules) */
  bars: Code128Bar[];
  /** Bit array (1 = black bar, 0 = white space), length === totalModules */
  modules: Uint8Array;
}

/**
 * Strips accents/non-ASCII printable characters so Code 128 encoding stays strictly ISO-15417 compliant.
 */
export function sanitizeCode128Input(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
}

function countConsecutiveDigits(str: string, start: number): number {
  let count = 0;
  while (start + count < str.length) {
    const ch = str.charCodeAt(start + count);
    if (ch >= 48 && ch <= 57) {
      count += 1;
    } else {
      break;
    }
  }
  return count;
}

/**
 * Encodes a string into ISO/IEC 15417 Code 128 bars using optimal Code B / Code C switching.
 * Pure numeric strings (e.g. `10000606`) automatically use compact Code C pairs.
 */
export function encodeCode128(rawValue: string, quietZoneModules = 10): Code128Encoded | null {
  const value = sanitizeCode128Input(rawValue);
  if (!value) return null;

  const codeValues: number[] = [];
  let i = 0;

  const initialDigits = countConsecutiveDigits(value, 0);
  let mode: 'B' | 'C' = initialDigits >= 4 || (initialDigits === 2 && value.length === 2) ? 'C' : 'B';
  codeValues.push(mode === 'C' ? START_C : START_B);

  while (i < value.length) {
    if (mode === 'C') {
      const digits = countConsecutiveDigits(value, i);
      if (digits >= 2) {
        const pair = Number.parseInt(value.slice(i, i + 2), 10);
        codeValues.push(pair);
        i += 2;
      } else {
        mode = 'B';
        codeValues.push(CODE_B_SWITCH);
      }
    } else {
      const digits = countConsecutiveDigits(value, i);
      // Switch to Code C when there are >= 4 consecutive digits (or >= 6 mid-string, or >= 4 at end)
      const remaining = value.length - i;
      if (digits >= 6 || (digits >= 4 && digits === remaining)) {
        if (digits % 2 === 1) {
          // Emit one digit in Code B so remaining digits form even pairs in Code C
          codeValues.push(value.charCodeAt(i) - 32);
          i += 1;
        }
        mode = 'C';
        codeValues.push(CODE_C_SWITCH);
      } else {
        const code = value.charCodeAt(i) - 32;
        if (code < 0 || code > 95) return null;
        codeValues.push(code);
        i += 1;
      }
    }
  }

  // Mod 103 checksum
  let sum = codeValues[0];
  for (let idx = 1; idx < codeValues.length; idx += 1) {
    sum += codeValues[idx] * idx;
  }
  const checksum = sum % 103;
  codeValues.push(checksum, STOP_CODE);

  // Convert patterns to bar coordinates & module bits
  const symbolModules = (codeValues.length - 1) * 11 + 13;
  const totalModules = symbolModules + quietZoneModules * 2;
  const modules = new Uint8Array(totalModules);
  const bars: Code128Bar[] = [];

  let cursor = quietZoneModules;
  for (const codeVal of codeValues) {
    const pattern = CODE128_PATTERNS[codeVal];
    if (!pattern) return null;
    for (let p = 0; p < pattern.length; p += 1) {
      const width = Number(pattern[p]);
      const isBar = p % 2 === 0;
      if (isBar) {
        bars.push({ x: cursor, width });
        for (let w = 0; w < width; w += 1) {
          modules[cursor + w] = 1;
        }
      }
      cursor += width;
    }
  }

  return {
    value,
    codeValues,
    checksum,
    quietZoneModules,
    totalModules,
    bars,
    modules,
  };
}

/**
 * Normalizes a scanned barcode value for comparison across TAG, code, and serial number fields.
 */
export function normalizeBarcodeValue(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

function stripSeparators(val: string): string {
  return normalizeBarcodeValue(val).replace(/[^A-Z0-9]/g, '');
}

export interface BarcodeEquipmentMatch {
  equipment: Equipment;
  score: number;
  matchedFields: string[];
}

/**
 * Matches a decoded Code 128 barcode value against registered equipment records.
 * Prioritizes exact TAG match (100), exact code match (98), exact serial number (92),
 * then normalized/separator-insensitive matches.
 */
export function matchEquipmentFromBarcode(
  barcodeValue: string,
  equipmentList: Equipment[],
): BarcodeEquipmentMatch[] {
  const norm = normalizeBarcodeValue(barcodeValue);
  const compact = stripSeparators(barcodeValue);
  if (!norm || !compact) return [];

  const matches: BarcodeEquipmentMatch[] = [];

  for (const eq of equipmentList) {
    if (eq.deletedAt) continue;

    let score = 0;
    const matchedFields: string[] = [];

    const eqTag = normalizeBarcodeValue(eq.tag ?? '');
    const eqCode = normalizeBarcodeValue(eq.code ?? '');
    const eqSerial = normalizeBarcodeValue(eq.serialNumber ?? '');

    if (eqTag && eqTag === norm) {
      score = Math.max(score, 100);
      matchedFields.push('TAG');
    } else if (eqTag && stripSeparators(eqTag) === compact) {
      score = Math.max(score, 96);
      matchedFields.push('TAG');
    }

    if (eqCode && eqCode === norm) {
      score = Math.max(score, 98);
      matchedFields.push('Código');
    } else if (eqCode && stripSeparators(eqCode) === compact) {
      score = Math.max(score, 94);
      matchedFields.push('Código');
    }

    if (eqSerial && eqSerial === norm) {
      score = Math.max(score, 92);
      matchedFields.push('Nº Série');
    } else if (eqSerial && stripSeparators(eqSerial) === compact) {
      score = Math.max(score, 88);
      matchedFields.push('Nº Série');
    }

    // Partial match (only for barcodes >= 4 chars)
    if (score === 0 && compact.length >= 4) {
      if (eqTag && (stripSeparators(eqTag).includes(compact) || compact.includes(stripSeparators(eqTag)))) {
        score = 65;
        matchedFields.push('TAG (parcial)');
      } else if (eqCode && (stripSeparators(eqCode).includes(compact) || compact.includes(stripSeparators(eqCode)))) {
        score = 60;
        matchedFields.push('Código (parcial)');
      } else if (eqSerial && stripSeparators(eqSerial).includes(compact)) {
        score = 55;
        matchedFields.push('Nº Série (parcial)');
      }
    }

    if (score > 0) {
      matches.push({ equipment: eq, score, matchedFields });
    }
  }

  return matches.sort((a, b) => b.score - a.score || a.equipment.name.localeCompare(b.equipment.name));
}
