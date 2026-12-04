import React, { useMemo, useState } from 'react';
import { CheckSquare, ScanBarcode, Search, Square, X } from 'lucide-react';
import type { Equipment } from '../../domain/types';
import {
  EquipmentOcrModal,
  type OcrCapturePayload,
} from './EquipmentOcrModal';

interface EquipmentMultiSelectProps {
  equipmentList: Equipment[];
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  disabled?: boolean;
  label?: string;
  canSaveOcrPhoto?: boolean;
  onOcrEquipmentSelected?: (
    equipment: Equipment,
    capture: OcrCapturePayload | null,
    savePhoto: boolean
  ) => void | Promise<void>;
}

/**
 * Componente reutilizável de seleção múltipla de equipamentos (Seção 7.4).
 * - Lista vertical com rolagem
 * - Pesquisa por código, TAG ou nome + apontamento por foto (OCR)
 * - Filtros por linha de produção e por setor
 * - Seleção individual, selecionar todos (respeitando filtros ativos) e limpar seleção
 * - Contador de selecionados e chips removíveis
 * - Persiste apenas UUIDs
 */
export const EquipmentMultiSelect: React.FC<EquipmentMultiSelectProps> = ({
  equipmentList,
  selectedIds,
  onChange,
  disabled = false,
  label = 'Equipamentos vinculados',
  canSaveOcrPhoto = false,
  onOcrEquipmentSelected,
}) => {
  const [search, setSearch] = useState('');
  const [lineFilter, setLineFilter] = useState('');
  const [sectorFilter, setSectorFilter] = useState('');
  const [ocrOpen, setOcrOpen] = useState(false);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const lines = useMemo(
    () =>
      Array.from(
        new Set(
          equipmentList
            .map((e) => e.productionLine.trim())
            .filter((v) => v.length > 0)
        )
      ).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [equipmentList]
  );

  const sectors = useMemo(
    () =>
      Array.from(
        new Set(
          equipmentList.map((e) => e.sector.trim()).filter((v) => v.length > 0)
        )
      ).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [equipmentList]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return equipmentList.filter((eq) => {
      if (lineFilter && eq.productionLine.trim() !== lineFilter) return false;
      if (sectorFilter && eq.sector.trim() !== sectorFilter) return false;
      if (!q) return true;
      return (
        eq.code.toLowerCase().includes(q) ||
        eq.tag.toLowerCase().includes(q) ||
        eq.name.toLowerCase().includes(q)
      );
    });
  }, [equipmentList, search, lineFilter, sectorFilter]);

  const selectedEquipment = useMemo(() => {
    const byId = new Map(equipmentList.map((e) => [e.id, e]));
    return selectedIds
      .map((id) => byId.get(id))
      .filter((item): item is Equipment => Boolean(item));
  }, [equipmentList, selectedIds]);

  const toggleItem = (id: string) => {
    if (disabled) return;
    if (selectedSet.has(id)) {
      onChange(selectedIds.filter((item) => item !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  const handleOcrPick = async (
    eq: Equipment,
    capture: OcrCapturePayload | null,
    savePhoto: boolean
  ) => {
    if (!selectedSet.has(eq.id)) {
      onChange([...selectedIds, eq.id]);
    }
    if (onOcrEquipmentSelected) {
      await onOcrEquipmentSelected(eq, capture, savePhoto);
    }
  };

  const selectAllFiltered = () => {
    if (disabled) return;
    const merged = new Set(selectedIds);
    for (const eq of filtered) {
      merged.add(eq.id);
    }
    onChange(Array.from(merged));
  };

  const clearSelection = () => {
    if (disabled) return;
    onChange([]);
  };

  return (
    <div className="space-y-3" data-testid="equipment-multi-select">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-slate-800">{label}</span>
        <div className="flex items-center gap-3">
          {!disabled && equipmentList.length > 0 && (
            <button
              type="button"
              onClick={() => setOcrOpen(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#0E5A6D] bg-white px-3 py-1.5 text-xs font-semibold text-[#0E5A6D] hover:bg-[#E6F2F5] whitespace-nowrap"
            >
              <ScanBarcode className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ler TAG (Code 128)</span>
            </button>
          )}
          <span
            className="text-xs font-semibold text-[#0E5A6D] tabular-nums"
            data-testid="equipment-selected-count"
          >
            {selectedIds.length} selecionado(s)
          </span>
        </div>
      </div>

      {/* Chips removíveis dos selecionados */}
      {selectedEquipment.length > 0 && (
        <div
          className="flex flex-wrap gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5"
          aria-label="Equipamentos selecionados"
        >
          {selectedEquipment.map((eq) => (
            <span
              key={eq.id}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#0E5A6D]/30 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
            >
              <span className="font-mono font-semibold text-[#0E5A6D]">{eq.code}</span>
              <span className="max-w-[160px] truncate">{eq.name}</span>
              {!disabled && (
                <button
                  type="button"
                  onClick={() => toggleItem(eq.id)}
                  aria-label={`Remover equipamento ${eq.code}`}
                  className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-red-700"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {/* Filtros e pesquisa */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar código, TAG ou nome"
            aria-label="Pesquisar equipamentos por código, TAG ou nome"
            disabled={disabled}
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none focus:ring-2 focus:ring-[#0E5A6D]/20"
          />
        </div>

        <select
          value={lineFilter}
          onChange={(e) => setLineFilter(e.target.value)}
          aria-label="Filtrar equipamentos por linha de produção"
          disabled={disabled}
          className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none focus:ring-2 focus:ring-[#0E5A6D]/20"
        >
          <option value="">Todas as linhas</option>
          {lines.map((line) => (
            <option key={line} value={line}>
              Linha: {line}
            </option>
          ))}
        </select>

        <select
          value={sectorFilter}
          onChange={(e) => setSectorFilter(e.target.value)}
          aria-label="Filtrar equipamentos por setor"
          disabled={disabled}
          className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none focus:ring-2 focus:ring-[#0E5A6D]/20"
        >
          <option value="">Todos os setores</option>
          {sectors.map((sector) => (
            <option key={sector} value={sector}>
              Setor: {sector}
            </option>
          ))}
        </select>
      </div>

      {/* Ações em lote */}
      {!disabled && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-500 tabular-nums">
            Exibindo {filtered.length} de {equipmentList.length} equipamento(s)
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={selectAllFiltered}
              disabled={filtered.length === 0}
              className="min-h-[36px] font-medium text-[#0E5A6D] hover:underline disabled:opacity-40"
            >
              Selecionar todos ({filtered.length})
            </button>
            <span className="text-slate-300" aria-hidden="true">
              |
            </span>
            <button
              type="button"
              onClick={clearSelection}
              disabled={selectedIds.length === 0}
              className="min-h-[36px] font-medium text-slate-600 hover:text-red-700 hover:underline disabled:opacity-40"
            >
              Limpar seleção
            </button>
          </div>
        </div>
      )}

      {/* Lista vertical rolável */}
      <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
        {filtered.length === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-slate-500">
            Nenhum equipamento encontrado com os filtros aplicados.
          </div>
        ) : (
          filtered.map((eq) => {
            const isSelected = selectedSet.has(eq.id);
            return (
              <button
                key={eq.id}
                type="button"
                role="checkbox"
                aria-checked={isSelected}
                disabled={disabled}
                onClick={() => toggleItem(eq.id)}
                className={`flex min-h-[48px] w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors ${
                  isSelected ? 'bg-[#E6F2F5]/70' : 'hover:bg-slate-50'
                }`}
              >
                {isSelected ? (
                  <CheckSquare
                    className="h-5 w-5 shrink-0 text-[#0E5A6D]"
                    aria-hidden="true"
                  />
                ) : (
                  <Square
                    className="h-5 w-5 shrink-0 text-slate-400"
                    aria-hidden="true"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                    <span className="font-mono font-semibold text-slate-900">
                      {eq.code}
                    </span>
                    <span className="truncate font-medium text-slate-800">{eq.name}</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                    {eq.tag && <span>TAG: {eq.tag}</span>}
                    {eq.productionLine && (
                      <>
                        {eq.tag && <span aria-hidden="true">·</span>}
                        <span>{eq.productionLine}</span>
                      </>
                    )}
                    {eq.sector && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{eq.sector}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{eq.status}</span>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      <EquipmentOcrModal
        open={ocrOpen}
        onClose={() => setOcrOpen(false)}
        mode="select"
        equipmentList={equipmentList}
        canSavePhoto={canSaveOcrPhoto}
        onPickEquipment={handleOcrPick}
      />
    </div>
  );
};
