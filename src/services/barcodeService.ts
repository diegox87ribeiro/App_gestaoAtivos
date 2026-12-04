import {
  BarcodeFormat,
  BinaryBitmap,
  Code128Reader,
  DecodeHintType,
  GlobalHistogramBinarizer,
  HybridBinarizer,
  InvertedLuminanceSource,
  LuminanceSource,
} from '@zxing/library';

export interface Code128DecodeResult {
  value: string;
  format: 'CODE_128';
  engine: 'native' | 'zxing';
  rotation: 0 | 90 | 180 | 270;
  pass: string;
}

export interface Code128ScanProgress {
  status: string;
  progress: number;
}

type NativeBarcodeDetectorCtor = new (options?: { formats?: string[] }) => {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string; format?: string }>>;
};

function getNativeCode128Detector(): InstanceType<NativeBarcodeDetectorCtor> | null {
  if (typeof window === 'undefined') return null;
  const ctor = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor }).BarcodeDetector;
  if (!ctor) return null;
  try {
    return new ctor({ formats: ['code_128'] });
  } catch {
    return null;
  }
}

const CODE128_HINTS = new Map<DecodeHintType, unknown>([
  [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128]],
  [DecodeHintType.TRY_HARDER, true],
]);

let sharedReader: Code128Reader | null = null;

function getReader(): Code128Reader {
  if (!sharedReader) {
    sharedReader = new Code128Reader();
  }
  return sharedReader;
}

const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Pure grayscale LuminanceSource so we can feed preprocessed/rotated/sharpened grayscale
 * buffers directly into ZXing without RGBA packing overhead (also directly testable in Vitest).
 */
class GrayscaleLuminanceSource extends LuminanceSource {
  private readonly luminances: Uint8ClampedArray;

  constructor(luminances: Uint8ClampedArray, width: number, height: number) {
    super(width, height);
    this.luminances = luminances;
  }

  getRow(y: number, row?: Uint8ClampedArray): Uint8ClampedArray {
    const width = this.getWidth();
    const out = row && row.length >= width ? row : new Uint8ClampedArray(width);
    const offset = y * width;
    for (let x = 0; x < width; x += 1) {
      out[x] = this.luminances[offset + x];
    }
    return out;
  }

  getMatrix(): Uint8ClampedArray {
    return this.luminances;
  }

  isCropSupported(): boolean {
    return false;
  }

  invert(): LuminanceSource {
    return new InvertedLuminanceSource(this);
  }
}

function tryDecodeSource(source: LuminanceSource, tryInverted = false): string | null {
  const reader = getReader();

  try {
    const res = reader.decode(new BinaryBitmap(new HybridBinarizer(source)), CODE128_HINTS);
    const text = res.getText().trim();
    if (text) return text;
  } catch {
    // continue
  }

  try {
    const res = reader.decode(new BinaryBitmap(new GlobalHistogramBinarizer(source)), CODE128_HINTS);
    const text = res.getText().trim();
    if (text) return text;
  } catch {
    // continue
  }

  if (tryInverted) {
    try {
      const inverted = new InvertedLuminanceSource(source);
      const res = reader.decode(new BinaryBitmap(new GlobalHistogramBinarizer(inverted)), CODE128_HINTS);
      const text = res.getText().trim();
      if (text) return text;
    } catch {
      // continue
    }
  }

  return null;
}

/**
 * Rotates a grayscale buffer clockwise by 0, 90, 180, or 270 degrees.
 */
export function rotateGrayscale(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  degrees: 0 | 90 | 180 | 270,
): { data: Uint8ClampedArray; width: number; height: number } {
  if (degrees === 0) return { data, width, height };

  if (degrees === 180) {
    const out = new Uint8ClampedArray(width * height);
    const len = width * height;
    for (let i = 0; i < len; i += 1) {
      out[len - 1 - i] = data[i];
    }
    return { data: out, width, height };
  }

  const outW = height;
  const outH = width;
  const out = new Uint8ClampedArray(outW * outH);

  if (degrees === 90) {
    for (let y = 0; y < height; y += 1) {
      const rowOffset = y * width;
      const dstX = height - 1 - y;
      for (let x = 0; x < width; x += 1) {
        out[x * outW + dstX] = data[rowOffset + x];
      }
    }
  } else {
    for (let y = 0; y < height; y += 1) {
      const rowOffset = y * width;
      for (let x = 0; x < width; x += 1) {
        out[(width - 1 - x) * outW + y] = data[rowOffset + x];
      }
    }
  }

  return { data: out, width: outW, height: outH };
}

/**
 * Enhances local horizontal contrast + mild 1D unsharp sharpening along the scanline axis (X)
 * so narrow 1-module Code 128 bars survive camera blur and worn industrial stickers.
 */
export function enhanceBarcodeLuminance(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Uint8ClampedArray {
  const len = width * height;
  const hist = new Uint32Array(256);
  for (let i = 0; i < len; i += 1) hist[data[i]] += 1;

  const lowTarget = Math.floor(len * 0.02);
  const highTarget = Math.floor(len * 0.98);
  let acc = 0;
  let minVal = 0;
  let maxVal = 255;
  for (let i = 0; i < 256; i += 1) {
    acc += hist[i];
    if (acc >= lowTarget) {
      minVal = i;
      break;
    }
  }
  acc = 0;
  for (let i = 0; i < 256; i += 1) {
    acc += hist[i];
    if (acc >= highTarget) {
      maxVal = i;
      break;
    }
  }

  const range = Math.max(1, maxVal - minVal);
  const stretched = new Uint8ClampedArray(len);
  for (let i = 0; i < len; i += 1) {
    const v = ((data[i] - minVal) * 255) / range;
    stretched[i] = v < 0 ? 0 : v > 255 ? 255 : v;
  }

  const sharpened = new Uint8ClampedArray(len);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    sharpened[row] = stretched[row];
    if (width > 1) sharpened[row + width - 1] = stretched[row + width - 1];
    for (let x = 1; x < width - 1; x += 1) {
      const val =
        stretched[row + x] * 1.7 -
        stretched[row + x - 1] * 0.35 -
        stretched[row + x + 1] * 0.35;
      sharpened[row + x] = val < 0 ? 0 : val > 255 ? 255 : val;
    }
  }

  return sharpened;
}

/**
 * Pure grayscale multi-orientation Code 128 decoder (works in both browser and Node/Vitest).
 * Note: ZXing Code128Reader already scans left-to-right and right-to-left on each horizontal row,
 * so testing [0, 90] covers all 4 cardinal orientations (0°, 90°, 180°, 270°) in half the time.
 */
export function decodeCode128FromLuminance(
  luminance: Uint8ClampedArray,
  width: number,
  height: number,
  rotations: Array<0 | 90 | 180 | 270> = [0, 90],
): Code128DecodeResult | null {
  for (const rot of rotations) {
    const rotated = rotateGrayscale(luminance, width, height, rot);
    const rawDecoded = tryDecodeSource(
      new GrayscaleLuminanceSource(rotated.data, rotated.width, rotated.height),
      false,
    );
    if (rawDecoded) {
      return {
        value: rawDecoded,
        format: 'CODE_128',
        engine: 'zxing',
        rotation: rot,
        pass: `gray-${rot}`,
      };
    }

    const enhanced = enhanceBarcodeLuminance(rotated.data, rotated.width, rotated.height);
    const enhancedDecoded = tryDecodeSource(
      new GrayscaleLuminanceSource(enhanced, rotated.width, rotated.height),
      true,
    );
    if (enhancedDecoded) {
      return {
        value: enhancedDecoded,
        format: 'CODE_128',
        engine: 'zxing',
        rotation: rot,
        pass: `enhanced-${rot}`,
      };
    }
  }

  return null;
}

/**
 * Projects horizontal bands vertically to average out sticker speckles/JPEG noise and
 * runs fast 1D local-mean adaptive binarization on the band before feeding ZXing Code128Reader.
 */
function decodeHorizontalAdaptiveStrips(
  luminance: Uint8ClampedArray,
  width: number,
  height: number,
  rotation: 0 | 90,
): Code128DecodeResult | null {
  if (width < 60 || height < 8) return null;

  const bandCount = Math.min(7, Math.max(3, Math.floor(height / 18)));
  const bandHeight = Math.max(6, Math.min(28, Math.floor(height / bandCount)));
  const halfWin = Math.max(10, Math.min(36, Math.round(width / 22)));
  const pad = 32;
  const outW = width + pad * 2;
  const outH = 18;
  const strip = new Uint8ClampedArray(outW * outH);
  const profile = new Float32Array(width);
  const pref = new Float64Array(width + 1);

  for (let b = 0; b < bandCount; b += 1) {
    const centerY = Math.floor(((b + 0.5) * height) / bandCount);
    const y0 = Math.max(0, centerY - Math.floor(bandHeight / 2));
    const y1 = Math.min(height, y0 + bandHeight);
    const rows = y1 - y0;
    if (rows <= 0) continue;

    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      for (let y = y0; y < y1; y += 1) {
        sum += luminance[y * width + x];
      }
      profile[x] = sum / rows;
    }

    pref[0] = 0;
    for (let x = 0; x < width; x += 1) {
      pref[x + 1] = pref[x] + profile[x];
    }

    for (const bias of [0, 6, -5]) {
      strip.fill(255);
      for (let x = 0; x < width; x += 1) {
        const a = Math.max(0, x - halfWin);
        const c = Math.min(width, x + halfWin + 1);
        const mean = (pref[c] - pref[a]) / (c - a);
        if (profile[x] < mean - bias) {
          const px = pad + x;
          for (let y = 3; y < outH - 3; y += 1) {
            strip[y * outW + px] = 0;
          }
        }
      }

      const decoded = tryDecodeSource(new GrayscaleLuminanceSource(strip, outW, outH), false);
      if (decoded) {
        return {
          value: decoded,
          format: 'CODE_128',
          engine: 'zxing',
          rotation,
          pass: `adaptive-strip-${rotation}-b${b}`,
        };
      }
    }
  }

  return null;
}

interface BarcodeCandidateRoi {
  x: number;
  y: number;
  w: number;
  h: number;
  orientation: 'horizontal' | 'vertical';
}

/**
 * Automatically locates up to 3 horizontal and 3 vertical 1D barcode regions in an image.
 * Scores cells by alternating dark/light transition density along one axis (distinguishing
 * real barcodes with many parallel bars from single straight edges like bezels, tables, or boxes).
 */
function locateBarcodeCandidates(
  lum: Uint8ClampedArray,
  width: number,
  height: number,
): BarcodeCandidateRoi[] {
  const cell = Math.max(16, Math.min(32, Math.floor(Math.min(width, height) / 24)));
  const gw = Math.floor(width / cell);
  const gh = Math.floor(height / cell);
  if (gw < 3 || gh < 3) return [];

  const hCells: Array<{ x: number; y: number; score: number }> = [];
  const vCells: Array<{ x: number; y: number; score: number }> = [];
  const minEdge = 18;

  for (let cy = 1; cy < gh - 1; cy += 1) {
    for (let cx = 1; cx < gw - 1; cx += 1) {
      const yStart = cy * cell;
      const xStart = cx * cell;
      const step = Math.max(2, Math.floor(cell / 6));

      // Count alternating horizontal transitions (for horizontal barcodes)
      let hTrans = 0;
      let hEnergy = 0;
      let vEnergy = 0;
      for (let y = yStart; y < yStart + cell; y += step) {
        const row = y * width;
        let lastSign = 0;
        for (let x = xStart + 1; x < xStart + cell - 1; x += 1) {
          const diff = lum[row + x + 1] - lum[row + x - 1];
          hEnergy += Math.abs(diff);
          if (diff > minEdge && lastSign <= 0) {
            hTrans += 1;
            lastSign = 1;
          } else if (diff < -minEdge && lastSign >= 0) {
            hTrans += 1;
            lastSign = -1;
          }
        }
      }

      // Count alternating vertical transitions (for vertical barcodes)
      let vTrans = 0;
      for (let x = xStart; x < xStart + cell; x += step) {
        let lastSign = 0;
        for (let y = yStart + 1; y < yStart + cell - 1; y += 1) {
          const diff = lum[(y + 1) * width + x] - lum[(y - 1) * width + x];
          vEnergy += Math.abs(diff);
          if (diff > minEdge && lastSign <= 0) {
            vTrans += 1;
            lastSign = 1;
          } else if (diff < -minEdge && lastSign >= 0) {
            vTrans += 1;
            lastSign = -1;
          }
        }
      }

      // Real 1D barcode cells have BOTH high alternating transition count AND directional dominance
      if (hTrans >= 10 && hEnergy > vEnergy * 1.2) {
        hCells.push({ x: xStart, y: yStart, score: hTrans * (hEnergy / Math.max(1, vEnergy)) });
      }
      if (vTrans >= 10 && vEnergy > hEnergy * 1.2) {
        vCells.push({ x: xStart, y: yStart, score: vTrans * (vEnergy / Math.max(1, hEnergy)) });
      }
    }
  }

  const candidates: BarcodeCandidateRoi[] = [];

  const extractClusters = (
    cells: Array<{ x: number; y: number; score: number }>,
    orientation: 'horizontal' | 'vertical',
  ) => {
    if (cells.length === 0) return;

    // Connected-component BFS clustering: only merge cells within ~2.2 cells of each other
    // along the bar axis and ~1.6 cells perpendicular, so distant logos/text never pollute a barcode ROI.
    const visited = new Uint8Array(cells.length);
    const maxStepX = orientation === 'horizontal' ? cell * 2.5 : cell * 1.6;
    const maxStepY = orientation === 'vertical' ? cell * 2.5 : cell * 1.6;

    const clusters: Array<{
      cells: typeof cells;
      totalScore: number;
    }> = [];

    for (let i = 0; i < cells.length; i += 1) {
      if (visited[i]) continue;
      visited[i] = 1;
      const queue = [i];
      const group: typeof cells = [];
      let totalScore = 0;

      while (queue.length > 0) {
        const idx = queue.pop()!;
        const cur = cells[idx];
        group.push(cur);
        totalScore += cur.score;

        for (let j = 0; j < cells.length; j += 1) {
          if (visited[j]) continue;
          const other = cells[j];
          if (Math.abs(other.x - cur.x) <= maxStepX && Math.abs(other.y - cur.y) <= maxStepY) {
            visited[j] = 1;
            queue.push(j);
          }
        }
      }

      if (group.length >= 2) {
        clusters.push({ cells: group, totalScore });
      }
    }

    clusters.sort((a, b) => b.totalScore - a.totalScore);

    for (const { cells: group } of clusters.slice(0, 4)) {
      const padX = orientation === 'horizontal' ? Math.round(cell * 2.2) : Math.round(cell * 1.0);
      const padY = orientation === 'vertical' ? Math.round(cell * 2.2) : Math.round(cell * 1.0);
      const minX = Math.max(0, Math.min(...group.map((c) => c.x)) - padX);
      const maxX = Math.min(width, Math.max(...group.map((c) => c.x)) + cell + padX);
      const minY = Math.max(0, Math.min(...group.map((c) => c.y)) - padY);
      const maxY = Math.min(height, Math.max(...group.map((c) => c.y)) + cell + padY);
      const rw = maxX - minX;
      const rh = maxY - minY;
      if (rw >= 32 && rh >= 32) {
        candidates.push({ x: minX, y: minY, w: rw, h: rh, orientation });
      }
    }
  };

  extractClusters(hCells, 'horizontal');
  extractClusters(vCells, 'vertical');

  return candidates;
}

function rgbaToLuminance(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const count = rgba.length >> 2;
  const lum = new Uint8ClampedArray(count);
  for (let i = 0, p = 0; i < count; i += 1, p += 4) {
    lum[i] = (rgba[p] * 54 + rgba[p + 1] * 183 + rgba[p + 2] * 19) >> 8;
  }
  return lum;
}

function drawRegionToCanvas(
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | ImageBitmap,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
  angleDeg = 0,
  extraPad = 0,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const rad = (angleDeg * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));
  canvas.width = Math.max(1, Math.ceil(dw * absCos + dh * absSin) + extraPad * 2);
  canvas.height = Math.max(1, Math.ceil(dw * absSin + dh * absCos) + extraPad * 2);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  if (angleDeg !== 0) {
    ctx.rotate(rad);
  }
  ctx.drawImage(source, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
  return canvas;
}

function getSourceDimensions(
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | ImageBitmap,
): { width: number; height: number } {
  if (source instanceof HTMLVideoElement) {
    return { width: source.videoWidth, height: source.videoHeight };
  }
  if (source instanceof HTMLImageElement) {
    return {
      width: source.naturalWidth || source.width,
      height: source.naturalHeight || source.height,
    };
  }
  return { width: source.width, height: source.height };
}

/**
 * Decodes a Code 128 barcode from an image/canvas/bitmap using strictly Code 128 recognition
 * (never performs full-text OCR). Combines:
 * 1. Native BarcodeDetector({ formats: ['code_128'] }) fast-path (when available)
 * 2. Full-frame horizontal + vertical ZXing Code128Reader passes
 * 3. Automatic gradient-based 1D barcode ROI localization with upscaling, slight-angle deskew,
 *    and 1D vertical-averaged adaptive strip decoding for small/worn industrial stickers.
 */
export async function decodeCode128FromSource(
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | ImageBitmap,
  onProgress?: (progress: Code128ScanProgress) => void,
): Promise<Code128DecodeResult | null> {
  const { width: srcW, height: srcH } = getSourceDimensions(source);
  if (!srcW || !srcH) return null;

  onProgress?.({ status: 'Analisando código de barras Code 128...', progress: 15 });
  await yieldFrame();

  // 1. Native hardware-accelerated BarcodeDetector fast-path (strictly code_128)
  const nativeDetector = getNativeCode128Detector();
  if (nativeDetector) {
    for (const rot of [0, 90] as const) {
      try {
        const target = rot === 0 ? source : drawRegionToCanvas(source, 0, 0, srcW, srcH, srcW, srcH, rot);
        const found = await nativeDetector.detect(target);
        const hit = found.find((item) => item.rawValue && item.rawValue.trim().length > 0);
        if (hit?.rawValue) {
          onProgress?.({ status: 'Código Code 128 reconhecido', progress: 100 });
          return {
            value: hit.rawValue.trim(),
            format: 'CODE_128',
            engine: 'native',
            rotation: rot,
            pass: `native-${rot}`,
          };
        }
      } catch {
        // Fallback to ZXing
      }
    }
  }

  onProgress?.({ status: 'Verificando orientação horizontal e vertical...', progress: 40 });
  await yieldFrame();

  // 2. Full-frame pass at native/bounded resolution (never shrink narrow bars below 1600px)
  const maxDim = Math.max(srcW, srcH);
  const baseScale = maxDim > 1600 ? 1600 / maxDim : 1;
  const fullW = Math.round(srcW * baseScale);
  const fullH = Math.round(srcH * baseScale);
  const fullCanvas = drawRegionToCanvas(source, 0, 0, srcW, srcH, fullW, fullH, 0);
  const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
  if (!fullCtx) return null;

  const fullLum = rgbaToLuminance(fullCtx.getImageData(0, 0, fullW, fullH).data);
  const fullResult = decodeCode128FromLuminance(fullLum, fullW, fullH, [0, 90]);
  if (fullResult) {
    onProgress?.({ status: 'Código Code 128 reconhecido', progress: 100 });
    return fullResult;
  }

  onProgress?.({ status: 'Localizando região da etiqueta Code 128...', progress: 70 });
  await yieldFrame();

  // 3. Automatic directional-gradient barcode ROI localization + upscaling + adaptive 1D strips
  const rois = locateBarcodeCandidates(fullLum, fullW, fullH);
  for (const roi of rois) {
    const srcX = Math.round(roi.x / baseScale);
    const srcY = Math.round(roi.y / baseScale);
    const srcRoiW = Math.max(16, Math.round(roi.w / baseScale));
    const srcRoiH = Math.max(16, Math.round(roi.h / baseScale));
    const baseRot = roi.orientation === 'vertical' ? 90 : 0;
    const majorAxis = roi.orientation === 'vertical' ? srcRoiH : srcRoiW;
    const targetScale = majorAxis < 450 ? Math.min(3.5, 900 / majorAxis) : 1.5;

    for (const tilt of [0, -2, 2]) {
      const cropCanvas = drawRegionToCanvas(
        source,
        srcX,
        srcY,
        srcRoiW,
        srcRoiH,
        Math.round(srcRoiW * targetScale),
        Math.round(srcRoiH * targetScale),
        baseRot + tilt,
        28,
      );
      const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
      if (!cropCtx) continue;

      const cw = cropCanvas.width;
      const ch = cropCanvas.height;
      const cropLum = rgbaToLuminance(cropCtx.getImageData(0, 0, cw, ch).data);

      const directHit = decodeCode128FromLuminance(cropLum, cw, ch, [0]);
      if (directHit) {
        onProgress?.({ status: 'Código Code 128 reconhecido', progress: 100 });
        return {
          ...directHit,
          rotation: baseRot,
          pass: `roi-${roi.orientation}-t${tilt}:${directHit.pass}`,
        };
      }

      const adaptiveHit = decodeHorizontalAdaptiveStrips(cropLum, cw, ch, baseRot);
      if (adaptiveHit) {
        onProgress?.({ status: 'Código Code 128 reconhecido', progress: 100 });
        return {
          ...adaptiveHit,
          pass: `roi-${roi.orientation}-t${tilt}:${adaptiveHit.pass}`,
        };
      }
    }
    await yieldFrame();
  }

  // 4. Fallback: center 65% crop at 2x upscale (handles centered tags with low gradient contrast)
  const cx = Math.floor(srcW * 0.175);
  const cy = Math.floor(srcH * 0.175);
  const cw0 = Math.max(32, Math.floor(srcW * 0.65));
  const ch0 = Math.max(32, Math.floor(srcH * 0.65));
  const cScale = Math.max(cw0, ch0) < 700 ? 2 : 1;
  const centerCanvas = drawRegionToCanvas(
    source,
    cx,
    cy,
    cw0,
    ch0,
    Math.round(cw0 * cScale),
    Math.round(ch0 * cScale),
    0,
  );
  const centerCtx = centerCanvas.getContext('2d', { willReadFrequently: true });
  if (centerCtx) {
    const centerLum = rgbaToLuminance(
      centerCtx.getImageData(0, 0, centerCanvas.width, centerCanvas.height).data,
    );
    const centerHit = decodeCode128FromLuminance(
      centerLum,
      centerCanvas.width,
      centerCanvas.height,
      [0, 90],
    );
    if (centerHit) {
      onProgress?.({ status: 'Código Code 128 reconhecido', progress: 100 });
      return { ...centerHit, pass: `center:${centerHit.pass}` };
    }
  }

  onProgress?.({ status: 'Nenhum código Code 128 detectado', progress: 100 });
  return null;
}

/**
 * Decodes Code 128 directly from an original uncompressed image File (preserves narrow 1-module bars).
 */
export async function decodeCode128FromFile(
  file: File,
  onProgress?: (progress: Code128ScanProgress) => void,
): Promise<Code128DecodeResult | null> {
  onProgress?.({ status: 'Carregando imagem original...', progress: 5 });

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error('Não foi possível carregar a imagem para leitura Code 128.'));
      el.src = objectUrl;
    });

    return await decodeCode128FromSource(img, onProgress);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Fast single-frame Code 128 decoder for live camera video streams (checks 0° and 90° center crop).
 */
export async function decodeCode128FromVideoFrame(
  video: HTMLVideoElement,
): Promise<Code128DecodeResult | null> {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  const nativeDetector = getNativeCode128Detector();
  if (nativeDetector) {
    try {
      const found = await nativeDetector.detect(video);
      const hit = found.find((item) => item.rawValue && item.rawValue.trim().length > 0);
      if (hit?.rawValue) {
        return {
          value: hit.rawValue.trim(),
          format: 'CODE_128',
          engine: 'native',
          rotation: 0,
          pass: 'live-native',
        };
      }
    } catch {
      // continue to ZXing
    }
  }

  const sx = Math.floor(vw * 0.1);
  const sy = Math.floor(vh * 0.1);
  const sw = Math.floor(vw * 0.8);
  const sh = Math.floor(vh * 0.8);
  const scale = Math.max(sw, sh) > 1024 ? 1024 / Math.max(sw, sh) : 1;

  const canvas = drawRegionToCanvas(
    video,
    sx,
    sy,
    sw,
    sh,
    Math.round(sw * scale),
    Math.round(sh * scale),
    0,
  );
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const lum = rgbaToLuminance(imgData.data);
  return decodeCode128FromLuminance(lum, canvas.width, canvas.height, [0, 90]);
}
