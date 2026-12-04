import React, { useMemo, useState } from 'react';
import {
  Plus,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
  UsersRound,
} from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/ToastProvider';
import {
  USER_ROLES,
  USER_STATUSES,
  type PermissionModule,
  type UserStatus,
} from '../../domain/enums';
import {
  hasPermission,
  PERMISSIONS_MATRIX,
  type PermissionAction,
} from '../../domain/permissions';
import type { CustomRole, Team } from '../../domain/types';
import {
  useCustomRolesList,
  useTeamMembersList,
  useTeamsList,
  useUserDirectory,
} from '../../services/queries';
import { teamService } from '../../services/TeamService';

type TeamsTab = 'teams' | 'roles';

const MODULE_LABELS: Record<PermissionModule, string> = {
  dashboard: 'Dashboard',
  equipment: 'Equipamentos',
  workOrders: 'Ordens de Trabalho',
  activities: 'Atividades',
  approvals: 'Aprovações',
  teams: 'Equipes e Perfis',
  sync: 'Sincronização',
  history: 'Histórico',
  users: 'Usuários',
  settings: 'Configurações',
};

const ACTION_LABELS: Record<PermissionAction, string> = {
  view: 'Visualizar',
  create: 'Criar',
  edit: 'Editar',
  delete: 'Excluir',
  approve: 'Aprovar',
  reject: 'Reprovar',
  export: 'Exportar',
  deactivate: 'Desativar',
  viewDevice: 'Dispositivo',
  manageAll: 'Gestão total',
};

const ACTION_OPTIONS: Array<{ action: PermissionAction; label: string }> = [
  { action: 'view', label: 'Visualizar' },
  { action: 'create', label: 'Criar' },
  { action: 'edit', label: 'Editar' },
  { action: 'delete', label: 'Excluir' },
  { action: 'approve', label: 'Aprovar' },
  { action: 'reject', label: 'Reprovar' },
  { action: 'export', label: 'Exportar' },
];

export const TeamsAndRolesPage: React.FC = () => {
  const { session } = useAuth();
  const { showToast } = useToast();

  const teams = useTeamsList(session) ?? [];
  const members = useTeamMembersList(session) ?? [];
  const customRoles = useCustomRolesList(session) ?? [];
  const users = useUserDirectory() ?? [];

  const [activeTab, setActiveTab] = useState<TeamsTab>('teams');

  // Modal: Criar/editar equipe
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<Team | null>(null);
  const [teamCode, setTeamCode] = useState('');
  const [teamName, setTeamName] = useState('');
  const [teamDesc, setTeamDesc] = useState('');
  const [teamUnit, setTeamUnit] = useState('Planta Principal');
  const [teamSector, setTeamSector] = useState('');
  const [teamLeaderId, setTeamLeaderId] = useState('');
  const [teamStatus, setTeamStatus] = useState<UserStatus>('Ativo');
  const [savingTeam, setSavingTeam] = useState(false);

  // Modal: Gerenciar membros
  const [membersModalTeam, setMembersModalTeam] = useState<Team | null>(null);
  const [memberUserId, setMemberUserId] = useState('');
  const [memberRoleInTeam, setMemberRoleInTeam] = useState('Técnico de campo');

  // Modal: Excluir equipe
  const [deleteTeamTarget, setDeleteTeamTarget] = useState<Team | null>(null);
  const [deleteTeamJust, setDeleteTeamJust] = useState('');

  // Modal: Criar perfil customizado
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [roleName, setRoleName] = useState('');
  const [roleDesc, setRoleDesc] = useState('');
  const [roleUnit, setRoleUnit] = useState('Todas as unidades');
  const [roleSector, setRoleSector] = useState('Todos os setores');
  const [rolePerms, setRolePerms] = useState<Partial<Record<PermissionModule, PermissionAction[]>>>(
    {
      dashboard: ['view'],
      equipment: ['view', 'edit'],
      workOrders: ['view'],
      activities: ['view', 'create', 'edit'],
    }
  );
  const [savingRole, setSavingRole] = useState(false);

  // Modal: Excluir perfil customizado
  const [deleteRoleTarget, setDeleteRoleTarget] = useState<CustomRole | null>(null);
  const [deleteRoleJust, setDeleteRoleJust] = useState('');

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  if (!session) return null;

  const canCreateTeam = hasPermission(session.role, 'teams', 'create');
  const canEditTeam = hasPermission(session.role, 'teams', 'edit');
  const canDeleteTeam = hasPermission(session.role, 'teams', 'delete');
  const canManageRoles = hasPermission(session.role, 'teams', 'manageAll');

  const openNewTeamModal = () => {
    setEditingTeam(null);
    setTeamCode('');
    setTeamName('');
    setTeamDesc('');
    setTeamUnit('Planta Principal');
    setTeamSector('');
    setTeamLeaderId('');
    setTeamStatus('Ativo');
    setTeamModalOpen(true);
  };

  const openEditTeamModal = (team: Team) => {
    setEditingTeam(team);
    setTeamCode(team.code);
    setTeamName(team.name);
    setTeamDesc(team.description);
    setTeamUnit(team.unit);
    setTeamSector(team.sector);
    setTeamLeaderId(team.leaderId ?? '');
    setTeamStatus(team.status);
    setTeamModalOpen(true);
  };

  const handleSaveTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTeam(true);
    try {
      const payload = {
        code: teamCode,
        name: teamName,
        description: teamDesc,
        unit: teamUnit,
        sector: teamSector,
        leaderId: teamLeaderId || null,
        status: teamStatus,
      };
      if (editingTeam) {
        await teamService.updateTeam(session, editingTeam.id, payload);
        showToast('Equipe atualizada com sucesso.', 'success');
      } else {
        await teamService.createTeam(session, payload);
        showToast('Equipe criada com sucesso.', 'success');
      }
      setTeamModalOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar equipe.', 'error');
    } finally {
      setSavingTeam(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!membersModalTeam || !memberUserId) return;
    try {
      await teamService.addMember(session, {
        teamId: membersModalTeam.id,
        userId: memberUserId,
        roleInTeam: memberRoleInTeam,
      });
      showToast('Membro adicionado à equipe.', 'success');
      setMemberUserId('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao adicionar membro.', 'error');
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    try {
      await teamService.removeMember(session, memberId);
      showToast('Membro removido da equipe.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao remover membro.', 'error');
    }
  };

  const handleDeleteTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTeamTarget) return;
    try {
      await teamService.deleteTeam(session, deleteTeamTarget.id, deleteTeamJust);
      showToast('Equipe excluída logicamente.', 'success');
      setDeleteTeamTarget(null);
      setDeleteTeamJust('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao excluir equipe.', 'error');
    }
  };

  const toggleRolePerm = (mod: PermissionModule, action: PermissionAction) => {
    setRolePerms((prev) => {
      const current = prev[mod] ?? [];
      const next = current.includes(action)
        ? current.filter((a) => a !== action)
        : [...current, action];
      return { ...prev, [mod]: next };
    });
  };

  const handleCreateCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRole(true);
    try {
      await teamService.createCustomRole(session, {
        name: roleName,
        description: roleDesc,
        scopeUnit: roleUnit,
        scopeSector: roleSector,
        permissions: rolePerms,
        status: 'Ativo',
      });
      showToast('Perfil customizado criado com sucesso.', 'success');
      setRoleModalOpen(false);
      setRoleName('');
      setRoleDesc('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao criar perfil.', 'error');
    } finally {
      setSavingRole(false);
    }
  };

  const handleDeleteCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteRoleTarget) return;
    try {
      await teamService.deleteCustomRole(session, deleteRoleTarget.id, deleteRoleJust);
      showToast('Perfil customizado excluído logicamente.', 'success');
      setDeleteRoleTarget(null);
      setDeleteRoleJust('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao excluir perfil.', 'error');
    }
  };

  const currentTeamMembers = membersModalTeam
    ? members.filter((m) => m.teamId === membersModalTeam.id)
    : [];

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Equipes e perfis de acesso
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Organização de equipes industriais por unidade/setor, líderes e governança granular de permissões (RBAC).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'teams' && canCreateTeam && (
            <button
              type="button"
              onClick={openNewTeamModal}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nova equipe</span>
            </button>
          )}
          {activeTab === 'roles' && canManageRoles && (
            <button
              type="button"
              onClick={() => setRoleModalOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B]"
            >
              <Shield className="h-4 w-4" aria-hidden="true" />
              <span>Novo perfil customizado</span>
            </button>
          )}
        </div>
      </div>

      {/* Abas */}
      <div className="border-b border-slate-200">
        <nav className="flex gap-6" aria-label="Seções de equipes e perfis">
          <button
            type="button"
            onClick={() => setActiveTab('teams')}
            className={`min-h-[44px] border-b-2 pb-3 text-sm font-semibold transition-colors ${
              activeTab === 'teams'
                ? 'border-[#0E5A6D] text-[#0E5A6D]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Equipes industriais ({teams.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('roles')}
            className={`min-h-[44px] border-b-2 pb-3 text-sm font-semibold transition-colors ${
              activeTab === 'roles'
                ? 'border-[#0E5A6D] text-[#0E5A6D]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Perfis e permissões ({USER_ROLES.length + customRoles.length})
          </button>
        </nav>
      </div>

      {activeTab === 'teams' ? (
        teams.length === 0 ? (
          <EmptyState
            title="Nenhuma equipe cadastrada"
            description="Cadastre equipes de manutenção, automação, utilidades ou operação para organizar responsáveis e aprovações."
            action={
              canCreateTeam ? (
                <button
                  type="button"
                  onClick={openNewTeamModal}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Cadastrar primeira equipe</span>
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {teams.map((team) => {
              const teamMembers = members.filter((m) => m.teamId === team.id);
              const leader = team.leaderId ? userMap.get(team.leaderId) : null;
              return (
                <div
                  key={team.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-xs font-semibold text-[#0E5A6D]">
                          {team.code}
                        </p>
                        <h2 className="text-base font-bold text-slate-900">{team.name}</h2>
                      </div>
                      <span
                        className={`text-xs font-semibold ${
                          team.status === 'Ativo' ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {team.status}
                      </span>
                    </div>

                    {team.description && (
                      <p className="text-xs text-slate-600">{team.description}</p>
                    )}

                    <p className="text-xs text-slate-500">
                      {team.unit}
                      {team.sector ? ` · Setor ${team.sector}` : ''} · Líder:{' '}
                      <span className="font-medium text-slate-700">
                        {leader?.fullName ?? 'Não definido'}
                      </span>
                    </p>

                    <div className="pt-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                        <UsersRound className="h-3.5 w-3.5 text-[#0E5A6D]" aria-hidden="true" />
                        <span className="tabular-nums">{teamMembers.length}</span> membro(s)
                      </span>
                    </div>
                  </div>

                  {canEditTeam && (
                    <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          setMembersModalTeam(team);
                          setMemberUserId('');
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Membros</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditTeamModal(team)}
                        className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Editar
                      </button>
                      {canDeleteTeam && (
                        <button
                          type="button"
                          aria-label={`Excluir equipe ${team.name}`}
                          onClick={() => {
                            setDeleteTeamTarget(team);
                            setDeleteTeamJust('');
                          }}
                          className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-red-200 bg-white text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="space-y-6">
          {/* Matriz padrão do sistema */}
          <div className="space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              Perfis padrão do sistema (validados no cliente e no servidor)
            </h2>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Módulo</th>
                    {USER_ROLES.map((role) => (
                      <th key={role} className="px-3 py-3 font-semibold">
                        {role}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(Object.keys(MODULE_LABELS) as PermissionModule[]).map((mod) => (
                    <tr key={mod}>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {MODULE_LABELS[mod]}
                      </td>
                      {USER_ROLES.map((role) => {
                        const perms = PERMISSIONS_MATRIX[role][mod];
                        return (
                          <td key={role} className="px-3 py-2.5 text-slate-600">
                            {perms.length === 0
                              ? '—'
                              : perms.map((p) => ACTION_LABELS[p] ?? p).join(', ')}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Perfis customizados */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                Perfis customizados por unidade e setor
              </h2>
            </div>

            {customRoles.length === 0 ? (
              <EmptyState
                title="Nenhum perfil customizado criado"
                description="Administradores podem definir perfis adicionais com escopo de unidade, setor e ações granulares por módulo."
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {customRoles.map((role) => {
                  let permSummary = '';
                  try {
                    const parsed = JSON.parse(role.permissionsJson) as Record<
                      string,
                      string[]
                    >;
                    permSummary = Object.entries(parsed)
                      .filter(([, acts]) => acts.length > 0)
                      .map(
                        ([mod, acts]) =>
                          `${MODULE_LABELS[mod as PermissionModule] ?? mod}: ${acts
                            .map((a) => ACTION_LABELS[a as PermissionAction] ?? a)
                            .join(', ')}`
                      )
                      .join(' · ');
                  } catch {
                    permSummary = '';
                  }

                  return (
                    <div
                      key={role.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-slate-900">{role.name}</h3>
                          <p className="text-xs text-slate-500">
                            {role.scopeUnit} · {role.scopeSector}
                          </p>
                        </div>
                        {canManageRoles && (
                          <button
                            type="button"
                            aria-label={`Excluir perfil ${role.name}`}
                            onClick={() => {
                              setDeleteRoleTarget(role);
                              setDeleteRoleJust('');
                            }}
                            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-red-200 text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      {role.description && (
                        <p className="text-xs text-slate-600">{role.description}</p>
                      )}
                      {permSummary && (
                        <p className="text-xs text-slate-500">{permSummary}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Criar/Editar Equipe */}
      <Modal
        open={teamModalOpen}
        onClose={() => setTeamModalOpen(false)}
        title={editingTeam ? 'Editar equipe' : 'Nova equipe industrial'}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={(e) => void handleSaveTeam(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="team-code" className="block text-xs font-semibold text-slate-700">
                Código
              </label>
              <input
                id="team-code"
                type="text"
                required
                value={teamCode}
                onChange={(e) => setTeamCode(e.target.value)}
                placeholder="EQ-ELE"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm uppercase text-slate-900"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="team-name" className="block text-xs font-semibold text-slate-700">
                Nome da equipe
              </label>
              <input
                id="team-name"
                type="text"
                required
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="Manutenção Elétrica"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="team-unit" className="block text-xs font-semibold text-slate-700">
                Unidade
              </label>
              <input
                id="team-unit"
                type="text"
                required
                value={teamUnit}
                onChange={(e) => setTeamUnit(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="team-sector" className="block text-xs font-semibold text-slate-700">
                Setor
              </label>
              <input
                id="team-sector"
                type="text"
                value={teamSector}
                onChange={(e) => setTeamSector(e.target.value)}
                placeholder="Ex.: Utilidades / Linha 01"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="team-leader" className="block text-xs font-semibold text-slate-700">
                Líder da equipe
              </label>
              <select
                id="team-leader"
                value={teamLeaderId}
                onChange={(e) => setTeamLeaderId(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
              >
                <option value="">Sem líder definido</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.role})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="team-status" className="block text-xs font-semibold text-slate-700">
                Status
              </label>
              <select
                id="team-status"
                value={teamStatus}
                onChange={(e) => setTeamStatus(e.target.value as UserStatus)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
              >
                {USER_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="team-desc" className="block text-xs font-semibold text-slate-700">
              Descrição
            </label>
            <textarea
              id="team-desc"
              rows={2}
              value={teamDesc}
              onChange={(e) => setTeamDesc(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTeamModalOpen(false)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingTeam}
              className="min-h-[44px] rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
            >
              {savingTeam ? 'Salvando...' : 'Salvar equipe'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Membros da Equipe */}
      <Modal
        open={Boolean(membersModalTeam)}
        onClose={() => setMembersModalTeam(null)}
        title={membersModalTeam ? `Membros · ${membersModalTeam.name}` : 'Membros'}
        maxWidthClass="max-w-lg"
      >
        {membersModalTeam && (
          <div className="space-y-4">
            <form onSubmit={(e) => void handleAddMember(e)} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor="member-user" className="block text-xs font-semibold text-slate-700">
                    Usuário
                  </label>
                  <select
                    id="member-user"
                    required
                    value={memberUserId}
                    onChange={(e) => setMemberUserId(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                  >
                    <option value="">Selecionar usuário...</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName} ({u.role})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="member-role" className="block text-xs font-semibold text-slate-700">
                    Função na equipe
                  </label>
                  <input
                    id="member-role"
                    type="text"
                    value={memberRoleInTeam}
                    onChange={(e) => setMemberRoleInTeam(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0E5A6D] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B4A5B]"
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Adicionar integrante</span>
              </button>
            </form>

            {currentTeamMembers.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">
                Nenhum integrante vinculado a esta equipe.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {currentTeamMembers.map((m) => {
                  const u = userMap.get(m.userId);
                  return (
                    <li
                      key={m.id}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm"
                    >
                      <div>
                        <p className="font-medium text-slate-900">
                          {u?.fullName ?? m.userId}
                        </p>
                        <p className="text-xs text-slate-500">
                          {m.roleInTeam} · {u?.role ?? '—'}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remover ${u?.fullName ?? 'membro'} da equipe`}
                        onClick={() => void handleRemoveMember(m.id)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remover</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </Modal>

      {/* Modal: Novo Perfil Customizado */}
      <Modal
        open={roleModalOpen}
        onClose={() => setRoleModalOpen(false)}
        title="Novo perfil customizado"
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={(e) => void handleCreateCustomRole(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="role-name" className="block text-xs font-semibold text-slate-700">
                Nome do perfil
              </label>
              <input
                id="role-name"
                type="text"
                required
                value={roleName}
                onChange={(e) => setRoleName(e.target.value)}
                placeholder="Ex.: Supervisor de Automação"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="role-desc" className="block text-xs font-semibold text-slate-700">
                Descrição
              </label>
              <input
                id="role-desc"
                type="text"
                value={roleDesc}
                onChange={(e) => setRoleDesc(e.target.value)}
                placeholder="Responsável por aprovações técnicas da linha"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="role-unit" className="block text-xs font-semibold text-slate-700">
                Escopo de unidade
              </label>
              <input
                id="role-unit"
                type="text"
                value={roleUnit}
                onChange={(e) => setRoleUnit(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="role-sector" className="block text-xs font-semibold text-slate-700">
                Escopo de setor
              </label>
              <input
                id="role-sector"
                type="text"
                value={roleSector}
                onChange={(e) => setRoleSector(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 p-3 space-y-2.5">
            <p className="text-xs font-semibold text-slate-700">Permissões por módulo</p>
            {(Object.keys(MODULE_LABELS) as PermissionModule[]).map((mod) => (
              <div
                key={mod}
                className="flex flex-col gap-1.5 border-b border-slate-100 pb-2 last:border-b-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="text-xs font-medium text-slate-800">
                  {MODULE_LABELS[mod]}
                </span>
                <div className="flex flex-wrap gap-2">
                  {ACTION_OPTIONS.map((opt) => {
                    const checked = (rolePerms[mod] ?? []).includes(opt.action);
                    return (
                      <label
                        key={opt.action}
                        className="inline-flex cursor-pointer items-center gap-1 text-xs text-slate-600"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRolePerm(mod, opt.action)}
                        />
                        <span>{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRoleModalOpen(false)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingRole}
              className="min-h-[44px] rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
            >
              {savingRole ? 'Salvando...' : 'Criar perfil'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Excluir equipe */}
      <Modal
        open={Boolean(deleteTeamTarget)}
        onClose={() => setDeleteTeamTarget(null)}
        title="Excluir equipe"
        maxWidthClass="max-w-md"
      >
        {deleteTeamTarget && (
          <form onSubmit={(e) => void handleDeleteTeam(e)} className="space-y-4">
            <p className="text-sm text-slate-700">
              A equipe <span className="font-semibold">{deleteTeamTarget.name}</span> e seus
              vínculos de membros serão excluídos logicamente.
            </p>
            <div>
              <label htmlFor="del-team-just" className="block text-xs font-semibold text-slate-700">
                Justificativa
              </label>
              <input
                id="del-team-just"
                type="text"
                required
                minLength={3}
                value={deleteTeamJust}
                onChange={(e) => setDeleteTeamJust(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTeamTarget(null)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[44px] rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800"
              >
                Confirmar exclusão
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Excluir perfil */}
      <Modal
        open={Boolean(deleteRoleTarget)}
        onClose={() => setDeleteRoleTarget(null)}
        title="Excluir perfil customizado"
        maxWidthClass="max-w-md"
      >
        {deleteRoleTarget && (
          <form onSubmit={(e) => void handleDeleteCustomRole(e)} className="space-y-4">
            <p className="text-sm text-slate-700">
              Confirma a exclusão lógica do perfil{' '}
              <span className="font-semibold">{deleteRoleTarget.name}</span>?
            </p>
            <div>
              <label htmlFor="del-role-just" className="block text-xs font-semibold text-slate-700">
                Justificativa
              </label>
              <input
                id="del-role-just"
                type="text"
                required
                minLength={3}
                value={deleteRoleJust}
                onChange={(e) => setDeleteRoleJust(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteRoleTarget(null)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[44px] rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800"
              >
                Confirmar exclusão
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
