import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Cloud, ShieldCheck, Wifi, WifiOff } from 'lucide-react';
import { ZodError } from 'zod';
import { useAuth } from '../../app/AuthContext';
import { useCloudAuth } from '../../app/CloudAuthContext';
import { APP_VERSION } from '../../domain/enums';
import { LOCAL_LOGIN_DISCLAIMER } from '../../services/AuthProvider';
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
  const [submitting, setSubmitting] = useState(false);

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
    const summary = await signInWithGoogle();
    if (summary) {
      await refreshSession();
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
                Etapa 1 · Fundação Offline-First ({APP_VERSION})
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

            <div className="pt-2 border-t border-slate-200">
              <p className="mb-2 text-center text-xs text-slate-500">
                Já utiliza o IMS em outro dispositivo?
              </p>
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
