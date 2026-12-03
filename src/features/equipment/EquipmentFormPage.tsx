import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Save } from 'lucide-react';
import { ZodError } from 'zod';
import { useAuth } from '../../app/AuthContext';
import { CollapsibleSection } from '../../components/ui/CollapsibleSection';
import { LoadingState } from '../../components/ui/EmptyState';
import { useToast } from '../../components/ui/ToastProvider';
import { EQUIPMENT_STATUSES, type EquipmentStatus } from '../../domain/enums';
import { equipmentService } from '../../services/EquipmentService';

export const EquipmentFormPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const isEditing = Boolean(id);
  const { session } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(isEditing);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    setSubmitting(true);
    try {
      const payload = {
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
      if (isEditing && id) {
        const updated = await equipmentService.update(session, id, payload);
        showToast(`Equipamento ${updated.code} atualizado localmente.`, 'success');
        navigate(`/equipment/${updated.id}`);
      } else {
        const created = await equipmentService.create(session, payload);
        showToast(`Equipamento ${created.code} cadastrado localmente.`, 'success');
        navigate(`/equipment/${created.id}`);
      }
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
            Cadastro técnico local (sem fotografias ou OCR na Etapa 1).
          </p>
        </div>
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
    </div>
  );
};
