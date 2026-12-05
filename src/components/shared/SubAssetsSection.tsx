import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CornerDownRight,
  Edit3,
  ExternalLink,
  Layers,
  Link2,
  Plus,
  Search,
  Unlink,
} from 'lucide-react';
import { ZodError } from 'zod';
import {
  countDirectSubAssets,
  getLinkableSubAssetCandidates,
} from '../../domain/equipmentHierarchy';
import { EQUIPMENT_STATUSES, type EquipmentStatus } from '../../domain/enums';
import type { Equipment, LocalSession } from '../../domain/types';
import { equipmentService } from '../../services/EquipmentService';
import { EquipmentStatusText } from '../ui/StatusDisplay';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/ToastProvider';

interface SubAssetsSectionProps {
  session: LocalSession;
  parentEquipment: Equipment;
  subAssets: Equipment[];
  allEquipment: Equipment[];
  canCreate: boolean;
  canEdit: boolean;
}

export const SubAssetsSection: React.FC<SubAssetsSectionProps> = ({
  session,
  parentEquipment,
  subAssets,
  allEquipment,
  canCreate,
  canEdit,
}) => {
  const { showToast } = useToast();

  // Quick-add new sub-asset modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [code, setCode] = useState('');
  const [tag, setTag] = useState('');
  const [name, setName] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [ipAddress, setIpAddress] = useState('');
  const [operatingSystem, setOperatingSystem] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<EquipmentStatus>('Ativo');
  const [createError, setCreateError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sessionAddedCount, setSessionAddedCount] = useState(0);

  // Link existing equipment modal state
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkSearch, setLinkSearch] = useState('');
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [unlinkingId, setUnlinkingId] = useState<string | null>(null);

  const subCountMap = useMemo(() => countDirectSubAssets(allEquipment), [allEquipment]);

  const equipmentById = useMemo(
    () => new Map(allEquipment.map((e) => [e.id, e])),
    [allEquipment],
  );

  const linkableCandidates = useMemo(() => {
    const candidates = getLinkableSubAssetCandidates(parentEquipment.id, allEquipment);
    const q = linkSearch.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter(
      (eq) =>
        eq.code.toLowerCase().includes(q) ||
        eq.tag.toLowerCase().includes(q) ||
        eq.name.toLowerCase().includes(q) ||
        eq.sector.toLowerCase().includes(q),
    );
  }, [parentEquipment.id, allEquipment, linkSearch]);

  const resetCreateForm = (nextSequence?: number) => {
    setCode(
      nextSequence !== undefined
        ? `${parentEquipment.code}-SUB${String(nextSequence).padStart(2, '0')}`
        : '',
    );
    setTag('');
    setName('');
    setManufacturer('');
    setModel('');
    setSerialNumber('');
    setIpAddress('');
    setOperatingSystem('');
    setDescription('');
    setStatus('Ativo');
    setCreateError(null);
  };

  const openCreateModal = () => {
    setSessionAddedCount(0);
    resetCreateForm(subAssets.length + 1);
    setCreateOpen(true);
  };

  const saveSubAsset = async (keepOpenForAnother: boolean) => {
    setCreateError(null);
    setSubmitting(true);
    try {
      const created = await equipmentService.create(session, {
        parentEquipmentId: parentEquipment.id,
        code,
        tag,
        name,
        description,
        manufacturer,
        model,
        serialNumber,
        ipAddress,
        operatingSystem,
        productionLine: parentEquipment.productionLine,
        sector: parentEquipment.sector,
        location: parentEquipment.location,
        status,
      });
      showToast(
        `Sub-ativo ${created.code} adicionado ao equipamento ${parentEquipment.code}.`,
        'success',
      );
      if (keepOpenForAnother) {
        const nextCount = sessionAddedCount + 1;
        setSessionAddedCount(nextCount);
        resetCreateForm(subAssets.length + 2);
      } else {
        setCreateOpen(false);
        resetCreateForm();
      }
    } catch (err) {
      if (err instanceof ZodError) {
        setCreateError(err.issues[0]?.message ?? 'Verifique os campos obrigatórios.');
      } else {
        setCreateError(err instanceof Error ? err.message : 'Erro ao cadastrar sub-ativo.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSubAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveSubAsset(false);
  };

  const handleLinkExisting = async (child: Equipment) => {
    setLinkingId(child.id);
    try {
      await equipmentService.linkSubAsset(session, parentEquipment.id, child.id);
      showToast(
        `Equipamento ${child.code} vinculado como sub-ativo de ${parentEquipment.code}.`,
        'success',
      );
      setLinkOpen(false);
      setLinkSearch('');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao vincular sub-ativo.',
        'error',
      );
    } finally {
      setLinkingId(null);
    }
  };

  const handleUnlink = async (child: Equipment) => {
    setUnlinkingId(child.id);
    try {
      await equipmentService.unlinkSubAsset(session, child.id);
      showToast(
        `Sub-ativo ${child.code} desvinculado de ${parentEquipment.code}.`,
        'info',
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao desvincular sub-ativo.',
        'error',
      );
    } finally {
      setUnlinkingId(null);
    }
  };

  return (
    <section
      className="rounded-xl border border-slate-200 bg-white"
      data-testid="equipment-subassets-section"
    >
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Layers className="h-4 w-4 text-[#0E5A6D]" aria-hidden="true" />
            <span>Sub-ativos do equipamento ({subAssets.length})</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Componentes, motores, CLPs, inversores ou conjuntos vinculados à estrutura deste ativo.
          </p>
        </div>

        {(canCreate || canEdit) && (
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setLinkSearch('');
                  setLinkOpen(true);
                }}
                data-testid="link-existing-subasset-btn"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Vincular existente</span>
              </button>
            )}
            {canCreate && (
              <button
                type="button"
                onClick={openCreateModal}
                data-testid="add-subasset-btn"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0E5A6D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B4A5B] whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Adicionar sub-ativo</span>
              </button>
            )}
          </div>
        )}
      </div>

      {subAssets.length === 0 ? (
        <div className="px-5 py-6 text-sm text-slate-500">
          Nenhum sub-ativo vinculado a este equipamento. Use{' '}
          <span className="font-medium text-slate-700">Adicionar sub-ativo</span> para cadastrar um
          novo componente ou{' '}
          <span className="font-medium text-slate-700">Vincular existente</span> para organizar a
          hierarquia de ativos.
        </div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {subAssets.map((sub) => {
            const nestedCount = subCountMap.get(sub.id) ?? 0;
            return (
              <li
                key={sub.id}
                className="flex flex-col gap-3 px-5 py-3.5 hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between"
                data-testid={`subasset-row-${sub.code}`}
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <CornerDownRight
                    className="mt-0.5 h-4 w-4 shrink-0 text-slate-400"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/equipment/${sub.id}`}
                        className="font-mono text-xs font-bold text-[#0E5A6D] hover:underline"
                      >
                        {sub.code}
                      </Link>
                      {sub.tag && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono text-xs text-slate-500">
                            TAG: {sub.tag}
                          </span>
                        </>
                      )}
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <EquipmentStatusText status={sub.status} />
                      {nestedCount > 0 && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs font-medium text-[#0E5A6D] tabular-nums">
                            {nestedCount} sub-ativo(s)
                          </span>
                        </>
                      )}
                    </div>
                    <Link
                      to={`/equipment/${sub.id}`}
                      className="mt-0.5 block truncate text-sm font-medium text-slate-900 hover:text-[#0E5A6D]"
                    >
                      {sub.name}
                    </Link>
                    {(sub.manufacturer ||
                      sub.model ||
                      sub.serialNumber ||
                      sub.ipAddress ||
                      sub.operatingSystem) && (
                      <p className="mt-0.5 text-xs text-slate-500">
                        {[
                          sub.manufacturer,
                          sub.model,
                          sub.serialNumber ? `SN: ${sub.serialNumber}` : '',
                          sub.ipAddress ? `IP: ${sub.ipAddress}` : '',
                          sub.operatingSystem,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap shrink-0 items-center gap-2 pl-6 sm:pl-0">
                  <Link
                    to={`/equipment/${sub.id}`}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <span>Abrir</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </Link>
                  {canEdit && (
                    <Link
                      to={`/equipment/${sub.id}/edit`}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Edit3 className="h-3 w-3" aria-hidden="true" />
                      <span>Editar</span>
                    </Link>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      disabled={unlinkingId === sub.id}
                      onClick={() => void handleUnlink(sub)}
                      data-testid={`unlink-subasset-${sub.code}`}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                    >
                      <Unlink className="h-3 w-3" aria-hidden="true" />
                      <span>{unlinkingId === sub.id ? 'Removendo...' : 'Desvincular'}</span>
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Modal: Adicionar novo sub-ativo */}
      <Modal
        open={createOpen}
        title={`Adicionar sub-ativo em ${parentEquipment.code}`}
        onClose={() => setCreateOpen(false)}
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleCreateSubAsset} className="space-y-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">Equipamento pai:</span>{' '}
            <span className="font-mono font-semibold text-[#0E5A6D]">{parentEquipment.code}</span> —{' '}
            {parentEquipment.name}
            {(parentEquipment.productionLine || parentEquipment.sector || parentEquipment.location) && (
              <p className="mt-1 text-slate-500">
                Linha, setor e localização física serão herdados automaticamente (
                {[parentEquipment.productionLine, parentEquipment.sector, parentEquipment.location]
                  .filter(Boolean)
                  .join(' · ')}
                ).
              </p>
            )}
          </div>

          {createError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800"
            >
              {createError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="sub-code" className="block text-xs font-medium text-slate-700">
                Código *
              </label>
              <input
                id="sub-code"
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Ex.: MQ-001-MOT01"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="sub-tag" className="block text-xs font-medium text-slate-700">
                TAG (Code 128)
              </label>
              <input
                id="sub-tag"
                type="text"
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                placeholder="Ex.: 10000607"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="sub-name" className="block text-xs font-medium text-slate-700">
                Nome do sub-ativo *
              </label>
              <input
                id="sub-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Motor Principal Spindle 15kW"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="sub-status" className="block text-xs font-medium text-slate-700">
                Status *
              </label>
              <select
                id="sub-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as EquipmentStatus)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              >
                {EQUIPMENT_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sub-manufacturer" className="block text-xs font-medium text-slate-700">
                Fabricante
              </label>
              <input
                id="sub-manufacturer"
                type="text"
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value)}
                placeholder="Ex.: WEG / Siemens"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="sub-model" className="block text-xs font-medium text-slate-700">
                Modelo
              </label>
              <input
                id="sub-model"
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Ex.: W22 IR3"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="sub-serial" className="block text-xs font-medium text-slate-700">
                Número de série
              </label>
              <input
                id="sub-serial"
                type="text"
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="sub-ip" className="block text-xs font-medium text-slate-700">
                Endereço IP
              </label>
              <input
                id="sub-ip"
                type="text"
                value={ipAddress}
                onChange={(e) => setIpAddress(e.target.value)}
                placeholder="Ex.: 10.20.1.25"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="sub-os" className="block text-xs font-medium text-slate-700">
                Controlador / Sistema operacional
              </label>
              <input
                id="sub-os"
                type="text"
                value={operatingSystem}
                onChange={(e) => setOperatingSystem(e.target.value)}
                placeholder="Ex.: CLP Siemens S7-1200"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="sub-desc" className="block text-xs font-medium text-slate-700">
                Descrição técnica
              </label>
              <textarea
                id="sub-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Especificações resumidas do componente ou função no equipamento..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
              />
            </div>
          </div>

          {sessionAddedCount > 0 && (
            <p className="text-xs font-medium text-emerald-700">
              {sessionAddedCount} sub-ativo(s) cadastrado(s) nesta sequência. Preencha o próximo ou
              clique em Fechar.
            </p>
          )}

          <div className="flex flex-col gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
            <Link
              to={`/equipment/new?parentId=${parentEquipment.id}`}
              className="text-xs font-medium text-[#0E5A6D] hover:underline"
            >
              Cadastro completo (fotos, Code 128) →
            </Link>

            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                disabled={submitting}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                {sessionAddedCount > 0 ? 'Concluir' : 'Cancelar'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void saveSubAsset(true)}
                data-testid="submit-and-add-another-subasset-btn"
                className="min-h-[42px] rounded-lg border border-[#0E5A6D] bg-white px-3.5 py-2 text-sm font-semibold text-[#0E5A6D] hover:bg-[#E6F2F5] disabled:opacity-50"
              >
                Salvar e adicionar outro
              </button>
              <button
                type="submit"
                disabled={submitting}
                data-testid="submit-subasset-btn"
                className="min-h-[42px] rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
              >
                {submitting ? 'Salvando...' : 'Salvar sub-ativo'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Modal: Vincular equipamento existente como sub-ativo */}
      <Modal
        open={linkOpen}
        title={`Vincular sub-ativo existente a ${parentEquipment.code}`}
        onClose={() => setLinkOpen(false)}
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={linkSearch}
              onChange={(e) => setLinkSearch(e.target.value)}
              placeholder="Filtrar por código, TAG, nome ou setor..."
              aria-label="Filtrar equipamentos disponíveis para vincular"
              className="min-h-[42px] w-full rounded-lg border border-slate-300 py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
            />
          </div>

          {linkableCandidates.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              Nenhum equipamento disponível para vínculo (ancestrais e sub-ativos já vinculados são
              ocultados automaticamente).
            </p>
          ) : (
            <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
              {linkableCandidates.map((cand) => {
                const currentParent = cand.parentEquipmentId
                  ? equipmentById.get(cand.parentEquipmentId)
                  : null;
                return (
                  <li
                    key={cand.id}
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#0E5A6D]">
                          {cand.code}
                        </span>
                        {cand.tag && (
                          <span className="font-mono text-xs text-slate-500">{cand.tag}</span>
                        )}
                        <EquipmentStatusText status={cand.status} />
                      </div>
                      <p className="truncate text-sm font-medium text-slate-900">{cand.name}</p>
                      {currentParent && (
                        <p className="mt-0.5 text-[11px] text-amber-700">
                          Atualmente sub-ativo de {currentParent.code} (será movido)
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={linkingId === cand.id}
                      onClick={() => void handleLinkExisting(cand)}
                      data-testid={`pick-subasset-${cand.code}`}
                      className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg bg-[#0E5A6D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
                    >
                      <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{linkingId === cand.id ? 'Vinculando...' : 'Vincular'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Modal>
    </section>
  );
};
