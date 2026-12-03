import type { Equipment } from './types';

export interface ParsedEquipmentOcr {
  rawText: string;
  code: string;
  tag: string;
  name: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  ipAddress: string;
  detectedTokens: string[];
}

export interface EquipmentOcrMatch {
  equipment: Equipment;
  score: number;
  reason: string;
  matchedValue: string;
}

const KNOWN_MANUFACTURERS = [
  'Siemens',
  'ABB',
  'Romi',
  'WEG',
  'Bosch Rexroth',
  'Bosch',
  'Fanuc',
  'Schneider Electric',
  'Schneider',
  'Festo',
  'Rockwell',
  'Allen-Bradley',
  'KUKA',
  'Omron',
  'Mitsubishi',
  'Yaskawa',
  'Danfoss',
  'SEW',
  'SMC',
  'Atlas Copco',
  'Fronius',
  'Mazak',
  'Haas',
  'DMG Mori',
  'Keyence',
  'Balluff',
  'Sick',
] as const;

/**
 * Normaliza códigos para comparação tolerante a erros comuns de OCR (O/0, I/L/1, separadores).
 */
export function normalizeOcrKey(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

function cleanFieldValue(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/^[:#\-.\s]+/, '')
    .replace(/[|;,]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extrai campos técnicos estruturados a partir do texto OCR de uma placa/etiqueta industrial.
 * Função pura e determinística para testes automatizados e uso offline.
 */
export function parseEquipmentOcrText(rawText: string): ParsedEquipmentOcr {
  const normalizedText = rawText.replace(/\r\n?/g, '\n').trim();
  const lines = normalizedText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  // 1. Endereço IP (IPv4)
  const ipMatch = normalizedText.match(
    /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/
  );
  const ipAddress = ipMatch ? ipMatch[0] : '';

  // 2. TAG (rotulada ou padrão TAG-XXXX)
  let tag = '';
  const labeledTag = normalizedText.match(
    /(?:^|\n|\s)TAG\s*(?:N[º°o.]?)?\s*[:#=]\s*([A-Z0-9][A-Z0-9._/-]{1,28})/i
  );
  if (labeledTag?.[1]) {
    tag = cleanFieldValue(labeledTag[1]).toUpperCase();
  } else {
    const standaloneTag = normalizedText.match(/\b(TAG[-_][A-Z0-9][A-Z0-9._-]{1,24})\b/i);
    if (standaloneTag?.[1]) {
      tag = cleanFieldValue(standaloneTag[1]).toUpperCase();
    }
  }

  // 3. Código do equipamento (rotulado ou prefixo industrial comum)
  let code = '';
  const labeledCode = normalizedText.match(
    /(?:^|\n|\s)(?:C[ÓO]DIGO|C[ÓO]D\.?|CODE|ATIVO|PATRIM[ÔO]NIO|EQUIP\.?\s*ID)\s*[:#=]\s*([A-Z0-9][A-Z0-9._/-]{1,24})/i
  );
  if (labeledCode?.[1]) {
    code = cleanFieldValue(labeledCode[1]).toUpperCase();
  } else {
    const standaloneCode = normalizedText.match(
      /\b((?:MQ|EQ|CNC|PMP|MOT|ROB|PRN|EST|LIN|CLP|PLC|INV|TR|BT|MT|CM|MAQ)-[A-Z0-9]{2,12}(?:-[A-Z0-9]{1,8})?)\b/i
    );
    if (standaloneCode?.[1]) {
      code = cleanFieldValue(standaloneCode[1]).toUpperCase();
    }
  }

  // Se achou TAG-MQ001 mas não código explícito, infere código MQ-001 se aplicável
  if (!code && tag) {
    const tagTail = tag.replace(/^TAG[-_]?/i, '');
    const inferred = tagTail.match(/^([A-Z]{2,4})(\d{2,5})$/);
    if (inferred) {
      code = `${inferred[1]}-${inferred[2]}`;
    }
  }

  // 4. Número de série
  let serialNumber = '';
  const labeledSerial = normalizedText.match(
    /(?:^|\n|\s)(?:S\s*\/\s*N|SN|N[º°o.]?\s*(?:DE\s*)?S[ÉE]RIE|SERIAL(?:\s*(?:NO\.?|NUMBER|#))?|NS)\s*[:#=]\s*([A-Z0-9][A-Z0-9._/-]{2,32})/i
  );
  if (labeledSerial?.[1]) {
    serialNumber = cleanFieldValue(labeledSerial[1]).toUpperCase();
  } else {
    const standaloneSerial = normalizedText.match(/\b(SN-[A-Z0-9][A-Z0-9._-]{2,28})\b/i);
    if (standaloneSerial?.[1]) {
      serialNumber = cleanFieldValue(standaloneSerial[1]).toUpperCase();
    }
  }

  // 5. Fabricante
  let manufacturer = '';
  const labeledMaker = normalizedText.match(
    /(?:^|\n)[ \t]*(?:FABRICANTE|FAB\.?|MANUFACTURER|MARCA|MAKER)\s*[:=]\s*([^\n]{2,45})/i
  );
  if (labeledMaker?.[1]) {
    manufacturer = cleanFieldValue(labeledMaker[1]);
  } else {
    for (const maker of KNOWN_MANUFACTURERS) {
      const rx = new RegExp(`\\b${escapeRegex(maker)}\\b`, 'i');
      if (rx.test(normalizedText)) {
        manufacturer = maker;
        break;
      }
    }
  }

  // 6. Modelo
  let model = '';
  const labeledModel = normalizedText.match(
    /(?:^|\n)[ \t]*(?:MODELO|MOD\.?|MODEL|TYPE|TIPO)\s*[:=]\s*([^\n]{2,45})/i
  );
  if (labeledModel?.[1]) {
    model = cleanFieldValue(labeledModel[1]);
  } else if (manufacturer) {
    // Tenta capturar token de modelo imediatamente após o fabricante na mesma linha
    const makerLine = lines.find((l) =>
      new RegExp(`\\b${escapeRegex(manufacturer)}\\b`, 'i').test(l)
    );
    if (makerLine) {
      const afterMaker = cleanFieldValue(
        makerLine.replace(new RegExp(`^.*?\\b${escapeRegex(manufacturer)}\\b`, 'i'), '')
      );
      if (afterMaker && afterMaker.length >= 2 && afterMaker.length <= 32) {
        model = afterMaker;
      }
    }
  }

  // 7. Nome sugerido
  let name = '';
  const labeledName = normalizedText.match(
    /(?:^|\n)[ \t]*(?:EQUIPAMENTO|NOME|DESCRI[ÇC][ÃA]O|EQUIPMENT)\s*[:=]\s*([^\n]{3,65})/i
  );
  if (labeledName?.[1]) {
    name = cleanFieldValue(labeledName[1]);
  } else if (manufacturer && model) {
    name = `${manufacturer} ${model}`;
  }

  // 8. Tokens alfanuméricos relevantes detectados (úteis para inspeção/clique)
  const tokenMatches = normalizedText.match(/\b[A-Z0-9][A-Z0-9._/-]{2,24}\b/gi) ?? [];
  const detectedTokens = Array.from(
    new Set(
      tokenMatches
        .map((t) => t.trim())
        .filter((t) => /\d/.test(t) || t.includes('-'))
    )
  ).slice(0, 12);

  return {
    rawText: normalizedText,
    code,
    tag,
    name,
    manufacturer,
    model,
    serialNumber,
    ipAddress,
    detectedTokens,
  };
}

/**
 * Compara o texto OCR capturado contra a base local de equipamentos ativos,
 * retornando os equipamentos correspondentes ranqueados por confiança.
 */
export function matchEquipmentFromOcrText(
  rawText: string,
  equipmentList: readonly Equipment[]
): EquipmentOcrMatch[] {
  const cleaned = rawText.trim();
  if (!cleaned || equipmentList.length === 0) return [];

  const upperText = cleaned.toUpperCase();
  const compactOcrText = normalizeOcrKey(cleaned);
  const parsed = parseEquipmentOcrText(cleaned);
  const matches: EquipmentOcrMatch[] = [];

  for (const eq of equipmentList) {
    if (eq.deletedAt) continue;

    let bestScore = 0;
    let bestReason = '';
    let bestValue = '';

    const consider = (score: number, reason: string, value: string) => {
      if (score > bestScore) {
        bestScore = score;
        bestReason = reason;
        bestValue = value;
      }
    };

    const codeUpper = eq.code.trim().toUpperCase();
    const tagUpper = eq.tag.trim().toUpperCase();
    const serialUpper = eq.serialNumber.trim().toUpperCase();
    const ipTrim = eq.ipAddress.trim();
    const modelUpper = eq.model.trim().toUpperCase();
    const makerUpper = eq.manufacturer.trim().toUpperCase();

    // 1. Código exato
    if (codeUpper.length >= 2) {
      if (
        (parsed.code && parsed.code.toUpperCase() === codeUpper) ||
        new RegExp(`(?:^|[^A-Z0-9])${escapeRegex(codeUpper)}(?:$|[^A-Z0-9])`).test(upperText)
      ) {
        consider(100, 'Código identificado na imagem', eq.code);
      } else {
        const normCode = normalizeOcrKey(codeUpper);
        if (normCode.length >= 4 && compactOcrText.includes(normCode)) {
          consider(84, 'Código aproximado (tolerância OCR)', eq.code);
        }
      }
    }

    // 2. TAG exata ou tolerante
    if (tagUpper.length >= 3) {
      if (
        (parsed.tag && parsed.tag.toUpperCase() === tagUpper) ||
        new RegExp(`(?:^|[^A-Z0-9])${escapeRegex(tagUpper)}(?:$|[^A-Z0-9])`).test(upperText)
      ) {
        consider(96, 'TAG identificada na imagem', eq.tag);
      } else {
        const normTag = normalizeOcrKey(tagUpper);
        if (normTag.length >= 5 && compactOcrText.includes(normTag)) {
          consider(82, 'TAG aproximada (tolerância OCR)', eq.tag);
        }
      }
    }

    // 3. Número de série
    if (serialUpper.length >= 4) {
      if (
        (parsed.serialNumber && parsed.serialNumber.toUpperCase() === serialUpper) ||
        upperText.includes(serialUpper)
      ) {
        consider(92, 'Número de série identificado na imagem', eq.serialNumber);
      } else {
        const normSerial = normalizeOcrKey(serialUpper);
        if (normSerial.length >= 5 && compactOcrText.includes(normSerial)) {
          consider(78, 'Número de série aproximado (tolerância OCR)', eq.serialNumber);
        }
      }
    }

    // 4. Endereço IP
    if (ipTrim.length >= 7 && upperText.includes(ipTrim.toUpperCase())) {
      consider(88, 'Endereço IP identificado na imagem', eq.ipAddress);
    }

    // 5. Modelo + fabricante combinados
    if (modelUpper.length >= 3 && upperText.includes(modelUpper)) {
      if (makerUpper.length >= 3 && upperText.includes(makerUpper)) {
        consider(72, 'Fabricante e modelo identificados na imagem', `${eq.manufacturer} ${eq.model}`);
      } else {
        consider(58, 'Modelo identificado na imagem', eq.model);
      }
    }

    if (bestScore > 0) {
      matches.push({
        equipment: eq,
        score: bestScore,
        reason: bestReason,
        matchedValue: bestValue,
      });
    }
  }

  return matches.sort((a, b) => b.score - a.score || a.equipment.code.localeCompare(b.equipment.code, 'pt-BR'));
}
