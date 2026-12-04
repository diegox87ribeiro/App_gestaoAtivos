export interface ProcessedImageResult {
  fileName: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  dataUrl: string;
  thumbnailUrl: string;
  ocrDataUrl: string;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível ler o arquivo de imagem selecionado.'));
    img.src = src;
  });
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64 = dataUrl.slice(commaIdx + 1);
  return Math.floor((base64.length * 3) / 4);
}

function computeScaledDimensions(
  origWidth: number,
  origHeight: number,
  maxDimension: number
): { width: number; height: number } {
  if (origWidth <= maxDimension && origHeight <= maxDimension) {
    return { width: origWidth, height: origHeight };
  }
  const scale = maxDimension / Math.max(origWidth, origHeight);
  return {
    width: Math.max(1, Math.round(origWidth * scale)),
    height: Math.max(1, Math.round(origHeight * scale)),
  };
}

function renderScaledCanvas(
  img: HTMLImageElement,
  maxDimension: number,
  enhanceForOcr = false
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const { width, height } = computeScaledDimensions(
    img.naturalWidth || img.width,
    img.naturalHeight || img.height,
    maxDimension
  );
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexto gráfico indisponível para processamento da imagem.');
  }

  // Fundo branco evita transparência preta em PNGs convertidos para JPEG
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  if (enhanceForOcr) {
    // Pré-processamento local: escala de cinza + aumento de contraste para placas industriais
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    const contrast = 1.35;
    const intercept = 128 * (1 - contrast);
    for (let i = 0; i < data.length; i += 4) {
      const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const boosted = Math.max(0, Math.min(255, gray * contrast + intercept));
      data[i] = boosted;
      data[i + 1] = boosted;
      data[i + 2] = boosted;
    }
    ctx.putImageData(imageData, 0, 0);
  }

  return { canvas, width, height };
}

/**
 * Redimensiona e comprime uma foto localmente no dispositivo (canvas)
 * gerando imagem principal, miniatura e versão otimizada para OCR.
 */
export async function processImageFile(file: File): Promise<ProcessedImageResult> {
  if (file.type && !file.type.startsWith('image/') && file.type !== 'application/octet-stream') {
    throw new Error('Selecione um arquivo de imagem válido (JPG, PNG ou WebP).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);

    const main = renderScaledCanvas(img, 1280, false);
    const thumb = renderScaledCanvas(img, 360, false);
    const ocr = renderScaledCanvas(img, 1600, true);

    const mimeType = 'image/jpeg';
    const dataUrl = main.canvas.toDataURL(mimeType, 0.82);
    const thumbnailUrl = thumb.canvas.toDataURL(mimeType, 0.72);
    const ocrDataUrl = ocr.canvas.toDataURL('image/png');

    return {
      fileName: file.name || `foto-${Date.now()}.jpg`,
      mimeType,
      width: main.width,
      height: main.height,
      sizeBytes: estimateDataUrlBytes(dataUrl),
      dataUrl,
      thumbnailUrl,
      ocrDataUrl,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function formatFileSizeBR(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
