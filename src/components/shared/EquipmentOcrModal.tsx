import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Barcode,
  Camera,
  CheckCircle2,
  Loader2,
  Plus,
  RefreshCw,
  ScanBarcode,
  Upload,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../data/db';
import type { Equipment } from '../../domain/types';
import {
  matchEquipmentFromBarcode,
  normalizeBarcodeValue,
  type BarcodeEquipmentMatch,
} from '../../domain/code128';
import type { ParsedEquipmentOcr } from '../../domain/ocrParser';
import {
  decodeCode128FromFile,
  decodeCode128FromVideoFrame,
  type Code128DecodeResult,
} from '../../services/barcodeService';
import {
  formatFileSizeBR,
  processImageFile,
  type ProcessedImageResult,
} from '../../services/imageProcessor';
import { Code128Barcode } from './Code128Barcode';

export interface OcrCapturePayload {
  image: ProcessedImageResult;
  ocrText: string;
  ocrConfidence: number;
  parsed: ParsedEquipmentOcr;
  barcodeValue?: string;
  barcodeFormat?: 'CODE_128';
}

interface EquipmentOcrModalProps {
  open: boolean;
  onClose: () => void;
  /**
   * 'identify' = locate equipment from tag photo or create new
   * 'select' = locate and select equipment in multi-select
   * 'prefill' = apply scanned Code 128 TAG to equipment form or attach tag photo
   */
  mode: 'identify' | 'select' | 'prefill';
  equipmentList?: Equipment[];
  canSavePhoto?: boolean;
  canCreateEquipment?: boolean;
  onPickEquipment?: (
    equipment: Equipment,
    capture: OcrCapturePayload | null,
    savePhoto: boolean,
  ) => void | Promise<void>;
  onApplyPrefill?: (capture: OcrCapturePayload) => void;
  onCreateNewFromOcr?: (capture: OcrCapturePayload) => void;
}

export const EquipmentOcrModal: React.FC<EquipmentOcrModalProps> = ({
  open,
  onClose,
  mode,
  equipmentList: propEquipmentList,
  canSavePhoto = true,
  canCreateEquipment = false,
  onPickEquipment,
  onApplyPrefill,
  onCreateNewFromOcr,
}) => {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const scanningFrameRef = useRef(false);

  const [processed, setProcessed] = useState<ProcessedImageResult | null>(null);
  const [barcodeValue, setBarcodeValue] = useState('');
  const [decodeInfo, setDecodeInfo] = useState<Code128DecodeResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState('');
  const [scanProgress, setScanProgress] = useState(0);
  const [scanError, setScanError] = useState<string | null>(null);
  const [noBarcodeFound, setNoBarcodeFound] = useState(false);
  const [shouldAttachPhoto, setShouldAttachPhoto] = useState(canSavePhoto);
  const [liveCameraActive, setLiveCameraActive] = useState(false);

  const liveEquipment = useLiveQuery(
    async () =>
      propEquipmentList
        ? []
        : (await db.equipment.toArray()).filter((e: Equipment) => !e.deletedAt),
    [Boolean(propEquipmentList)],
    [] as Equipment[],
  );

  const allEquipment = propEquipmentList ?? liveEquipment;

  const stopLiveCamera = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    scanningFrameRef.current = false;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setLiveCameraActive(false);
  }, []);

  useEffect(() => {
    if (!open) {
      stopLiveCamera();
    }
  }, [open, stopLiveCamera]);

  useEffect(() => {
    return () => {
      stopLiveCamera();
    };
  }, [stopLiveCamera]);

  const resetState = useCallback(() => {
    stopLiveCamera();
    setProcessed(null);
    setBarcodeValue('');
    setDecodeInfo(null);
    setScanning(false);
    setScanStatus('');
    setScanProgress(0);
    setScanError(null);
    setNoBarcodeFound(false);
    setShouldAttachPhoto(canSavePhoto);
  }, [canSavePhoto, stopLiveCamera]);

  const handleClose = () => {
    resetState();
    onClose();
  };

  const captureVideoSnapshot = async (video: HTMLVideoElement): Promise<ProcessedImageResult | null> => {
    if (!video.videoWidth || !video.videoHeight) return null;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9),
    );
    if (!blob) return null;

    const file = new File([blob], `tag-code128-${Date.now()}.jpg`, { type: 'image/jpeg' });
    return processImageFile(file);
  };

  const startLiveCamera = async () => {
    setScanError(null);
    setNoBarcodeFound(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setScanError('Câmera ao vivo indisponível neste navegador. Use "Tirar foto" ou "Enviar imagem".');
      return;
    }

    try {
      stopLiveCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setLiveCameraActive(true);

      window.setTimeout(async () => {
        const video = videoRef.current;
        if (!video || !streamRef.current) return;
        video.srcObject = streamRef.current;
        try {
          await video.play();
        } catch {
          // ignore autoplay race
        }

        scanTimerRef.current = window.setInterval(async () => {
          if (scanningFrameRef.current || !videoRef.current || videoRef.current.readyState < 2) {
            return;
          }
          scanningFrameRef.current = true;
          try {
            const decoded = await decodeCode128FromVideoFrame(videoRef.current);
            if (decoded?.value) {
              const snapshot = await captureVideoSnapshot(videoRef.current);
              stopLiveCamera();
              if (snapshot) {
                setProcessed(snapshot);
              }
              setBarcodeValue(decoded.value);
              setDecodeInfo(decoded);
              setNoBarcodeFound(false);
              setScanError(null);
            }
          } catch {
            // keep scanning frames
          } finally {
            scanningFrameRef.current = false;
          }
        }, 280);
      }, 60);
    } catch (err) {
      stopLiveCamera();
      setScanError(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Permissão de câmera negada. Libere o acesso ou envie uma foto da etiqueta.'
          : 'Não foi possível abrir a câmera ao vivo. Use "Tirar foto" ou "Enviar imagem".',
      );
    }
  };

  const handleFile = async (file: File) => {
    stopLiveCamera();
    setScanError(null);
    setNoBarcodeFound(false);
    setDecodeInfo(null);
    setBarcodeValue('');
    setScanning(true);
    setScanProgress(10);
    setScanStatus('Lendo código de barras Code 128...');

    try {
      // Decode directly from original uncompressed File so thin Code 128 bars stay sharp.
      // Process lightweight attachment in parallel for IndexedDB storage and preview.
      const [img, decoded] = await Promise.all([
        processImageFile(file),
        decodeCode128FromFile(file, (p) => {
          setScanStatus(p.status);
          setScanProgress(p.progress);
        }),
      ]);

      setProcessed(img);

      if (decoded?.value) {
        setBarcodeValue(decoded.value);
        setDecodeInfo(decoded);
        setNoBarcodeFound(false);
      } else {
        setBarcodeValue('');
        setDecodeInfo(null);
        setNoBarcodeFound(true);
      }
    } catch (err) {
      setScanError(
        err instanceof Error
          ? err.message
          : 'Falha ao processar a imagem para leitura do código de barras Code 128.',
      );
    } finally {
      setScanning(false);
    }
  };

  const handleInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await handleFile(file);
  };

  const normalizedBarcode = useMemo(() => normalizeBarcodeValue(barcodeValue), [barcodeValue]);

  const matches: BarcodeEquipmentMatch[] = useMemo(() => {
    if (!normalizedBarcode) return [];
    return matchEquipmentFromBarcode(normalizedBarcode, allEquipment);
  }, [normalizedBarcode, allEquipment]);

  const buildCapturePayload = (): OcrCapturePayload | null => {
    const cleaned = barcodeValue.trim();
    if (!cleaned || !processed) return null;

    const parsed: ParsedEquipmentOcr = {
      rawText: cleaned,
      code: cleaned,
      tag: cleaned,
      name: '',
      manufacturer: '',
      model: '',
      serialNumber: '',
      ipAddress: '',
      detectedTokens: [cleaned],
    };

    return {
      image: processed,
      ocrText: cleaned,
      ocrConfidence: decodeInfo ? 100 : 95,
      parsed,
      barcodeValue: cleaned,
      barcodeFormat: 'CODE_128',
    };
  };

  if (!open) return null;

  const isLookupMode = mode === 'identify' || mode === 'select';
  const modalTitle =
    mode === 'prefill'
      ? 'Ler Etiqueta Code 128'
      : mode === 'select'
        ? 'Selecionar Equipamento via Code 128'
        : 'Apontar Equipamento via Code 128';

  const canApply = Boolean(barcodeValue.trim() && processed);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
      data-testid="code128-scanner-modal"
    >
      <div className="w-full sm:max-w-2xl max-h-[94dvh] flex flex-col rounded-t-2xl sm:rounded-xl bg-white shadow-xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-lg bg-[#0E5A6D] text-white flex items-center justify-center shrink-0">
              <ScanBarcode className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
                {modalTitle}
              </h2>
              <p className="text-xs text-slate-500">
                Reconhecimento exclusivo de código de barras Code 128 — 100% offline
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="h-9 w-9 rounded-lg inline-flex items-center justify-center text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
            aria-label="Fechar leitor Code 128"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Hidden file inputs */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleInputChange}
          className="hidden"
          data-testid="ocr-camera-input"
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          onChange={handleInputChange}
          className="hidden"
          data-testid="ocr-gallery-input"
        />

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Initial capture state */}
          {!processed && !liveCameraActive && !scanning && (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center space-y-4">
              <div className="mx-auto h-12 w-12 rounded-xl bg-[#E6F2F5] text-[#0E5A6D] flex items-center justify-center border border-[#0E5A6D]/20">
                <Barcode className="h-6 w-6" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <p className="text-sm font-semibold text-slate-900">
                  Escaneie ou fotografe o código de barras Code 128
                </p>
                <p className="text-xs text-slate-600">
                  O sistema decodifica exclusivamente as barras Code 128 (horizontal ou vertical),
                  ignorando textos e logotipos ao redor da etiqueta.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={startLiveCamera}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0B4A5B] min-h-[44px]"
                  data-testid="code128-live-camera-btn"
                >
                  <Video className="h-4 w-4" />
                  Ler ao vivo (Câmera)
                </button>
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[44px]"
                >
                  <Camera className="h-4 w-4" />
                  Tirar foto
                </button>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[44px]"
                >
                  <Upload className="h-4 w-4" />
                  Enviar imagem
                </button>
              </div>
            </div>
          )}

          {/* Live Camera Scanner */}
          {liveCameraActive && (
            <div className="space-y-3">
              <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-slate-950 aspect-video">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="w-full h-full object-cover"
                />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-4/5 max-w-sm h-28 rounded-lg border-2 border-teal-400/90 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)] relative">
                    <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-0.5 bg-red-500/80" />
                  </div>
                </div>
                <div className="absolute bottom-2.5 inset-x-3 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-950/80 px-2.5 py-1 text-xs font-medium text-white">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-400" />
                    Aponte para o código de barras Code 128
                  </span>
                  <button
                    type="button"
                    onClick={stopLiveCamera}
                    className="inline-flex items-center gap-1.5 rounded-md bg-white/95 px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-white"
                  >
                    <VideoOff className="h-3.5 w-3.5" />
                    Parar
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    stopLiveCamera();
                    cameraInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Tirar foto
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopLiveCamera();
                    galleryInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Enviar imagem
                </button>
              </div>
            </div>
          )}

          {/* Scanning Progress */}
          {scanning && (
            <div className="rounded-xl border border-[#0E5A6D]/25 bg-[#E6F2F5]/60 p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-[#0E5A6D]">
                <span className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {scanStatus || 'Decodificando código de barras Code 128...'}
                </span>
                <span>{scanProgress}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#0E5A6D]/15 overflow-hidden">
                <div
                  className="h-full bg-[#0E5A6D] transition-all duration-200"
                  style={{ width: `${Math.max(10, scanProgress)}%` }}
                />
              </div>
            </div>
          )}

          {/* Error alert */}
          {scanError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
              <span>{scanError}</span>
            </div>
          )}

          {/* Captured image + Decoded Code 128 result */}
          {processed && !scanning && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                {/* Image preview */}
                <div className="sm:col-span-5 space-y-2">
                  <div className="relative rounded-lg overflow-hidden border border-slate-200 bg-slate-900 aspect-[4/3]">
                    <img
                      src={processed.dataUrl}
                      alt="Etiqueta Code 128 fotografada"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      {processed.width}×{processed.height} • {formatFileSizeBR(processed.sizeBytes)}
                    </span>
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="inline-flex items-center gap-1 font-medium text-[#0E5A6D] hover:underline"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Trocar foto
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={startLiveCamera}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Video className="h-3.5 w-3.5" />
                      Ao vivo
                    </button>
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      Nova foto
                    </button>
                  </div>
                </div>

                {/* Code 128 Decoded Result ONLY */}
                <div className="sm:col-span-7 space-y-3">
                  {decodeInfo ? (
                    <div
                      className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 flex items-center gap-2 text-xs text-emerald-900"
                      data-testid="code128-decode-success"
                    >
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      <span className="font-medium">
                        Código de barras <strong>Code 128</strong> reconhecido com sucesso
                      </span>
                    </div>
                  ) : noBarcodeFound ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 flex items-start gap-2 text-xs text-amber-900">
                      <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        Nenhum código de barras Code 128 nítido foi detectado nesta foto. Aproxime a
                        câmera da etiqueta ou informe o código manualmente abaixo.
                      </span>
                    </div>
                  ) : null}

                  <div>
                    <label
                      htmlFor="code128-decoded-value"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      TAG / Código lido (Code 128)
                    </label>
                    <input
                      id="code128-decoded-value"
                      type="text"
                      value={barcodeValue}
                      onChange={(e) => {
                        setBarcodeValue(e.target.value);
                        if (e.target.value.trim()) setNoBarcodeFound(false);
                      }}
                      placeholder="Ex.: 10000606"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base font-mono font-bold tracking-wider text-slate-900 focus:border-[#0E5A6D] focus:outline-none focus:ring-2 focus:ring-[#0E5A6D]/20"
                      data-testid="code128-decoded-input"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      Leitura restrita ao código de barras Code 128 (textos externos são ignorados).
                    </p>
                  </div>

                  {barcodeValue.trim().length > 0 && (
                    <Code128Barcode
                      value={barcodeValue.trim()}
                      barHeight={40}
                      moduleWidth={1.6}
                      showActions={false}
                      compact
                    />
                  )}

                  {canSavePhoto && isLookupMode && (
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none pt-0.5">
                      <input
                        type="checkbox"
                        checked={shouldAttachPhoto}
                        onChange={(e) => setShouldAttachPhoto(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-[#0E5A6D] focus:ring-[#0E5A6D]"
                      />
                      Salvar foto da etiqueta na galeria do equipamento
                    </label>
                  )}
                </div>
              </div>

              {/* Matching Equipment (identify / select modes) */}
              {isLookupMode && barcodeValue.trim().length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                      Equipamentos correspondentes ({matches.length})
                    </h3>
                    {matches.length > 0 && (
                      <span className="text-[11px] text-emerald-700 font-medium">
                        Clique para selecionar
                      </span>
                    )}
                  </div>

                  {matches.length === 0 ? (
                    <div className="rounded-lg border border-slate-200 bg-white p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <p className="text-xs text-slate-600">
                        Nenhum equipamento cadastrado com a TAG{' '}
                        <strong className="font-mono text-slate-900">{barcodeValue.trim()}</strong>.
                      </p>
                      {canCreateEquipment && onCreateNewFromOcr && canApply && (
                        <button
                          type="button"
                          onClick={() => {
                            const payload = buildCapturePayload();
                            if (!payload) return;
                            onCreateNewFromOcr(payload);
                            handleClose();
                          }}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0E5A6D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B4A5B] shrink-0 min-h-[38px]"
                          data-testid="code128-create-new-btn"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Cadastrar novo com esta TAG
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {matches.slice(0, 5).map(({ equipment, score, matchedFields }) => (
                        <button
                          key={equipment.id}
                          type="button"
                          onClick={() => {
                            const payload = buildCapturePayload();
                            void onPickEquipment?.(equipment, payload, shouldAttachPhoto && canSavePhoto);
                            handleClose();
                          }}
                          className="w-full text-left rounded-lg border border-slate-200 bg-white p-3 hover:border-[#0E5A6D] hover:bg-[#E6F2F5]/40 transition-colors flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-xs font-bold text-[#0E5A6D] bg-[#E6F2F5] border border-[#0E5A6D]/20 px-1.5 py-0.5 rounded">
                                {equipment.tag || equipment.code}
                              </span>
                              <span className="text-sm font-semibold text-slate-900 truncate">
                                {equipment.name}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 truncate mt-0.5">
                              {[equipment.manufacturer, equipment.model, equipment.sector, equipment.productionLine]
                                .filter(Boolean)
                                .join(' • ') || 'Sem detalhes adicionais'}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="inline-flex items-center rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                              {score >= 95 ? 'Exato' : `${score}%`}
                            </span>
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              {matchedFields.join(', ')}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 min-h-[40px]"
          >
            Cancelar
          </button>

          <div className="flex items-center gap-2">
            {isLookupMode && canCreateEquipment && onCreateNewFromOcr && canApply && matches.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const payload = buildCapturePayload();
                  if (!payload) return;
                  onCreateNewFromOcr(payload);
                  handleClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0E5A6D] bg-white px-3.5 py-2 text-sm font-semibold text-[#0E5A6D] hover:bg-[#E6F2F5] min-h-[40px]"
              >
                <Plus className="h-4 w-4" />
                Cadastrar novo
              </button>
            )}

            {mode === 'prefill' && onApplyPrefill && canApply && (
              <button
                type="button"
                onClick={() => {
                  const payload = buildCapturePayload();
                  if (!payload) return;
                  onApplyPrefill(payload);
                  handleClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] min-h-[40px]"
                data-testid="code128-apply-btn"
              >
                <CheckCircle2 className="h-4 w-4" />
                Aplicar TAG Code 128
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
