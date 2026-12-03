import React, { useState } from 'react';
import { Edit3, KeyRound, Plus, Power } from 'lucide-react';
import { ZodError } from 'zod';
import { useAuth } from '../../app/AuthContext';
import { EmptyState, LoadingState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import { UserStatusText } from '../../components/ui/StatusDisplay';
import { useToast } from '../../components/ui/ToastProvider';
import {
  USER_ROLES,
  USER_STATUSES,
  type UserRole,
  type UserStatus,
} from '../../domain/enums';
import { hasPermission } from '../../domain/permissions';
import type { PublicUser } from '../../domain/types';
import { useUsersList } from '../../services/queries';
import { userService } from '../../services/UserService';

export const UsersPage: React.FC = () => {
  const { session } = useAuth();
  const { showToast } = useToast();
  const users = useUsersList(session);

  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<PublicUser | null>(null);
  const [fullName, setFullName] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [email, setEmail] = useState('');
  const [department, setDepartment] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [role, setRole] = useState<UserRole>('Técnico');
  const [status, setStatus] = useState<UserStatus>('Ativo');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [resetTarget, setResetTarget] = useState<PublicUser | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);

  if (!session) return null;
  if (users === undefined) return <LoadingState label="Carregando usuários..." />;

  const canCreate = hasPermission(session.role, 'users', 'create');
  const canEdit = hasPermission(session.role, 'users', 'edit');
  const canDeactivate = hasPermission(session.role, 'users', 'deactivate');

  const openCreateModal = () => {
    setEditingUser(null);
    setFullName('');
    setEmployeeId('');
    setEmail('');
    setDepartment('Manutenção');
    setJobTitle('Técnico');
    setRole('Técnico');
    setStatus('Ativo');
    setPassword('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (u: PublicUser) => {
    setEditingUser(u);
    setFullName(u.fullName);
    setEmployeeId(u.employeeId);
    setEmail(u.email);
    setDepartment(u.department);
    setJobTitle(u.jobTitle);
    setRole(u.role);
    setStatus(u.status);
    setPassword('');
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      if (editingUser) {
        await userService.update(session, editingUser.id, {
          fullName,
          employeeId,
          email,
          department,
          jobTitle,
          role,
          status,
        });
        showToast(`Usuário "${fullName}" atualizado.`, 'success');
      } else {
        await userService.create(session, {
          fullName,
          employeeId,
          email,
          department,
          jobTitle,
          role,
          status,
          password,
        });
        showToast(`Usuário "${fullName}" criado localmente.`, 'success');
      }
      setFormOpen(false);
    } catch (err) {
      if (err instanceof ZodError) {
        setFormError(err.issues[0]?.message ?? 'Verifique os campos preenchidos.');
      } else {
        setFormError(err instanceof Error ? err.message : 'Erro ao salvar usuário.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (u: PublicUser) => {
    try {
      const updated = await userService.toggleStatus(session, u.id);
      showToast(
        `Usuário "${updated.fullName}" agora está ${updated.status}.`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao alterar status.', 'error');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);
    setSaving(true);
    try {
      await userService.resetPassword(
        session,
        resetTarget.id,
        newPassword,
        confirmNewPassword
      );
      showToast(`Senha de "${resetTarget.fullName}" redefinida.`, 'success');
      setResetTarget(null);
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err) {
      if (err instanceof ZodError) {
        setResetError(err.issues[0]?.message ?? 'Senha inválida.');
      } else {
        setResetError(err instanceof Error ? err.message : 'Erro ao redefinir senha.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Usuários</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Perfis e permissões locais ({users.length} cadastrado(s)). Usuários nunca são
            excluídos, apenas ativados ou desativados.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Novo usuário</span>
          </button>
        )}
      </div>

      {users.length === 0 ? (
        <EmptyState
          title="Nenhum usuário encontrado"
          description="Cadastre usuários locais para testar os diferentes perfis de acesso."
        />
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Nome / E-mail</th>
                  <th className="px-4 py-3">Matrícula</th>
                  <th className="px-4 py-3">Departamento / Cargo</th>
                  <th className="px-4 py-3">Perfil</th>
                  <th className="px-4 py-3">Status</th>
                  {(canEdit || canDeactivate) && (
                    <th className="px-4 py-3 text-right">Ações</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{u.fullName}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">
                      {u.employeeId}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {u.department} · {u.jobTitle}
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold text-[#0E5A6D]">
                      {u.role}
                    </td>
                    <td className="px-4 py-3">
                      <UserStatusText status={u.status} />
                    </td>
                    {(canEdit || canDeactivate) && (
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(u)}
                                aria-label={`Editar usuário ${u.fullName}`}
                                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                              >
                                <Edit3 className="h-4 w-4" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setResetTarget(u);
                                  setNewPassword('');
                                  setConfirmNewPassword('');
                                  setResetError(null);
                                }}
                                aria-label={`Redefinir senha de ${u.fullName}`}
                                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                              >
                                <KeyRound className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </>
                          )}
                          {canDeactivate && (
                            <button
                              type="button"
                              onClick={() => void handleToggleStatus(u)}
                              aria-label={`${u.status === 'Ativo' ? 'Desativar' : 'Ativar'} usuário ${u.fullName}`}
                              className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-amber-50 hover:text-amber-800"
                            >
                              <Power className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 md:hidden">
            {users.map((u) => (
              <div
                key={u.id}
                className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{u.fullName}</p>
                    <p className="text-xs text-slate-500">
                      {u.employeeId} · {u.email}
                    </p>
                  </div>
                  <UserStatusText status={u.status} />
                </div>
                <p className="text-xs text-slate-600">
                  <strong className="text-[#0E5A6D]">{u.role}</strong> · {u.department} ·{' '}
                  {u.jobTitle}
                </p>
                {(canEdit || canDeactivate) && (
                  <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-2.5">
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="min-h-[40px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget(u);
                            setNewPassword('');
                            setConfirmNewPassword('');
                            setResetError(null);
                          }}
                          className="min-h-[40px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800"
                        >
                          Senha
                        </button>
                      </>
                    )}
                    {canDeactivate && (
                      <button
                        type="button"
                        onClick={() => void handleToggleStatus(u)}
                        className="min-h-[40px] flex-1 rounded-lg border border-amber-200 bg-amber-50 px-3 text-xs font-medium text-amber-900"
                      >
                        {u.status === 'Ativo' ? 'Desativar' : 'Ativar'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {/* Modal criar/editar usuário */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingUser ? `Editar ${editingUser.fullName}` : 'Novo usuário local'}
      >
        <form onSubmit={handleSaveUser} className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
            >
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="usr-name" className="block text-sm font-medium text-slate-700">
              Nome completo *
            </label>
            <input
              id="usr-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="usr-emp" className="block text-sm font-medium text-slate-700">
                Matrícula *
              </label>
              <input
                id="usr-emp"
                type="text"
                required
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>

            <div>
              <label htmlFor="usr-email" className="block text-sm font-medium text-slate-700">
                E-mail *
              </label>
              <input
                id="usr-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="usr-dept" className="block text-sm font-medium text-slate-700">
                Departamento *
              </label>
              <input
                id="usr-dept"
                type="text"
                required
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="usr-job" className="block text-sm font-medium text-slate-700">
                Cargo *
              </label>
              <input
                id="usr-job"
                type="text"
                required
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="usr-role" className="block text-sm font-medium text-slate-700">
                Perfil *
              </label>
              <select
                id="usr-role"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {USER_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="usr-status" className="block text-sm font-medium text-slate-700">
                Status *
              </label>
              <select
                id="usr-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as UserStatus)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {USER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!editingUser && (
            <div>
              <label htmlFor="usr-pass" className="block text-sm font-medium text-slate-700">
                Senha inicial (mínimo 8 caracteres) *
              </label>
              <input
                id="usr-pass"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
            >
              {saving ? 'Salvando...' : 'Salvar'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal redefinir senha */}
      <Modal
        open={resetTarget !== null}
        onClose={() => setResetTarget(null)}
        title={`Redefinir senha — ${resetTarget?.fullName ?? ''}`}
      >
        <form onSubmit={handleResetPassword} className="space-y-4">
          {resetError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
            >
              {resetError}
            </div>
          )}
          <div>
            <label htmlFor="rst-pass" className="block text-sm font-medium text-slate-700">
              Nova senha (mínimo 8 caracteres)
            </label>
            <input
              id="rst-pass"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="rst-confirm" className="block text-sm font-medium text-slate-700">
              Confirmar nova senha
            </label>
            <input
              id="rst-confirm"
              type="password"
              required
              minLength={8}
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setResetTarget(null)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white"
            >
              {saving ? 'Atualizando...' : 'Redefinir senha'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
