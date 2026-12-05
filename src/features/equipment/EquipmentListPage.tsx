import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowUpDown,
  Camera,
  CornerDownRight,
  Layers,
  Plus,
  ScanBarcode,
  Search,
} from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import {
  EquipmentOcrModal,
  type OcrCapturePayload,
} from '../../components/shared/EquipmentOcrModal';
import { ReportExportActions } from '../../components/shared/ReportExportActions';
import { EmptyState, LoadingState } from '../../components/ui/EmptyState';
import { EquipmentStatusText } from '../../components/ui/StatusDisplay';
import { useToast } from '../../components/ui/ToastProvider';
import { EQUIPMENT_STATUSES } from '../../domain/enums';
import { countDirectSubAssets } from '../../domain/equipmentHierarchy';
import { hasPermission } from '../../domain/permissions';
import { buildEquipmentReportDataset } from '../../domain/reportFormatters';
import type { Equipment } from '../../domain/types';
import { attachmentService } from '../../services/AttachmentService';
import { useAttachmentCounts, useEquipmentList } from '../../services/queries';
import {
  emitterFromSession,
  exportTableToCsv,
  exportTableToPdf,
} from '../../services/reportExportService';

type SortKey = 'code' | 'name' | 'productionLine' | 'status';

export const EquipmentListPage: React.FC = () => {
  const { session } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useState(searchParams.get('q') ?? '');
  const [lineFilter, setLineFilter] = useState(searchParams.get('line') ?? '');
  const [sectorFilter, setSectorFilter] = useState(searchParams.get('sector') ?? '');
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') ?? '');
  const [hierarchyFilter, setHierarchyFilter] = useState<'' | 'root' | 'sub'>(
    (searchParams.get('hierarchy') as '' | 'root' | 'sub') ?? '',
  );
  const [sortKey, setSortKey] = useState<SortKey>('code');
  const [sortAsc, setSortAsc] = useState(true);
  const [ocrOpen, setOcrOpen] = useState(false);

  const equipmentList = useEquipmentList(session);
  const photoCounts = useAttachmentCounts(session, 'equipment');

  const subAssetCountMap = useMemo(
    () => countDirectSubAssets(equipmentList ?? []),
    [equipmentList],
  );
  const equipmentById = useMemo(
    () => new Map((equipmentList ?? []).map((e) => [e.id, e])),
    [equipmentList],
  );

  const lines = useMemo(
    () =>
      Array.from(
        new Set(
          (equipmentList ?? [])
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
          (equipmentList ?? [])
            .map((e) => e.sector.trim())
            .filter((v) => v.length > 0)
        )
      ).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [equipmentList]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (equipmentList ?? []).filter((e) => {
      if (lineFilter && e.productionLine.trim() !== lineFilter) return false;
      if (sectorFilter && e.sector.trim() !== sectorFilter) return false;
      if (statusFilter && e.status !== statusFilter) return false;
      if (hierarchyFilter === 'root' && e.parentEquipmentId) return false;
      if (hierarchyFilter === 'sub' && !e.parentEquipmentId) return false;
      if (!q) return true;
      return (
        e.code.toLowerCase().includes(q) ||
        e.tag.toLowerCase().includes(q) ||
        e.name.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      const av = a[sortKey] ?? '';
      const bv = b[sortKey] ?? '';
      const cmp = av.localeCompare(bv, 'pt-BR');
      return sortAsc ? cmp : -cmp;
    });
  }, [
    equipmentList,
    search,
    lineFilter,
    sectorFilter,
    statusFilter,
    hierarchyFilter,
    sortKey,
    sortAsc,
  ]);

  if (!session) return null;
  if (equipmentList === undefined) return <LoadingState label="Carregando equipamentos..." />;

  const canCreate = hasPermission(session.role, 'equipment', 'create');
  const canEdit = hasPermission(session.role, 'equipment', 'edit');

  const handleOcrPickEquipment = async (
    eq: Equipment,
    capture: OcrCapturePayload | null,
    savePhoto: boolean
  ) => {
    if (savePhoto && capture && canEdit) {
      await attachmentService.create(session, {
        entityType: 'equipment',
        recordId: eq.id,
        category: 'equipment_ocr',
        caption: `Etiqueta Code 128 — ${eq.tag || eq.code}`,
        fileName: capture.image.fileName,
        mimeType: capture.image.mimeType,
        width: capture.image.width,
        height: capture.image.height,
        sizeBytes: capture.image.sizeBytes,
        dataUrl: capture.image.dataUrl,
        thumbnailUrl: capture.image.thumbnailUrl,
        ocrText: capture.barcodeValue ?? capture.ocrText,
        ocrConfidence: capture.ocrConfidence,
      });
      showToast(`Equipamento ${eq.tag || eq.code} identificado via Code 128 e foto salva.`, 'success');
    } else {
      showToast(`Equipamento ${eq.tag || eq.code} identificado via Code 128.`, 'success');
    }
    navigate(`/equipment/${eq.id}`);
  };

  const handleCreateFromOcr = (capture: OcrCapturePayload) => {
    navigate('/equipment/new', { state: { ocrPrefill: capture } });
  };

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const clearFilters = () => {
    setSearch('');
    setLineFilter('');
    setSectorFilter('');
    setStatusFilter('');
    setHierarchyFilter('');
    setSearchParams({});
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Equipamentos</h1>
          <p className="mt-0.5 text-sm text-slate-600 tabular-nums">
            {filtered.length} equipamento(s) exibido(s) de {equipmentList.length} ativo(s).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ReportExportActions
            testIdPrefix="equipment-list-export"
            disabled={filtered.length === 0}
            onExportCsv={async () => {
              try {
                const filters: Array<{ label: string; value: string }> = [];
                if (search.trim()) filters.push({ label: 'Busca', value: search.trim() });
                if (lineFilter) filters.push({ label: 'Linha', value: lineFilter });
                if (sectorFilter) filters.push({ label: 'Setor', value: sectorFilter });
                if (statusFilter) filters.push({ label: 'Status', value: statusFilter });
                if (hierarchyFilter === 'root') filters.push({ label: 'Hierarquia', value: 'Principais' });
                if (hierarchyFilter === 'sub') filters.push({ label: 'Hierarquia', value: 'Sub-ativos' });
                const ds = buildEquipmentReportDataset(filtered, {
                  appliedFilters: filters,
                  photoCounts: photoCounts ?? {},
                  allEquipment: equipmentList,
                });
                const res = await exportTableToCsv(ds);
                showToast(
                  `CSV ${res.fileName} salvo na ${res.savedLocation} (${res.rowCount} equipamento(s)).`,
                  'success',
                );
              } catch (err) {
                showToast(
                  err instanceof Error ? err.message : 'Erro ao salvar CSV na pasta Downloads.',
                  'error',
                );
              }
            }}
            onExportPdf={async () => {
              try {
                const filters: Array<{ label: string; value: string }> = [];
                if (search.trim()) filters.push({ label: 'Busca', value: search.trim() });
                if (lineFilter) filters.push({ label: 'Linha', value: lineFilter });
                if (sectorFilter) filters.push({ label: 'Setor', value: sectorFilter });
                if (statusFilter) filters.push({ label: 'Status', value: statusFilter });
                if (hierarchyFilter === 'root') filters.push({ label: 'Hierarquia', value: 'Principais' });
                if (hierarchyFilter === 'sub') filters.push({ label: 'Hierarquia', value: 'Sub-ativos' });
                const ds = buildEquipmentReportDataset(filtered, {
                  appliedFilters: filters,
                  photoCounts: photoCounts ?? {},
                  allEquipment: equipmentList,
                });
                const res = await exportTableToPdf(ds, emitterFromSession(session));
                showToast(`PDF ${res.fileName} salvo na ${res.savedLocation}.`, 'success');
              } catch (err) {
                showToast(
                  err instanceof Error ? err.message : 'Erro ao salvar PDF na pasta Downloads.',
                  'error',
                );
              }
            }}
          />

          <button
            type="button"
            onClick={() => setOcrOpen(true)}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#0E5A6D] bg-white px-4 py-2 text-sm font-semibold text-[#0E5A6D] hover:bg-[#E6F2F5] whitespace-nowrap"
            data-testid="equipment-list-code128-btn"
          >
            <ScanBarcode className="h-4 w-4" aria-hidden="true" />
            <span>Ler TAG (Code 128)</span>
          </button>

          {canCreate && (
            <Link
              to="/equipment/new"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Novo equipamento</span>
            </Link>
          )}
        </div>
      </div>

      {/* Barra de busca e filtros */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por código, TAG ou nome"
              aria-label="Buscar equipamento por código, TAG ou nome"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
            />
          </div>

          <select
            value={lineFilter}
            onChange={(e) => setLineFilter(e.target.value)}
            aria-label="Filtrar por linha de produção"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
          >
            <option value="">Todas as linhas</option>
            {lines.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            aria-label="Filtrar por setor"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
          >
            <option value="">Todos os setores</option>
            {sectors.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filtrar por status"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
          >
            <option value="">Todos os status</option>
            {EQUIPMENT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={hierarchyFilter}
            onChange={(e) => setHierarchyFilter(e.target.value as '' | 'root' | 'sub')}
            aria-label="Filtrar por hierarquia de ativos"
            data-testid="equipment-hierarchy-filter"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none"
          >
            <option value="">Todos os níveis</option>
            <option value="root">Apenas principais</option>
            <option value="sub">Apenas sub-ativos</option>
          </select>
        </div>

        {(search || lineFilter || sectorFilter || statusFilter || hierarchyFilter) && (
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-[#0E5A6D] hover:underline"
            >
              Limpar filtros
            </button>
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Nenhum equipamento encontrado"
          description={
            equipmentList.length === 0
              ? 'Cadastre equipamentos industriais para vinculá-los a atividades técnicas.'
              : 'Ajuste os filtros ou a busca para localizar equipamentos.'
          }
          action={
            canCreate && equipmentList.length === 0 ? (
              <Link
                to="/equipment/new"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Cadastrar equipamento</span>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Tabela Desktop */}
          <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('code')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Código <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="px-4 py-3">TAG</th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('name')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Nome <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('productionLine')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Linha / Setor{' '}
                      <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('status')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Status <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((eq) => {
                  const parentEq = eq.parentEquipmentId
                    ? equipmentById.get(eq.parentEquipmentId)
                    : undefined;
                  const subCount = subAssetCountMap.get(eq.id) ?? 0;
                  return (
                    <tr key={eq.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-semibold text-[#0E5A6D]">
                        <Link to={`/equipment/${eq.id}`} className="hover:underline">
                          {eq.code}
                        </Link>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">
                        {eq.tag || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-x-2">
                          <Link
                            to={`/equipment/${eq.id}`}
                            className="font-medium text-slate-900 hover:text-[#0E5A6D]"
                          >
                            {eq.name}
                          </Link>
                          {subCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0E5A6D] tabular-nums">
                              · <Layers className="h-3 w-3" aria-hidden="true" />
                              {subCount} sub-ativo(s)
                            </span>
                          )}
                          {eq.isDemo && (
                            <span className="text-[11px] font-medium text-amber-700">
                              · Demonstrativo
                            </span>
                          )}
                          {(photoCounts[eq.id] ?? 0) > 0 && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 tabular-nums">
                              · <Camera className="h-3 w-3" aria-hidden="true" />
                              {photoCounts[eq.id]}
                            </span>
                          )}
                        </div>
                        {parentEq && (
                          <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                            <CornerDownRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                            <span>Sub-ativo de</span>
                            <Link
                              to={`/equipment/${parentEq.id}`}
                              className="font-mono font-semibold text-[#0E5A6D] hover:underline"
                            >
                              {parentEq.code}
                            </Link>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {[eq.productionLine, eq.sector].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <EquipmentStatusText status={eq.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Cards Mobile */}
          <div className="space-y-3 md:hidden">
            {filtered.map((eq) => {
              const parentEq = eq.parentEquipmentId
                ? equipmentById.get(eq.parentEquipmentId)
                : undefined;
              const subCount = subAssetCountMap.get(eq.id) ?? 0;
              return (
                <Link
                  key={eq.id}
                  to={`/equipment/${eq.id}`}
                  className="block rounded-xl border border-slate-200 bg-white p-4 active:bg-slate-50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-sm font-bold text-[#0E5A6D]">{eq.code}</p>
                      <h2 className="mt-0.5 text-sm font-semibold text-slate-900">
                        {eq.name}
                      </h2>
                      {parentEq && (
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                          <CornerDownRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                          <span>Sub-ativo de {parentEq.code}</span>
                        </p>
                      )}
                    </div>
                    <EquipmentStatusText status={eq.status} />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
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
                    {subCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-[#0E5A6D] tabular-nums">
                          <Layers className="h-3 w-3" aria-hidden="true" />
                          {subCount} sub-ativo(s)
                        </span>
                      </>
                    )}
                    {(photoCounts[eq.id] ?? 0) > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Camera className="h-3 w-3" aria-hidden="true" />
                          {photoCounts[eq.id]} foto(s)
                        </span>
                      </>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        </>
      )}

      <EquipmentOcrModal
        open={ocrOpen}
        onClose={() => setOcrOpen(false)}
        mode="identify"
        equipmentList={equipmentList}
        canSavePhoto={canEdit}
        canCreateEquipment={canCreate}
        onPickEquipment={handleOcrPickEquipment}
        onCreateNewFromOcr={handleCreateFromOcr}
      />
    </div>
  );
};
