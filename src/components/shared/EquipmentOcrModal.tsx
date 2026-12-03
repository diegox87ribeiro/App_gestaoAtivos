import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ExternalLink,
  ImagePlus,
  Loader2,
  Plus,
  RefreshCw,
  ScanText,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import {
  matchEquipmentFromOcrText,
  parseEquipmentOcrText,
  type ParsedEquipmentOcr,
} from '../../domain/ocrParser';
import type { Equipment } from '../../domain/types';
import {
  formatFileSizeBR,
  processImageFile,
  type ProcessedImageResult,
} from '../../services/imageProcessor';
import { recognizeImageText } from '../../services/ocrService';

export interface OcrCapturePayload {
  image: ProcessedImageResult;
  parsed: ParsedEquipmentOcr;
  ocrText: string;
  ocrConfidence: number | null;
}

interface EquipmentOcrModalProps {
  open: boolean;
  onClose: () => void;
  mode: 'identify' | 'select' | 'prefill';
  equipmentList?: readonly Equipment[];
  canSavePhoto?: boolean;
  canCreateEquipment?: boolean;
  /** Chamado no modo identify ou select ao escolher um equipamento encontrado */
  onPickEquipment?: (
    equipment: Equipment,
    capture: OcrCapturePayload | null,
    savePhotoToEquipment: boolean
  ) => void | Promise<void>;
  /** Chamado no modo identify para criar novo equipamento com os dados lidos */
  onCreateNewFromOcr?: (capture: OcrCapturePayload) => void;
  /** Chamado no modo prefill para aplicar dados no formulário aberto */
  onApplyPrefill?: (capture: OcrCapturePayload) => void;
}

export const EquipmentOcrModal: React.FC<EquipmentOcrModalProps> = ({
  open,
  onClose,
  mode,
  equipmentList = [],
  canSavePhoto = false,
  canCreateEquipment = false,
  onPickEquipment,
  onCreateNewFromOcr,
  onApplyPrefill,
}) => {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [processedImage, setProcessedImage] = useState<ProcessedImageResult | null>(null);
  const [ocrRunning, setOcrRunning] = useState(false);
  const [ocrStatus, setOcrStatus] = useState('');
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrText, setOcrText] = useState('');
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savePhotoChecked, setSavePhotoChecked] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setProcessedImage(null);
      setOcrRunning(false);
      setOcrStatus('');
      setOcrProgress(0);
      setOcrText('');
      setOcrConfidence(null);
      setError(null);
      setSavePhotoChecked(true);
      setActionBusy(false);
    }
  }, [open]);

  const parsed = useMemo(() => parseEquipmentOcrText(ocrText), [ocrText]);
  const matches = useMemo(
    () => (mode === 'prefill' ? [] : matchEquipmentFromOcrText(ocrText, equipmentList)),
    [mode, ocrText, equipmentList]
  );

  const runOcrOnProcessed = async (img: ProcessedImageResult) => {
    setError(null);
    setOcrRunning(true);
    setOcrProgress(5);
    setOcrStatus('Inicializando motor OCR...');
    try {
      const result = await recognizeImageText(img.ocrDataUrl, (u) => {
        setOcrStatus(u.status);
        setOcrProgress(u.progress);
      });
      setOcrText(result.text);
      setOcrConfidence(result.confidence);
      if (!result.text) {
        setError(
          'Nenhum texto legível foi identificado automaticamente. Você pode digitar o código/TAG abaixo ou tentar outra foto mais nítida.'
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? `Não foi possível executar o OCR automático (${err.message}). A foto foi preservada — digite o código ou TAG abaixo para apontar o equipamento.`
          : 'Não foi possível executar o OCR automático. A foto foi preservada — digite o código ou TAG abaixo.'
      );
    } finally {
      setOcrRunning(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    setOcrText('');
    setOcrConfidence(null);
    try {
      const img = await processImageFile(file);
      setProcessedImage(img);
      await runOcrOnProcessed(img);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao processar a imagem.');
    }
  };

  const buildPayload = (): OcrCapturePayload | null => {
    if (!processedImage) return null;
    return {
      image: processedImage,
      parsed,
      ocrText: ocrText.trim(),
      ocrConfidence,
    };
  };

  const handlePick = async (eq: Equipment) => {
    if (!onPickEquipment) return;
    setActionBusy(true);
    try {
      await onPickEquipment(eq, buildPayload(), canSavePhoto && savePhotoChecked);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao apontar equipamento.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleApplyToForm = () => {
    const payload = buildPayload();
    if (!payload || !onApplyPrefill) return;
    onApplyPrefill(payload);
    onClose();
  };

  const handleCreateNew = () => {
    const payload = buildPayload();
    if (!payload || !onCreateNewFromOcr) return;
    onCreateNewFromOcr(payload);
    onClose();
  };

  const modalTitle =
    mode === 'prefill'
      ? 'Ler placa do equipamento por foto (OCR)'
      : mode === 'select'
        ? 'Apontar equipamento por foto (OCR)'
        : 'Identificar equipamento por foto (OCR)';

  const hasExtractedFields = Boolean(
    parsed.code ||
      parsed.tag ||
      parsed.manufacturer ||
      parsed.model ||
      parsed.serialNumber ||
      parsed.ipAddress
  );

  return (
    <Modal open={open} onClose={onClose} title={modalTitle} maxWidthClass="max-w-2xl">
      <div className="space-y-3">
        <p className="text-xs text-slate-600 sm:text-sm">
          Fotografe a placa de identificação, etiqueta de patrimônio ou TAG do equipamento. O sistema
          lê o texto localmente (OCR) para localizar o ativo ou preencher os dados técnicos.
        </p>

        {/* Inputs ocultos (câmera traseira no celular/Android e galeria/arquivo) */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          aria-label="Capturar foto com câmera para OCR"
          className="hidden"
          data-testid="ocr-camera-input"
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          aria-label="Selecionar imagem da galeria para OCR"
          className="hidden"
          data-testid="ocr-gallery-input"
        />

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={ocrRunning || actionBusy}
            onClick={() => cameraInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
          >
            <Camera className="h-4 w-4" aria-hidden="true" />
            <span>Tirar foto (Câmera)</span>
          </button>

          <button
            type="button"
            disabled={ocrRunning || actionBusy}
            onClick={() => galleryInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
            <span>Enviar imagem</span>
          </button>
        </div>

        {/* Progresso real do OCR */}
        {ocrRunning && (
          <div
            className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2"
            role="status"
            aria-live="polite"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700">
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-[#0E5A6D]" aria-hidden="true" />
                {ocrStatus || 'Reconhecendo texto...'}
              </span>
              <span className="font-mono font-semibold text-[#0E5A6D] tabular-nums">
                {ocrProgress}%
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-[#0E5A6D] transition-all duration-150"
                style={{ width: `${ocrProgress}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950"
          >
            {error}
          </div>
        )}

        {/* Pré-visualização + Texto OCR editável */}
        {processedImage && (
          <div className="grid grid-cols-1 gap-3.5 border-t border-slate-200 pt-3 sm:grid-cols-5">
            <div className="sm:col-span-2 space-y-2">
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                <img
                  src={processedImage.dataUrl}
                  alt="Foto capturada para leitura OCR"
                  referrerPolicy="no-referrer"
                  className="aspect-[16/10] w-full object-contain p-1"
                />
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="truncate">{processedImage.fileName}</span>
                <span className="shrink-0 font-mono tabular-nums">
                  {formatFileSizeBR(processedImage.sizeBytes)}
                </span>
              </div>
              <button
                type="button"
                disabled={ocrRunning}
                onClick={() => void runOcrOnProcessed(processedImage)}
                className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reexecutar OCR</span>
              </button>
            </div>

            <div className="sm:col-span-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="ocr-recognized-text"
                  className="text-xs font-semibold text-slate-800"
                >
                  Texto reconhecido (editável)
                </label>
                {ocrConfidence !== null && (
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    Confiança OCR: {ocrConfidence}%
                  </span>
                )}
              </div>
              <textarea
                id="ocr-recognized-text"
                rows={4}
                value={ocrText}
                onChange={(e) => setOcrText(e.target.value)}
                placeholder="O texto lido da placa aparece aqui. Você pode corrigir qualquer caractere para refinar a identificação."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* Equipamentos correspondentes encontrados no banco local */}
        {mode !== 'prefill' && processedImage && !ocrRunning && (
          <div className="space-y-2 border-t border-slate-200 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Equipamentos encontrados ({matches.length})
              </h3>
              {canSavePhoto && matches.length > 0 && (
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={savePhotoChecked}
                    onChange={(e) => setSavePhotoChecked(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-[#0E5A6D]"
                  />
                  <span>Salvar esta foto OCR no equipamento</span>
                </label>
              )}
            </div>

            {matches.length === 0 ? (
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-600">
                Nenhum equipamento cadastrado correspondeu ao texto lido. Revise o texto acima ou
                cadastre um novo equipamento com os campos extraídos.
              </p>
            ) : (
              <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                {matches.slice(0, 5).map(({ equipment, score, reason, matchedValue }) => (
                  <li
                    key={equipment.id}
                    className="flex flex-col gap-2 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-mono font-bold text-[#0E5A6D]">
                          {equipment.code}
                        </span>
                        <span className="truncate font-medium text-slate-900">
                          {equipment.name}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {reason} (<span className="font-mono">{matchedValue}</span>) ·{' '}
                        <span className="font-mono tabular-nums">{score}%</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handlePick(equipment)}
                      className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#0E5A6D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50 whitespace-nowrap"
                    >
                      {mode === 'select' ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Selecionar equipamento</span>
                        </>
                      ) : (
                        <>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Abrir equipamento</span>
                        </>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Campos técnicos extraídos da placa */}
        {processedImage && !ocrRunning && hasExtractedFields && (
          <div className="space-y-1.5 border-t border-slate-200 pt-3">
            <h3 className="text-xs font-semibold text-slate-800">
              Campos técnicos extraídos da placa
            </h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs sm:grid-cols-3">
              {parsed.code && (
                <div>
                  <dt className="text-slate-500">Código</dt>
                  <dd className="font-mono font-semibold text-slate-900">{parsed.code}</dd>
                </div>
              )}
              {parsed.tag && (
                <div>
                  <dt className="text-slate-500">TAG</dt>
                  <dd className="font-mono font-semibold text-slate-900">{parsed.tag}</dd>
                </div>
              )}
              {parsed.manufacturer && (
                <div>
                  <dt className="text-slate-500">Fabricante</dt>
                  <dd className="font-medium text-slate-900">{parsed.manufacturer}</dd>
                </div>
              )}
              {parsed.model && (
                <div>
                  <dt className="text-slate-500">Modelo</dt>
                  <dd className="font-medium text-slate-900">{parsed.model}</dd>
                </div>
              )}
              {parsed.serialNumber && (
                <div>
                  <dt className="text-slate-500">Número de série</dt>
                  <dd className="font-mono font-semibold text-slate-900">{parsed.serialNumber}</dd>
                </div>
              )}
              {parsed.ipAddress && (
                <div>
                  <dt className="text-slate-500">Endereço IP</dt>
                  <dd className="font-mono font-semibold text-slate-900">{parsed.ipAddress}</dd>
                </div>
              )}
            </dl>
          </div>
        )}

        {/* Rodapé de ações */}
        <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-3 sm:flex-row sm:justify-between">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Fechar
          </button>

          <div className="flex flex-col gap-2 sm:flex-row">
            {mode === 'identify' &&
              canCreateEquipment &&
              processedImage &&
              !ocrRunning &&
              onCreateNewFromOcr && (
                <button
                  type="button"
                  onClick={handleCreateNew}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#0E5A6D] bg-white px-4 py-2 text-sm font-semibold text-[#0E5A6D] hover:bg-[#E6F2F5]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Cadastrar novo com estes dados</span>
                </button>
              )}

            {mode === 'prefill' && processedImage && !ocrRunning && onApplyPrefill && (
              <button
                type="button"
                onClick={handleApplyToForm}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B]"
              >
                <ScanText className="h-4 w-4" aria-hidden="true" />
                <span>Aplicar dados e anexar foto</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};
