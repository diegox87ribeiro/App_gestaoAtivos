import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  CornerDownRight,
  ExternalLink,
  Layers,
  Plus,
  Save,
  ScanBarcode,
  Trash2,
} from 'lucide-react';
import { ZodError } from 'zod';
import { useAuth } from '../../app/AuthContext';
import {
  EquipmentOcrModal,
  type OcrCapturePayload,
} from '../../components/shared/EquipmentOcrModal';
import {
  DraftPhotoPicker,
  type DraftPhotoItem,
} from '../../components/shared/PhotoGallerySection';
import { CollapsibleSection } from '../../components/ui/CollapsibleSection';
import { LoadingState } from '../../components/ui/EmptyState';
import { EquipmentStatusText } from '../../components/ui/StatusDisplay';
import { useToast } from '../../components/ui/ToastProvider';
import { getAvailableParentCandidates } from '../../domain/equipmentHierarchy';
import { EQUIPMENT_STATUSES, type EquipmentStatus } from '../../domain/enums';
import { attachmentService } from '../../services/AttachmentService';
import { equipmentService } from '../../services/EquipmentService';
import { useEquipmentList } from '../../services/queries';

interface EquipmentFormLocationState {
  ocrPrefill?: OcrCapturePayload;
}

interface DraftSubAssetItem {
  tempId: string;
  code: string;
  tag: string;
  name: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  ipAddress: string;
  operatingSystem: string;
  status: EquipmentStatus;
  description: string;
}

export const EquipmentFormPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const initialParentId = searchParams.get('parentId') ?? '';
  const locationState = useLocation().state as EquipmentFormLocationState | null;
  const isEditing = Boolean(id);
  const { session } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const allEquipment = useEquipmentList(session) ?? [];
  const parentCandidates = useMemo(
    () => getAvailableParentCandidates(id ?? null, allEquipment),
    [id, allEquipment],
  );

  const [loading, setLoading] = useState(isEditing);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ocrModalOpen, setOcrModalOpen] = useState(false);

  const [parentEquipmentId, setParentEquipmentId] = useState(isEditing ? '' : initialParentId);
  const [code, setCode] = useState('');
  const [tag, setTag] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<EquipmentStatus>('Ativo');

  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');

  const [productionLine, setProductionLine] = useState('');
  const [sector, setSector] = useState('');
  const [location, setLocation] = useState('');
  const [ipAddress, setIpAddress] = useState('');
  const [operatingSystem, setOperatingSystem] = useState('');
  const [draftPhotos, setDraftPhotos] = useState<DraftPhotoItem[]>([]);
  const [draftSubAssets, setDraftSubAssets] = useState<DraftSubAssetItem[]>([]);
  const [parentPrefilled, setParentPrefilled] = useState(false);

  const existingSubAssets = useMemo(
    () =>
      isEditing && id
        ? allEquipment
            .filter((e) => e.parentEquipmentId === id)
            .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR'))
        : [],
    [isEditing, id, allEquipment],
  );

  const addDraftSubAssetRow = () => {
    const seq = existingSubAssets.length + draftSubAssets.length + 1;
    const prefix = code.trim() ? `${code.trim()}-SUB` : 'SUB';
    const suggestedCode = `${prefix}${String(seq).padStart(2, '0')}`;
    setDraftSubAssets((prev) => [
      ...prev,
      {
        tempId: crypto.randomUUID(),
        code: suggestedCode,
        tag: '',
        name: '',
        manufacturer: '',
        model: '',
        serialNumber: '',
        ipAddress: '',
        operatingSystem: '',
        status: 'Ativo',
        description: '',
      },
    ]);
  };

  const updateDraftSubAsset = <K extends keyof DraftSubAssetItem>(
    tempId: string,
    field: K,
    value: DraftSubAssetItem[K],
  ) => {
    setDraftSubAssets((prev) =>
      prev.map((item) => (item.tempId === tempId ? { ...item, [field]: value } : item)),
    );
  };

  const removeDraftSubAsset = (tempId: string) => {
    setDraftSubAssets((prev) => prev.filter((item) => item.tempId !== tempId));
  };

  const applyOcrCapture = (capture: OcrCapturePayload) => {
    const { parsed, image, ocrText, ocrConfidence, barcodeValue } = capture;
    const scannedValue = (barcodeValue ?? parsed.tag ?? parsed.code ?? ocrText ?? '').trim();
    const filledFields: string[] = [];

    if (scannedValue) {
      setTag(scannedValue);
      filledFields.push('TAG');
      if (!code.trim()) {
        setCode(scannedValue);
        filledFields.push('Código');
      }
    }

    setDraftPhotos((prev) => [
      {
        tempId: crypto.randomUUID(),
        category: 'equipment_ocr',
        caption: scannedValue ? `Etiqueta Code 128 — ${scannedValue}` : 'Etiqueta Code 128',
        image,
        ocrText: scannedValue || null,
        ocrConfidence,
      },
      ...prev,
    ]);

    showToast(
      filledFields.length > 0
        ? `Código Code 128 aplicado (${filledFields.join(', ')}) e foto anexada.`
        : 'Foto da etiqueta Code 128 anexada ao equipamento.',
      'success'
    );
  };

  useEffect(() => {
    if (!isEditing && locationState?.ocrPrefill) {
      applyOcrCapture(locationState.ocrPrefill);
    }
    // Executa apenas na entrada via navegação com estado OCR
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isEditing || !initialParentId || parentPrefilled || allEquipment.length === 0) return;
    const parent = allEquipment.find((e) => e.id === initialParentId);
    if (!parent) return;
    setParentEquipmentId(parent.id);
    if (!productionLine) setProductionLine(parent.productionLine);
    if (!sector) setSector(parent.sector);
    if (!location) setLocation(parent.location);
    setParentPrefilled(true);
  }, [isEditing, initialParentId, parentPrefilled, allEquipment, productionLine, sector, location]);

  useEffect(() => {
    if (!isEditing || !id || !session) return;
    let cancelled = false;
    const load = async () => {
      try {
        const eq = await equipmentService.getById(session, id);
        if (!cancelled) {
          if (!eq) {
            setError('Equipamento não encontrado.');
          } else {
            setParentEquipmentId(eq.parentEquipmentId ?? '');
            setCode(eq.code);
            setTag(eq.tag);
            setName(eq.name);
            setDescription(eq.description);
            setStatus(eq.status);
            setManufacturer(eq.manufacturer);
            setModel(eq.model);
            setSerialNumber(eq.serialNumber);
            setProductionLine(eq.productionLine);
            setSector(eq.sector);
            setLocation(eq.location);
            setIpAddress(eq.ipAddress);
            setOperatingSystem(eq.operatingSystem);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Erro ao carregar equipamento.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [isEditing, id, session]);

  if (!session) return null;
  if (loading) return <LoadingState label="Carregando equipamento..." />;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Pre-validate inline aggregated sub-assets before saving parent
    if (draftSubAssets.length > 0) {
      const normalizedParentCode = code.trim().toUpperCase();
      const seenCodes = new Set<string>([normalizedParentCode]);
      for (let i = 0; i < draftSubAssets.length; i += 1) {
        const sub = draftSubAssets[i];
        const subCode = sub.code.trim();
        const subName = sub.name.trim();
        if (!subCode || !subName) {
          setError(
            `Preencha o Código e o Nome do sub-ativo agregado #${i + 1} (ou remova a linha vazia).`,
          );
          return;
        }
        const upperCode = subCode.toUpperCase();
        if (seenCodes.has(upperCode)) {
          setError(
            `O código "${subCode}" do sub-ativo #${i + 1} está duplicado com o equipamento pai ou outro sub-ativo.`,
          );
          return;
        }
        seenCodes.add(upperCode);
      }
    }

    setSubmitting(true);
    try {
      const payload = {
        parentEquipmentId: parentEquipmentId || null,
        code,
        tag,
        name,
        description,
        manufacturer,
        model,
        serialNumber,
        productionLine,
        sector,
        location,
        ipAddress,
        operatingSystem,
        status,
      };
      let savedEquipment;
      if (isEditing && id) {
        savedEquipment = await equipmentService.update(session, id, payload);
      } else {
        savedEquipment = await equipmentService.create(session, payload);
      }

      if (draftPhotos.length > 0) {
        await attachmentService.createBatch(
          session,
          draftPhotos.map((draft) => ({
            entityType: 'equipment',
            recordId: savedEquipment.id,
            category: draft.category,
            caption: draft.caption,
            fileName: draft.image.fileName,
            mimeType: draft.image.mimeType,
            width: draft.image.width,
            height: draft.image.height,
            sizeBytes: draft.image.sizeBytes,
            dataUrl: draft.image.dataUrl,
            thumbnailUrl: draft.image.thumbnailUrl,
            ocrText: draft.ocrText,
            ocrConfidence: draft.ocrConfidence,
          }))
        );
      }

      let createdSubCount = 0;
      if (draftSubAssets.length > 0) {
        for (const sub of draftSubAssets) {
          await equipmentService.create(session, {
            parentEquipmentId: savedEquipment.id,
            code: sub.code.trim(),
            tag: sub.tag.trim(),
            name: sub.name.trim(),
            manufacturer: sub.manufacturer.trim(),
            model: sub.model.trim(),
            serialNumber: sub.serialNumber.trim(),
            ipAddress: sub.ipAddress.trim(),
            operatingSystem: sub.operatingSystem.trim(),
            description: sub.description.trim(),
            productionLine: savedEquipment.productionLine,
            sector: savedEquipment.sector,
            location: savedEquipment.location,
            status: sub.status,
          });
          createdSubCount += 1;
        }
      }

      const subSuffix =
        createdSubCount > 0 ? ` com ${createdSubCount} sub-ativo(s) agregado(s)` : '';
      showToast(
        isEditing
          ? `Equipamento ${savedEquipment.code} atualizado localmente${subSuffix}.`
          : `Equipamento ${savedEquipment.code} cadastrado localmente${subSuffix}.`,
        'success'
      );
      navigate(`/equipment/${savedEquipment.id}`);
    } catch (err) {
      if (err instanceof ZodError) {
        setError(err.issues[0]?.message ?? 'Verifique os campos preenchidos.');
      } else {
        setError(err instanceof Error ? err.message : 'Erro ao salvar equipamento.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Link
            to={isEditing && id ? `/equipment/${id}` : '/equipment'}
            aria-label="Voltar"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {isEditing ? 'Editar equipamento' : 'Novo equipamento'}
            </h1>
            <p className="text-xs text-slate-500">
              Cadastro técnico local com leitura de etiqueta Code 128 e galeria offline.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setOcrModalOpen(true)}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#0E5A6D] bg-white px-4 py-2 text-xs font-semibold text-[#0E5A6D] hover:bg-[#E6F2F5] whitespace-nowrap"
          data-testid="equipment-form-code128-btn"
        >
          <ScanBarcode className="h-4 w-4" aria-hidden="true" />
          <span>Ler TAG (Code 128)</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <CollapsibleSection
          title="Identificação"
          subtitle="Código único entre ativos, TAG, nome e status operacional"
          defaultOpen
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="eq-code" className="block text-sm font-medium text-slate-700">
                Código *
              </label>
              <input
                id="eq-code"
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Ex.: MQ-001"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="eq-tag" className="block text-sm font-medium text-slate-700">
                TAG
              </label>
              <input
                id="eq-tag"
                type="text"
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                placeholder="Ex.: TAG-MQ001"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="eq-name" className="block text-sm font-medium text-slate-700">
                Nome do equipamento *
              </label>
              <input
                id="eq-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Máquina CNC Usinagem 01"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="eq-status" className="block text-sm font-medium text-slate-700">
                Status *
              </label>
              <select
                id="eq-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as EquipmentStatus)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              >
                {EQUIPMENT_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="eq-parent" className="block text-sm font-medium text-slate-700">
                Equipamento pai (opcional — sub-ativo)
              </label>
              <select
                id="eq-parent"
                data-testid="equipment-form-parent-select"
                value={parentEquipmentId}
                onChange={(e) => setParentEquipmentId(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              >
                <option value="">Nenhum (equipamento principal)</option>
                {parentCandidates.map((cand) => (
                  <option key={cand.id} value={cand.id}>
                    {cand.code} — {cand.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="eq-description"
                className="block text-sm font-medium text-slate-700"
              >
                Descrição
              </label>
              <textarea
                id="eq-description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title="Dados técnicos"
          subtitle="Fabricante, modelo e número de série"
          defaultOpen
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="eq-manufacturer"
                className="block text-sm font-medium text-slate-700"
              >
                Fabricante
              </label>
              <input
                id="eq-manufacturer"
                type="text"
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="eq-model" className="block text-sm font-medium text-slate-700">
                Modelo
              </label>
              <input
                id="eq-model"
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="eq-serial" className="block text-sm font-medium text-slate-700">
                Número de série
              </label>
              <input
                id="eq-serial"
                type="text"
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title="Localização e rede"
          subtitle="Linha de produção, setor, endereço IP e sistema operacional"
          defaultOpen
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="eq-line" className="block text-sm font-medium text-slate-700">
                Linha de produção
              </label>
              <input
                id="eq-line"
                type="text"
                value={productionLine}
                onChange={(e) => setProductionLine(e.target.value)}
                placeholder="Ex.: Linha A"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="eq-sector" className="block text-sm font-medium text-slate-700">
                Setor
              </label>
              <input
                id="eq-sector"
                type="text"
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                placeholder="Ex.: Usinagem"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label
                htmlFor="eq-location"
                className="block text-sm font-medium text-slate-700"
              >
                Localização física
              </label>
              <input
                id="eq-location"
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Ex.: Galpão 1 · Baia 02"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="eq-ip" className="block text-sm font-medium text-slate-700">
                Endereço IP
              </label>
              <input
                id="eq-ip"
                type="text"
                value={ipAddress}
                onChange={(e) => setIpAddress(e.target.value)}
                placeholder="Ex.: 10.20.1.11"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="eq-os" className="block text-sm font-medium text-slate-700">
                Sistema operacional / Controlador
              </label>
              <input
                id="eq-os"
                type="text"
                value={operatingSystem}
                onChange={(e) => setOperatingSystem(e.target.value)}
                placeholder="Ex.: Siemens SINUMERIK 840D"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title={`Ativos agregados / Sub-ativos (${existingSubAssets.length + draftSubAssets.length})`}
          subtitle="Cadastre múltiplos componentes, CLPs, inversores, sensores ou motores agregados diretamente dentro deste equipamento"
          defaultOpen
        >
          <div className="space-y-4" data-testid="equipment-form-subassets-section">
            {existingSubAssets.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Sub-ativos já vinculados ({existingSubAssets.length})
                </p>
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/50">
                  {existingSubAssets.map((sub) => (
                    <li
                      key={sub.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <CornerDownRight
                          className="h-3.5 w-3.5 shrink-0 text-slate-400"
                          aria-hidden="true"
                        />
                        <span className="font-mono font-bold text-[#0E5A6D]">{sub.code}</span>
                        {sub.tag && <span className="font-mono text-slate-500">({sub.tag})</span>}
                        <span className="font-medium text-slate-900 truncate">{sub.name}</span>
                        <EquipmentStatusText status={sub.status} />
                      </div>
                      <Link
                        to={`/equipment/${sub.id}`}
                        className="inline-flex items-center gap-1 font-medium text-[#0E5A6D] hover:underline"
                      >
                        <span>Abrir</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {draftSubAssets.length > 0 && (
              <div className="space-y-3">
                {draftSubAssets.map((sub, idx) => (
                  <div
                    key={sub.tempId}
                    data-testid={`draft-subasset-card-${idx}`}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                        <Layers className="h-3.5 w-3.5 text-[#0E5A6D]" aria-hidden="true" />
                        <span>Novo sub-ativo agregado #{idx + 1}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeDraftSubAsset(sub.tempId)}
                        aria-label={`Remover sub-ativo #${idx + 1}`}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-md px-2 text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remover</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label
                          htmlFor={`draft-sub-code-${idx}`}
                          className="block text-xs font-medium text-slate-700"
                        >
                          Código *
                        </label>
                        <input
                          id={`draft-sub-code-${idx}`}
                          data-testid={`draft-sub-code-${idx}`}
                          type="text"
                          required
                          value={sub.code}
                          onChange={(e) => updateDraftSubAsset(sub.tempId, 'code', e.target.value)}
                          placeholder="Ex.: MQ-001-SUB01"
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`draft-sub-tag-${idx}`}
                          className="block text-xs font-medium text-slate-700"
                        >
                          TAG (Code 128)
                        </label>
                        <input
                          id={`draft-sub-tag-${idx}`}
                          data-testid={`draft-sub-tag-${idx}`}
                          type="text"
                          value={sub.tag}
                          onChange={(e) => updateDraftSubAsset(sub.tempId, 'tag', e.target.value)}
                          placeholder="Ex.: 10000620"
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`draft-sub-status-${idx}`}
                          className="block text-xs font-medium text-slate-700"
                        >
                          Status
                        </label>
                        <select
                          id={`draft-sub-status-${idx}`}
                          value={sub.status}
                          onChange={(e) =>
                            updateDraftSubAsset(
                              sub.tempId,
                              'status',
                              e.target.value as EquipmentStatus,
                            )
                          }
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
                        >
                          {EQUIPMENT_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-3">
                        <label
                          htmlFor={`draft-sub-name-${idx}`}
                          className="block text-xs font-medium text-slate-700"
                        >
                          Nome do sub-ativo *
                        </label>
                        <input
                          id={`draft-sub-name-${idx}`}
                          data-testid={`draft-sub-name-${idx}`}
                          type="text"
                          required
                          value={sub.name}
                          onChange={(e) => updateDraftSubAsset(sub.tempId, 'name', e.target.value)}
                          placeholder="Ex.: Inversor de Frequência WEG CFW500 / CLP Siemens"
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`draft-sub-manufacturer-${idx}`}
                          className="block text-xs font-medium text-slate-700"
                        >
                          Fabricante
                        </label>
                        <input
                          id={`draft-sub-manufacturer-${idx}`}
                          type="text"
                          value={sub.manufacturer}
                          onChange={(e) =>
                            updateDraftSubAsset(sub.tempId, 'manufacturer', e.target.value)
                          }
                          placeholder="Ex.: WEG / Siemens"
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`draft-sub-model-${idx}`}
                          className="block text-xs font-medium text-slate-700"
                        >
                          Modelo
                        </label>
                        <input
                          id={`draft-sub-model-${idx}`}
                          type="text"
                          value={sub.model}
                          onChange={(e) =>
                            updateDraftSubAsset(sub.tempId, 'model', e.target.value)
                          }
                          placeholder="Ex.: CFW500"
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`draft-sub-serial-${idx}`}
                          className="block text-xs font-medium text-slate-700"
                        >
                          Nº de série
                        </label>
                        <input
                          id={`draft-sub-serial-${idx}`}
                          type="text"
                          value={sub.serialNumber}
                          onChange={(e) =>
                            updateDraftSubAsset(sub.tempId, 'serialNumber', e.target.value)
                          }
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`draft-sub-ip-${idx}`}
                          className="block text-xs font-medium text-slate-700"
                        >
                          Endereço IP
                        </label>
                        <input
                          id={`draft-sub-ip-${idx}`}
                          type="text"
                          value={sub.ipAddress}
                          onChange={(e) =>
                            updateDraftSubAsset(sub.tempId, 'ipAddress', e.target.value)
                          }
                          placeholder="Ex.: 10.20.1.25"
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor={`draft-sub-os-${idx}`}
                          className="block text-xs font-medium text-slate-700"
                        >
                          Controlador / Sistema operacional
                        </label>
                        <input
                          id={`draft-sub-os-${idx}`}
                          type="text"
                          value={sub.operatingSystem}
                          onChange={(e) =>
                            updateDraftSubAsset(sub.tempId, 'operatingSystem', e.target.value)
                          }
                          placeholder="Ex.: Firmware v4.2 / Siemens S7-1200"
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label
                          htmlFor={`draft-sub-desc-${idx}`}
                          className="block text-xs font-medium text-slate-700"
                        >
                          Observação técnica
                        </label>
                        <input
                          id={`draft-sub-desc-${idx}`}
                          type="text"
                          value={sub.description}
                          onChange={(e) =>
                            updateDraftSubAsset(sub.tempId, 'description', e.target.value)
                          }
                          placeholder="Função ou especificação resumida do sub-ativo"
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-500">
                Linha, setor e localização física do equipamento pai são herdados automaticamente
                por cada sub-ativo adicionado aqui.
              </p>
              <button
                type="button"
                onClick={addDraftSubAssetRow}
                data-testid="form-add-subasset-row-btn"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#0E5A6D] bg-white px-3.5 py-2 text-xs font-semibold text-[#0E5A6D] hover:bg-[#E6F2F5]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Adicionar sub-ativo</span>
              </button>
            </div>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title={`Fotos do equipamento e etiquetas Code 128 (${draftPhotos.length} pendente${draftPhotos.length === 1 ? '' : 's'})`}
          subtitle="Fotos capturadas aqui serão salvas localmente no equipamento ao confirmar"
          defaultOpen={draftPhotos.length > 0}
        >
          <DraftPhotoPicker
            entityType="equipment"
            items={draftPhotos}
            onChange={setDraftPhotos}
          />
        </CollapsibleSection>

        <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
          <Link
            to={isEditing && id ? `/equipment/${id}` : '/equipment'}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0E5A6D] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{submitting ? 'Salvando...' : 'Salvar equipamento'}</span>
          </button>
        </div>
      </form>

      <EquipmentOcrModal
        open={ocrModalOpen}
        onClose={() => setOcrModalOpen(false)}
        mode="prefill"
        onApplyPrefill={applyOcrCapture}
      />
    </div>
  );
};
