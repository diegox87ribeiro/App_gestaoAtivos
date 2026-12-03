import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Download,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  ScanText,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDeleteModal, Modal } from '../ui/Modal';
import { useToast } from '../ui/ToastProvider';
import {
  ACTIVITY_PHOTO_CATEGORIES,
  ATTACHMENT_CATEGORY_LABELS,
  EQUIPMENT_PHOTO_CATEGORIES,
  type AttachmentCategory,
} from '../../domain/enums';
import { formatDateTimeBR } from '../../domain/rules';
import type {
  AttachmentEntityType,
  LocalSession,
  MediaAttachment,
} from '../../domain/types';
import { attachmentService } from '../../services/AttachmentService';
import {
  formatFileSizeBR,
  processImageFile,
  type ProcessedImageResult,
} from '../../services/imageProcessor';

export interface DraftPhotoItem {
  tempId: string;
  category: AttachmentCategory;
  caption: string;
  image: ProcessedImageResult;
  ocrText: string | null;
  ocrConfidence: number | null;
}

interface PhotoGallerySectionProps {
  session: LocalSession;
  entityType: AttachmentEntityType;
  recordId: string;
  attachments: readonly MediaAttachment[];
  canEdit: boolean;
  userNameMap?: ReadonlyMap<string, string>;
  onOpenOcr?: () => void;
}

/**
 * Seção de registro fotográfico offline para Equipamentos e Atividades.
 * Permite captura direta pela câmera, envio da galeria, filtro por etapa,
 * visualização em tela cheia (lightbox), download e exclusão lógica auditada.
 */
export const PhotoGallerySection: React.FC<PhotoGallerySectionProps> = ({
  session,
  entityType,
  recordId,
  attachments,
  canEdit,
  userNameMap,
  onOpenOcr,
}) => {
  const { showToast } = useToast();
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const categories =
    entityType === 'activities' ? ACTIVITY_PHOTO_CATEGORIES : EQUIPMENT_PHOTO_CATEGORIES;
  const defaultCategory: AttachmentCategory =
    entityType === 'activities' ? 'activity_during' : 'equipment_photo';

  const [selectedCategory, setSelectedCategory] = useState<AttachmentCategory>(defaultCategory);
  const [caption, setCaption] = useState('');
  const [filterCategory, setFilterCategory] = useState<AttachmentCategory | 'all'>('all');
  const [uploading, setUploading] = useState(false);

  const [previewItem, setPreviewItem] = useState<MediaAttachment | null>(null);
  const [editCaption, setEditCaption] = useState('');
  const [savingCaption, setSavingCaption] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MediaAttachment | null>(null);

  const filtered = useMemo(() => {
    if (filterCategory === 'all') return attachments;
    return attachments.filter((a) => a.category === filterCategory);
  }, [attachments, filterCategory]);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    setUploading(true);
    try {
      const processedList = await Promise.all(files.map((f) => processImageFile(f)));
      await attachmentService.createBatch(
        session,
        processedList.map((img) => ({
          entityType,
          recordId,
          category: selectedCategory,
          caption: caption.trim(),
          fileName: img.fileName,
          mimeType: img.mimeType,
          width: img.width,
          height: img.height,
          sizeBytes: img.sizeBytes,
          dataUrl: img.dataUrl,
          thumbnailUrl: img.thumbnailUrl,
        }))
      );
      setCaption('');
      showToast(
        processedList.length === 1
          ? 'Foto salva localmente no registro.'
          : `${processedList.length} fotos salvas localmente no registro.`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar foto.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const openLightbox = (item: MediaAttachment) => {
    setPreviewItem(item);
    setEditCaption(item.caption);
  };

  const handleSaveCaption = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!previewItem) return;
    setSavingCaption(true);
    try {
      const updated = await attachmentService.updateCaption(session, previewItem.id, editCaption);
      setPreviewItem(updated);
      showToast('Legenda atualizada.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar legenda.', 'error');
    } finally {
      setSavingCaption(false);
    }
  };

  const handleDownload = (item: MediaAttachment) => {
    const link = document.createElement('a');
    link.href = item.dataUrl;
    link.download = item.fileName || `ims-foto-${item.id.slice(0, 8)}.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const sectionTitle =
    entityType === 'activities'
      ? `Fotos da atividade (${attachments.length})`
      : `Fotos e placas OCR do equipamento (${attachments.length})`;

  return (
    <section
      className="rounded-xl border border-slate-200 bg-white"
      data-testid={`photo-gallery-${entityType}`}
    >
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">{sectionTitle}</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Armazenadas localmente no dispositivo (IndexedDB) com auditoria e fila de sincronização.
          </p>
        </div>

        {/* Filtro segmentado funcional */}
        {attachments.length > 0 && (
          <div
            className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
            role="group"
            aria-label="Filtrar fotos por categoria"
          >
            <button
              type="button"
              onClick={() => setFilterCategory('all')}
              className={`min-h-[34px] rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                filterCategory === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Todas ({attachments.length})
            </button>
            {categories.map((cat) => {
              const count = attachments.filter((a) => a.category === cat).length;
              if (count === 0) return null;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFilterCategory(cat)}
                  className={`min-h-[34px] rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    filterCategory === cat
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {ATTACHMENT_CATEGORY_LABELS[cat]} ({count})
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Barra de captura / envio de fotos */}
      {canEdit && (
        <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-4 space-y-3">
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFilesSelected}
            aria-label="Tirar foto com a câmera"
            className="hidden"
            data-testid={`photo-camera-input-${entityType}`}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleFilesSelected}
            aria-label="Selecionar fotos da galeria"
            className="hidden"
            data-testid={`photo-gallery-input-${entityType}`}
          />

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
            <div className="sm:col-span-3">
              <label
                htmlFor={`photo-cat-${entityType}`}
                className="block text-xs font-medium text-slate-600"
              >
                Categoria
              </label>
              <select
                id={`photo-cat-${entityType}`}
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value as AttachmentCategory)}
                disabled={uploading}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {ATTACHMENT_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-9">
              <label
                htmlFor={`photo-caption-${entityType}`}
                className="block text-xs font-medium text-slate-600"
              >
                Legenda (opcional)
              </label>
              <input
                id={`photo-caption-${entityType}`}
                type="text"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                disabled={uploading}
                placeholder={
                  entityType === 'activities'
                    ? 'Ex.: Painel elétrico antes da substituição do relé'
                    : 'Ex.: Placa de identificação traseira do motor'
                }
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={uploading}
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50 whitespace-nowrap"
            >
              {uploading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Camera className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{uploading ? 'Processando...' : 'Tirar foto'}</span>
            </button>

            <button
              type="button"
              disabled={uploading}
              onClick={() => galleryInputRef.current?.click()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <ImagePlus className="h-4 w-4" aria-hidden="true" />
              <span>Anexar imagem</span>
            </button>

            {entityType === 'equipment' && onOpenOcr && (
              <button
                type="button"
                disabled={uploading}
                onClick={onOpenOcr}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#0E5A6D]/40 bg-white px-4 py-2 text-xs font-semibold text-[#0E5A6D] hover:bg-[#E6F2F5] disabled:opacity-50 whitespace-nowrap"
              >
                <ScanText className="h-4 w-4" aria-hidden="true" />
                <span>Nova leitura OCR</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Grade de fotos */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-5 py-8 text-center">
          <ImageIcon className="h-8 w-8 text-slate-300" aria-hidden="true" />
          <p className="mt-2 text-sm font-medium text-slate-700">
            {attachments.length === 0
              ? 'Nenhuma foto registrada ainda'
              : 'Nenhuma foto nesta categoria'}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {entityType === 'activities'
              ? 'Use os botões acima para registrar evidências fotográficas (Antes, Durante, Depois).'
              : 'Anexe fotos do equipamento ou fotografe a placa de identificação para leitura OCR.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => (
            <article
              key={item.id}
              className="group flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white"
            >
              <button
                type="button"
                onClick={() => openLightbox(item)}
                aria-label={`Ampliar foto ${item.caption || item.fileName}`}
                className={`relative aspect-[4/3] w-full overflow-hidden text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A6D] ${
                  item.category === 'equipment_ocr' ? 'bg-slate-50 p-1.5' : 'bg-slate-100'
                }`}
              >
                <img
                  src={item.thumbnailUrl || item.dataUrl}
                  alt={item.caption || `${ATTACHMENT_CATEGORY_LABELS[item.category]} — ${item.fileName}`}
                  referrerPolicy="no-referrer"
                  className={`h-full w-full transition-transform duration-200 group-hover:scale-[1.02] ${
                    item.category === 'equipment_ocr' ? 'object-contain' : 'object-cover'
                  }`}
                />
              </button>

              <div className="flex flex-1 flex-col justify-between gap-2 p-3">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-[#0E5A6D]">
                      {ATTACHMENT_CATEGORY_LABELS[item.category]}
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatFileSizeBR(item.sizeBytes)}
                    </span>
                  </div>

                  {item.caption && (
                    <p className="mt-1 line-clamp-2 text-xs font-medium text-slate-900">
                      {item.caption}
                    </p>
                  )}

                  {item.ocrText && (
                    <p className="mt-1 line-clamp-2 font-mono text-[11px] text-slate-600">
                      OCR: {item.ocrText}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                  <span className="truncate tabular-nums">{formatDateTimeBR(item.createdAt)}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleDownload(item)}
                      aria-label={`Baixar foto ${item.fileName}`}
                      className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(item)}
                        aria-label={`Excluir foto ${item.caption || item.fileName}`}
                        className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-md text-slate-500 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Lightbox de visualização em alta resolução */}
      <Modal
        open={previewItem !== null}
        onClose={() => setPreviewItem(null)}
        title={
          previewItem
            ? `${ATTACHMENT_CATEGORY_LABELS[previewItem.category]} · ${previewItem.fileName}`
            : 'Foto'
        }
        maxWidthClass="max-w-3xl"
      >
        {previewItem && (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-950/5">
              <img
                src={previewItem.dataUrl}
                alt={previewItem.caption || previewItem.fileName}
                referrerPolicy="no-referrer"
                className="max-h-[60vh] w-full object-contain"
              />
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span className="font-semibold text-[#0E5A6D]">
                {ATTACHMENT_CATEGORY_LABELS[previewItem.category]}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {previewItem.width}×{previewItem.height}px
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {formatFileSizeBR(previewItem.sizeBytes)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatDateTimeBR(previewItem.createdAt)}</span>
              {userNameMap && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {userNameMap.get(previewItem.createdBy) ?? previewItem.createdBy.slice(0, 8)}
                  </span>
                </>
              )}
            </div>

            {previewItem.ocrText && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
                  <span>Texto extraído via OCR</span>
                  {previewItem.ocrConfidence !== null && (
                    <span className="font-mono font-normal text-slate-500 tabular-nums">
                      Confiança: {previewItem.ocrConfidence}%
                    </span>
                  )}
                </div>
                <pre className="mt-1.5 whitespace-pre-wrap font-mono text-xs text-slate-700">
                  {previewItem.ocrText}
                </pre>
              </div>
            )}

            {canEdit ? (
              <form onSubmit={handleSaveCaption} className="space-y-2">
                <label htmlFor="lightbox-caption" className="block text-xs font-medium text-slate-700">
                  Legenda da foto
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="lightbox-caption"
                    type="text"
                    value={editCaption}
                    onChange={(e) => setEditCaption(e.target.value)}
                    placeholder="Adicionar ou editar legenda..."
                    className="min-h-[44px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={savingCaption}
                    className="min-h-[44px] rounded-lg bg-[#0E5A6D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50 whitespace-nowrap"
                  >
                    {savingCaption ? 'Salvando...' : 'Salvar legenda'}
                  </button>
                </div>
              </form>
            ) : (
              previewItem.caption && (
                <p className="text-sm text-slate-800">{previewItem.caption}</p>
              )
            )}

            <div className="flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={() => handleDownload(previewItem)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Baixar imagem</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Fechar
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={deleteTarget !== null}
        title="Excluir foto"
        description={`A foto "${deleteTarget?.caption || deleteTarget?.fileName || ''}" será removida logicamente da galeria e mantida no Histórico de auditoria.`}
        onConfirm={async (just) => {
          if (!deleteTarget) return;
          await attachmentService.softDelete(session, deleteTarget.id, just);
          if (previewItem?.id === deleteTarget.id) setPreviewItem(null);
          showToast('Foto removida logicamente.', 'success');
          setDeleteTarget(null);
        }}
        onClose={() => setDeleteTarget(null)}
      />
    </section>
  );
};

interface DraftPhotoPickerProps {
  entityType: AttachmentEntityType;
  items: readonly DraftPhotoItem[];
  onChange: (next: DraftPhotoItem[]) => void;
}

/**
 * Seletor de fotos em rascunho para formulários de criação/edição
 * (as fotos selecionadas são persistidas no IndexedDB assim que o registro é salvo).
 */
export const DraftPhotoPicker: React.FC<DraftPhotoPickerProps> = ({
  entityType,
  items,
  onChange,
}) => {
  const { showToast } = useToast();
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const categories =
    entityType === 'activities' ? ACTIVITY_PHOTO_CATEGORIES : EQUIPMENT_PHOTO_CATEGORIES;
  const defaultCategory: AttachmentCategory =
    entityType === 'activities' ? 'activity_before' : 'equipment_photo';

  const [category, setCategory] = useState<AttachmentCategory>(defaultCategory);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    setBusy(true);
    try {
      const processed = await Promise.all(files.map((f) => processImageFile(f)));
      const created: DraftPhotoItem[] = processed.map((image) => ({
        tempId: crypto.randomUUID(),
        category,
        caption: caption.trim(),
        image,
        ocrText: null,
        ocrConfidence: null,
      }));
      onChange([...items, ...created]);
      setCaption('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao carregar imagem.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const removeDraft = (tempId: string) => {
    onChange(items.filter((i) => i.tempId !== tempId));
  };

  return (
    <div className="space-y-3">
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFiles}
        aria-label="Tirar foto com câmera para anexar ao salvar"
        className="hidden"
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFiles}
        aria-label="Selecionar imagens para anexar ao salvar"
        className="hidden"
      />

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
        <div className="sm:col-span-4">
          <label
            htmlFor={`draft-cat-${entityType}`}
            className="block text-xs font-medium text-slate-600"
          >
            Categoria da foto
          </label>
          <select
            id={`draft-cat-${entityType}`}
            value={category}
            onChange={(e) => setCategory(e.target.value as AttachmentCategory)}
            className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {ATTACHMENT_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-8">
          <label
            htmlFor={`draft-caption-${entityType}`}
            className="block text-xs font-medium text-slate-600"
          >
            Legenda opcional
          </label>
          <input
            id={`draft-caption-${entityType}`}
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Descreva a foto a ser anexada..."
            className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => cameraRef.current?.click()}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#0E5A6D] bg-white px-3.5 py-2 text-xs font-semibold text-[#0E5A6D] hover:bg-[#E6F2F5] disabled:opacity-50"
        >
          <Camera className="h-4 w-4" aria-hidden="true" />
          <span>{busy ? 'Processando...' : 'Tirar foto'}</span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => galleryRef.current?.click()}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <ImagePlus className="h-4 w-4" aria-hidden="true" />
          <span>Anexar imagem</span>
        </button>
      </div>

      {items.length > 0 && (
        <div className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-3">
          {items.map((draft) => (
            <div
              key={draft.tempId}
              className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
            >
              <img
                src={draft.image.thumbnailUrl}
                alt={draft.caption || draft.image.fileName}
                referrerPolicy="no-referrer"
                className={`aspect-[4/3] w-full ${
                  draft.category === 'equipment_ocr'
                    ? 'bg-slate-50 object-contain p-1'
                    : 'object-cover'
                }`}
              />
              <button
                type="button"
                onClick={() => removeDraft(draft.tempId)}
                aria-label={`Remover foto pendente ${draft.image.fileName}`}
                className="absolute top-1.5 right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-900/75 text-white hover:bg-red-700"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <div className="p-2 text-[11px]">
                <p className="font-semibold text-[#0E5A6D]">
                  {ATTACHMENT_CATEGORY_LABELS[draft.category]}
                </p>
                {draft.caption && (
                  <p className="truncate text-slate-700">{draft.caption}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
