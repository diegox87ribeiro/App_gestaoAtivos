export interface OcrProgressUpdate {
  status: string;
  progress: number;
}

export interface OcrRunResult {
  text: string;
  confidence: number;
}

const STATUS_LABEL_MAP: Record<string, string> = {
  'loading tesseract core': 'Carregando motor OCR...',
  'initializing tesseract': 'Inicializando motor OCR...',
  'loading language traineddata': 'Carregando dicionário de leitura...',
  'initializing api': 'Preparando análise da imagem...',
  'recognizing text': 'Reconhecendo texto na imagem...',
};

function translateOcrStatus(rawStatus: string): string {
  const key = rawStatus.trim().toLowerCase();
  return STATUS_LABEL_MAP[key] ?? 'Processando imagem (OCR)...';
}

/**
 * Executa reconhecimento óptico de caracteres (OCR) localmente no navegador via Tesseract.js (WASM).
 * Faz carregamento dinâmico (lazy) para não impactar o bundle inicial e encerra o worker ao concluir.
 */
export async function recognizeImageText(
  imageSource: string,
  onProgress?: (update: OcrProgressUpdate) => void
): Promise<OcrRunResult> {
  onProgress?.({ status: 'Inicializando motor OCR...', progress: 5 });

  const tesseract = await import('tesseract.js');

  const runWithLang = async (lang: string): Promise<OcrRunResult> => {
    const worker = await tesseract.createWorker(lang, 1, {
      logger: (msg) => {
        const pct =
          typeof msg.progress === 'number' && Number.isFinite(msg.progress)
            ? Math.round(msg.progress * 100)
            : 0;
        onProgress?.({
          status: translateOcrStatus(msg.status ?? ''),
          progress: Math.max(5, Math.min(99, pct)),
        });
      },
    });

    try {
      const result = await worker.recognize(imageSource);
      onProgress?.({ status: 'Leitura concluída', progress: 100 });
      return {
        text: (result.data.text ?? '').trim(),
        confidence: Math.round(result.data.confidence ?? 0),
      };
    } finally {
      await worker.terminate();
    }
  };

  try {
    return await runWithLang('por+eng');
  } catch {
    // Fallback para inglês caso o pacote de idioma português não esteja em cache/disponível
    return await runWithLang('eng');
  }
}
