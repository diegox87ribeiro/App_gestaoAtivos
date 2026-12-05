import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  ShieldCheck,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { ZodError } from 'zod';
import { useAuth } from '../../app/AuthContext';
import { useCloudAuth } from '../../app/CloudAuthContext';
import { APP_VERSION } from '../../domain/enums';
import { LOCAL_LOGIN_DISCLAIMER } from '../../services/AuthProvider';
import {
  importFullBackup,
  parseAndValidateBackupJson,
  type ParsedBackupBundle,
} from '../../services/backupService';
import { useOnlineStatus } from '../../sync/useOnlineStatus';

export const AuthScreen: React.FC = () => {
  const navigate = useNavigate();
  const {
    hasAnyUser,
    sessionExpired,
    expiredIdentifier,
    setupFirstAdmin,
    login,
    refreshSession,
  } = useAuth();
  const { signInWithGoogle, syncing } = useCloudAuth();
  const isOnline = useOnlineStatus();

  // First-run admin setup fields
  const [fullName, setFullName] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [email, setEmail] = useState('');
  const [department, setDepartment] = useState('Engenharia');
  const [jobTitle, setJobTitle] = useState('Administrador');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Login fields
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [restoreSuccess, setRestoreSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Offline JSON backup restore state (works right after app reinstall)
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingBackup, setPendingBackup] = useState<{
    fileName: string;
    bundle: ParsedBackupBundle;
  } | null>(null);
  const [restoringBackup, setRestoringBackup] = useState(false);

  useEffect(() => {
    if (expiredIdentifier) {
      setIdentifier(expiredIdentifier);
    }
  }, [expiredIdentifier]);

  const extractError = (err: unknown): string => {
    if (err instanceof ZodError) {
      return err.issues[0]?.message ?? 'Dados inválidos.';
    }
    if (err instanceof Error) return err.message;
    return 'Ocorreu um erro inesperado.';
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await setupFirstAdmin({
        fullName,
        employeeId,
        email,
        department,
        jobTitle,
        password,
        confirmPassword,
      });
      navigate('/', { replace: true });
    } catch (err) {
      setError(extractError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(identifier, loginPassword);
      setLoginPassword('');
      navigate('/', { replace: true });
    } catch (err) {
      setError(extractError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestoreFromCloud = async () => {
    setError(null);
    setRestoreSuccess(null);
    const summary = await signInWithGoogle();
    if (summary) {
      await refreshSession();
    }
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setRestoreSuccess(null);
    try {
      const text = await file.text();
      const bundle = parseAndValidateBackupJson(text);
      setPendingBackup({ fileName: file.name, bundle });
    } catch (err) {
      setError(extractError(err));
    }
  };

  const handleConfirmRestoreBackup = async () => {
    if (!pendingBackup) return;
    setError(null);
    setRestoringBackup(true);
    try {
      const res = await importFullBackup(pendingBackup.bundle, {
        mode: 'replace',
        preserveCurrentSession: false,
      });
      const firstActiveUser = pendingBackup.bundle.payload.data.users.find(
        (u) => !u.deletedAt && u.status !== 'Inativo',
      );
      if (firstActiveUser) {
        setIdentifier(firstActiveUser.employeeId || firstActiveUser.email);
      }
      setPendingBackup(null);
      await refreshSession();
      setRestoreSuccess(
        `Backup restaurado com sucesso (${res.summary.rootEquipment} equip., ${res.summary.subAssets} sub-ativo(s), ${res.summary.workOrders} OT(s), ${res.summary.activities} atividade(s)). Informe sua senha para entrar.`,
      );
    } catch (err) {
      setError(extractError(err));
    } finally {
      setRestoringBackup(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8FAFC] px-4 py-8">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0E5A6D] text-sm font-bold text-white">
              IMS
            </span>
            <div>
              <h1 className="text-base font-bold text-slate-900">
                Industrial Management System
              </h1>
              <p className="text-xs text-slate-500">
                Gestão Industrial Offline-First · v{APP_VERSION}
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1 text-xs font-semibold ${
              isOnline ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {isOnline ? (
              <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isOnline ? 'Online' : 'Offline'}</span>
          </span>
        </div>

        <hr className="my-5 border-slate-200" />

        <input
          ref={backupInputRef}
          type="file"
          accept=".json,application/json"
          onChange={(e) => void handleSelectBackupFile(e)}
          data-testid="auth-restore-backup-input"
          aria-label="Selecionar arquivo de backup JSON do IMS"
          className="sr-only"
        />

        {restoreSuccess && (
          <div
            role="status"
            data-testid="auth-restore-success"
            className="mb-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>{restoreSuccess}</span>
          </div>
        )}

        {pendingBackup && (
          <div
            data-testid="auth-restore-preview"
            className="mb-4 space-y-3 rounded-lg border border-[#0E5A6D]/30 bg-[#E6F2F5]/60 p-3.5 text-xs text-slate-700"
          >
            <div>
              <p className="font-semibold text-slate-900">
                Backup validado: <span className="font-mono">{pendingBackup.fileName}</span>
              </p>
              <p className="mt-1 text-slate-600 tabular-nums">
                {pendingBackup.bundle.summary.activeUsers} usuário(s) ·{' '}
                {pendingBackup.bundle.summary.rootEquipment} equipamento(s) ·{' '}
                {pendingBackup.bundle.summary.subAssets} sub-ativo(s) ·{' '}
                {pendingBackup.bundle.summary.workOrders} OT(s) ·{' '}
                {pendingBackup.bundle.summary.activities} atividade(s)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={restoringBackup}
                onClick={() => void handleConfirmRestoreBackup()}
                data-testid="auth-confirm-restore-backup-btn"
                className="min-h-[38px] rounded-lg bg-[#0E5A6D] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
              >
                {restoringBackup ? 'Restaurando...' : 'Confirmar restauração do backup'}
              </button>
              <button
                type="button"
                disabled={restoringBackup}
                onClick={() => setPendingBackup(null)}
                className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        {!hasAnyUser ? (
          <form onSubmit={handleSetupSubmit} className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Configuração inicial do dispositivo
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Crie o primeiro usuário Administrador local para iniciar o uso do IMS
                neste navegador. Nenhum usuário padrão é pré-cadastrado.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label htmlFor="setup-name" className="block text-sm font-medium text-slate-700">
                Nome completo
              </label>
              <input
                id="setup-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ex.: Carlos Alberto Silva"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none focus:ring-2 focus:ring-[#0E5A6D]/20"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="setup-employee-id"
                  className="block text-sm font-medium text-slate-700"
                >
                  Matrícula
                </label>
                <input
                  id="setup-employee-id"
                  type="text"
                  required
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  placeholder="Ex.: ADM-001"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none focus:ring-2 focus:ring-[#0E5A6D]/20"
                />
              </div>

              <div>
                <label htmlFor="setup-email" className="block text-sm font-medium text-slate-700">
                  E-mail
                </label>
                <input
                  id="setup-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@empresa.com"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none focus:ring-2 focus:ring-[#0E5A6D]/20"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="setup-department"
                  className="block text-sm font-medium text-slate-700"
                >
                  Departamento
                </label>
                <input
                  id="setup-department"
                  type="text"
                  required
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none focus:ring-2 focus:ring-[#0E5A6D]/20"
                />
              </div>
              <div>
                <label
                  htmlFor="setup-job-title"
                  className="block text-sm font-medium text-slate-700"
                >
                  Cargo
                </label>
                <input
                  id="setup-job-title"
                  type="text"
                  required
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none focus:ring-2 focus:ring-[#0E5A6D]/20"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="setup-password"
                className="block text-sm font-medium text-slate-700"
              >
                Senha (mínimo 8 caracteres)
              </label>
              <input
                id="setup-password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none focus:ring-2 focus:ring-[#0E5A6D]/20"
              />
            </div>

            <div>
              <label
                htmlFor="setup-confirm-password"
                className="block text-sm font-medium text-slate-700"
              >
                Confirmar senha
              </label>
              <input
                id="setup-confirm-password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none focus:ring-2 focus:ring-[#0E5A6D]/20"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || syncing}
              className="min-h-[46px] w-full rounded-lg bg-[#0E5A6D] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0B4A5B] disabled:opacity-50"
            >
              {submitting ? 'Gerando credencial local (PBKDF2)...' : 'Criar Administrador e entrar'}
            </button>

            <div className="space-y-2 pt-2 border-t border-slate-200">
              <p className="text-center text-xs text-slate-500">
                Reinstalou o aplicativo ou possui um backup?
              </p>
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                disabled={submitting || syncing || restoringBackup}
                data-testid="auth-restore-backup-btn"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#0E5A6D]/40 bg-[#E6F2F5]/40 px-4 py-2 text-sm font-semibold text-[#0E5A6D] transition-colors hover:bg-[#E6F2F5] disabled:opacity-50"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>Restaurar backup local (.json)</span>
              </button>
              <button
                type="button"
                onClick={() => void handleRestoreFromCloud()}
                disabled={submitting || syncing || !isOnline}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                <Cloud className="h-4 w-4 text-[#0E5A6D]" aria-hidden="true" />
                <span>
                  {syncing
                    ? 'Restaurando dados da nuvem...'
                    : 'Restaurar dados com conta Google'}
                </span>
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Entrar no IMS</h2>
              <p className="mt-1 text-sm text-slate-600">
                Informe sua matrícula ou e-mail e sua senha cadastrada neste dispositivo.
              </p>
            </div>

            {sessionExpired && (
              <div
                role="status"
                className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
              >
                Sua sessão local expirou. Informe sua senha novamente para continuar (funciona
                mesmo offline).
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="login-identifier"
                className="block text-sm font-medium text-slate-700"
              >
                Matrícula ou e-mail
              </label>
              <input
                id="login-identifier"
                type="text"
                required
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Ex.: ADM-001 ou admin@empresa.com"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none focus:ring-2 focus:ring-[#0E5A6D]/20"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-sm font-medium text-slate-700"
              >
                Senha
              </label>
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0E5A6D] focus:outline-none focus:ring-2 focus:ring-[#0E5A6D]/20"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="min-h-[46px] w-full rounded-lg bg-[#0E5A6D] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0B4A5B] disabled:opacity-50"
            >
              {submitting ? 'Validando credenciais...' : 'Entrar'}
            </button>

            <div className="pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                disabled={submitting || restoringBackup}
                data-testid="auth-restore-backup-btn"
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5 text-[#0E5A6D]" aria-hidden="true" />
                <span>Restaurar backup local (.json)</span>
              </button>
            </div>
          </form>
        )}

        <div className="mt-6 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0E5A6D]" aria-hidden="true" />
          <span>{LOCAL_LOGIN_DISCLAIMER}</span>
        </div>
      </div>
    </div>
  );
};
