import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Cloud,
  CloudOff,
  Database,
  Download,
  HardDrive,
  LogOut,
  PlayCircle,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { useCloudAuth } from '../../app/CloudAuthContext';
import { LoadingState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/ToastProvider';
import {
  APP_VERSION,
  ENTITY_LABELS,
  LOCAL_SCHEMA_VERSION,
  OPERATION_LABELS,
} from '../../domain/enums';
import { hasPermission } from '../../domain/permissions';
import { formatDateTimeBR } from '../../domain/rules';
import { PWAInstallButton } from '../../pwa/PWAInstallButton';
import { checkForAppUpdate } from '../../pwa/registerSW';
import { authProvider, LOCAL_LOGIN_DISCLAIMER } from '../../services/AuthProvider';
import {
  exportFullBackup,
  importFullBackup,
  parseAndValidateBackupJson,
  type ParsedBackupBundle,
} from '../../services/backupService';
import { settingsService } from '../../services/DashboardService';
import {
  useAppSettings,
  useHasActiveDemoData,
  usePendingSyncOperations,
} from '../../services/queries';
import { useOnlineStatus } from '../../sync/useOnlineStatus';

function formatBytes(bytes: number | null): string {
  if (bytes === null || bytes === undefined) return 'Indisponível';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const SettingsPage: React.FC = () => {
  const { session, refreshSession } = useAuth();
  const {
    cloudUser,
    syncing,
    lastSyncedAt,
    syncError,
    signInWithGoogle,
    signOutCloud,
    syncNow,
  } = useCloudAuth();
  const isOnline = useOnlineStatus();
  const { showToast } = useToast();
  const settings = useAppSettings(session);
  const pendingOps = usePendingSyncOperations() ?? [];
  const hasDemo = useHasActiveDemoData();

  const [sessionHours, setSessionHours] = useState(12);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Local JSON Backup & Restore state
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingBackup, setPendingBackup] = useState<{
    fileName: string;
    bundle: ParsedBackupBundle;
  } | null>(null);
  const [importMode, setImportMode] = useState<'replace' | 'merge'>('replace');

  useEffect(() => {
    if (settings) {
      setSessionHours(settings.sessionExpirationHours);
    }
  }, [settings]);

  if (!session) return null;
  if (settings === undefined || settings === null) {
    return <LoadingState label="Carregando configurações locais..." />;
  }

  const isAdmin = hasPermission(session.role, 'settings', 'manageAll');

  const handleCheckStorage = async () => {
    setBusyAction('storage');
    try {
      const info = await authProvider.requestPersistentStorage();
      showToast(
        info.persisted
          ? 'Armazenamento persistente concedido pelo navegador.'
          : 'Verificação concluída (armazenamento persistente não concedido pelo navegador).',
        info.persisted ? 'success' : 'info'
      );
    } catch {
      showToast('Não foi possível consultar a API de armazenamento.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCheckAppUpdate = async () => {
    setBusyAction('app-update');
    try {
      const result = await checkForAppUpdate();
      if (result.status === 'updated') {
        showToast('Nova versão aplicada. Recarregando aplicativo...', 'success');
      } else if (result.status === 'offline') {
        showToast('Sem conexão para verificar atualizações no momento.', 'info');
      } else {
        showToast(`O IMS já está na versão mais recente (v${APP_VERSION}).`, 'success');
      }
    } catch {
      showToast('Não foi possível verificar atualizações agora.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveSessionExpiration = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('session');
    try {
      await settingsService.updateSessionExpirationHours(session, sessionHours);
      showToast(
        `Expiração da sessão local atualizada para ${sessionHours} hora(s).`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao atualizar expiração da sessão.',
        'error'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleLoadDemo = async () => {
    setBusyAction('demo-load');
    try {
      const res = await settingsService.loadDemo(session);
      if (res.alreadyExists) {
        showToast('Os dados demonstrativos já estão presentes (carga idempotente).', 'info');
      } else {
        showToast(
          `Cenário demonstrativo carregado (${res.createdCounts.equipment} equip., ${res.createdCounts.workOrders} OT, ${res.createdCounts.activities} atividades).`,
          'success'
        );
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao carregar dados demonstrativos.',
        'error'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoveDemo = async () => {
    setBusyAction('demo-remove');
    try {
      const count = await settingsService.removeDemo(session);
      showToast(
        count > 0
          ? `${count} registro(s) demonstrativo(s) removidos logicamente com auditoria.`
          : 'Não há registros demonstrativos ativos para remover.',
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao remover dados demonstrativos.',
        'error'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportLocalBackup = async () => {
    setBusyAction('backup-export');
    try {
      const res = await exportFullBackup(session);
      showToast(
        `Backup ${res.fileName} salvo na ${res.savedLocation} (${res.summary.totalRecords} registro(s), ${formatBytes(res.sizeBytes)}).`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao exportar backup local.',
        'error'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const bundle = parseAndValidateBackupJson(text);
      setImportMode('replace');
      setPendingBackup({ fileName: file.name, bundle });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Arquivo de backup inválido.',
        'error'
      );
    }
  };

  const handleConfirmImportBackup = async () => {
    if (!pendingBackup) return;
    setBusyAction('backup-import');
    try {
      const res = await importFullBackup(pendingBackup.bundle, {
        mode: importMode,
        preserveCurrentSession: true,
      });
      await refreshSession();
      setPendingBackup(null);
      showToast(
        res.sessionCleared
          ? `Backup restaurado (${res.importedRecords} registro(s)). Faça login com o usuário restaurado.`
          : `Backup importado com sucesso (${res.importedRecords} registro(s) carregado(s)).`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao restaurar backup.',
        'error'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const storageStatusLabel =
    settings.persistentStorage.persisted === true
      ? 'Concedido (Persistente)'
      : settings.persistentStorage.persisted === false
        ? 'Não concedido (Melhor esforço)'
        : 'Ainda não verificado';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Configurações</h1>
        <p className="mt-0.5 text-sm text-slate-600">
          Sincronização em nuvem, armazenamento offline, informações do dispositivo e fila local.
        </p>
      </div>

      {/* Sincronização em nuvem (Conta Google) */}
      <section
        data-testid="cloud-sync-settings-card"
        className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            {cloudUser ? (
              <Cloud className="mt-0.5 h-5 w-5 shrink-0 text-[#0E5A6D]" aria-hidden="true" />
            ) : (
              <CloudOff className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
            )}
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Sincronização em nuvem (Conta Google)
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                {cloudUser
                  ? 'Seus dados locais de equipamentos, OTs, atividades, fotos e histórico são sincronizados com segurança na nuvem.'
                  : 'Conecte sua conta Google para manter backup em nuvem e sincronizar os dados entre dispositivos, preservando o funcionamento offline.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {cloudUser ? (
              <>
                <button
                  type="button"
                  onClick={() => void syncNow(false)}
                  disabled={syncing || !isOnline}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0B4A5B] disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{syncing ? 'Sincronizando...' : 'Sincronizar agora'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void signOutCloud()}
                  disabled={syncing}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>Desconectar conta</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                disabled={syncing || !isOnline}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0B4A5B] disabled:opacity-50"
              >
                <Cloud className="h-4 w-4" aria-hidden="true" />
                <span>{syncing ? 'Conectando...' : 'Entrar com Google'}</span>
              </button>
            )}
          </div>
        </div>

        {cloudUser && (
          <dl className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-slate-500">Conta conectada</dt>
              <dd className="mt-0.5 font-medium text-slate-900">
                {cloudUser.displayName}
                {cloudUser.email ? ` (${cloudUser.email})` : ''}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Última sincronização</dt>
              <dd className="mt-0.5 font-mono text-xs text-slate-700 tabular-nums">
                {lastSyncedAt ? formatDateTimeBR(lastSyncedAt) : 'Aguardando sincronização'}
              </dd>
            </div>
          </dl>
        )}

        {syncError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{syncError}</span>
          </div>
        )}
      </section>

      {/* Backup e Restauração Local (.json) — 100% offline */}
      <section
        data-testid="local-backup-settings-card"
        className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Database className="mt-0.5 h-5 w-5 shrink-0 text-[#0E5A6D]" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Backup e Restauração Local (.json)
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Exporte todos os dados do IMS (equipamentos, sub-ativos, OTs, atividades, fotos,
                equipes, usuários e auditoria) para a pasta Downloads. Em caso de desinstalação e
                reinstalação, importe o arquivo para recuperar tudo rapidamente — mesmo offline.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleExportLocalBackup()}
              disabled={busyAction !== null}
              data-testid="export-backup-btn"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0B4A5B] disabled:opacity-50"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>
                {busyAction === 'backup-export'
                  ? 'Exportando...'
                  : 'Exportar backup (.json)'}
              </span>
            </button>

            {isAdmin && (
              <>
                <input
                  ref={backupFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => void handleSelectBackupFile(e)}
                  data-testid="import-backup-input"
                  aria-label="Selecionar arquivo de backup JSON para importar"
                  className="sr-only"
                />
                <button
                  type="button"
                  onClick={() => backupFileInputRef.current?.click()}
                  disabled={busyAction !== null}
                  data-testid="import-backup-btn"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                >
                  <Upload className="h-4 w-4 text-[#0E5A6D]" aria-hidden="true" />
                  <span>Importar backup (.json)</span>
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Aviso permanente de login local */}
      <div
        role="note"
        data-testid="local-login-disclaimer"
        className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
      >
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
        <div>
          <p className="font-semibold">{LOCAL_LOGIN_DISCLAIMER}</p>
          <p className="mt-0.5 text-xs text-amber-900">
            A autenticação local identifica o operador e aplica a matriz de perfis no
            dispositivo mesmo sem internet. A conta Google acima realiza a sincronização dos
            dados em nuvem.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Dados do dispositivo */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Dados do dispositivo</h2>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCheckAppUpdate()}
                disabled={busyAction === 'app-update'}
                data-testid="settings-check-update-btn"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${busyAction === 'app-update' ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>
                  {busyAction === 'app-update' ? 'Verificando...' : 'Verificar atualização'}
                </span>
              </button>
              <PWAInstallButton compact />
            </div>
          </div>
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-slate-500">Device ID (abreviado)</dt>
              <dd className="mt-0.5 font-mono font-semibold text-[#0E5A6D]">
                {settings.deviceId.slice(0, 8).toUpperCase()} ({settings.deviceShortCode})
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Versão do aplicativo</dt>
              <dd className="mt-0.5 font-mono font-medium text-slate-900">v{APP_VERSION}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Versão do esquema local</dt>
              <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                v{settings.schemaVersion || LOCAL_SCHEMA_VERSION} (IndexedDB / Dexie)
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Contador provisório de OTs</dt>
              <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                {settings.workOrderCounter}
              </dd>
            </div>
          </dl>
        </section>

        {/* Armazenamento persistente */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <HardDrive className="h-4 w-4 text-[#0E5A6D]" aria-hidden="true" />
              <span>Armazenamento persistente</span>
            </h2>
            <button
              type="button"
              onClick={() => void handleCheckStorage()}
              disabled={busyAction === 'storage'}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Verificar</span>
            </button>
          </div>
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-slate-500">Status (navigator.storage.persist)</dt>
              <dd className="mt-0.5 font-semibold text-slate-900">{storageStatusLabel}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Uso estimado / Cota</dt>
              <dd className="mt-0.5 font-mono text-xs font-medium text-slate-900 tabular-nums">
                {formatBytes(settings.persistentStorage.usageBytes)} /{' '}
                {formatBytes(settings.persistentStorage.quotaBytes)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-slate-500">Última verificação</dt>
              <dd className="mt-0.5 font-mono text-xs text-slate-600 tabular-nums">
                {formatDateTimeBR(settings.persistentStorage.checkedAt)}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Seções exclusivas de Administrador */}
      {isAdmin && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Expiração da sessão local (Administrador)
            </h2>
            <form onSubmit={handleSaveSessionExpiration} className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[160px]">
                <label
                  htmlFor="session-exp-hours"
                  className="block text-xs font-medium text-slate-600"
                >
                  Duração absoluta da sessão (horas)
                </label>
                <input
                  id="session-exp-hours"
                  type="number"
                  min={1}
                  max={168}
                  value={sessionHours}
                  onChange={(e) => setSessionHours(Number(e.target.value))}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
              </div>
              <button
                type="submit"
                disabled={busyAction === 'session'}
                className="min-h-[44px] rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
              >
                Salvar expiração
              </button>
            </form>
            <p className="text-xs text-slate-500">
              Padrão: 12 horas. Ao expirar, o operador deve informar a senha novamente (validada
              localmente, inclusive offline).
            </p>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Dados demonstrativos (Administrador)
            </h2>
            <p className="text-xs text-slate-600">
              Carrega o cenário padrão (OT-TESTE-001, MQ-001/002/003, AT-001/002/003) marcado
              com <code className="font-mono">isDemo = true</code> via{' '}
              <code className="font-mono">commitChange</code>. A carga é idempotente e a remoção
              executa exclusão lógica auditada.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleLoadDemo()}
                disabled={busyAction !== null}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
              >
                <PlayCircle className="h-4 w-4" aria-hidden="true" />
                <span>Carregar dados demonstrativos</span>
              </button>
              <button
                type="button"
                onClick={() => void handleRemoveDemo()}
                disabled={!hasDemo || busyAction !== null}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-100 disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>Remover dados demonstrativos</span>
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Lista de operações pendentes */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Database className="h-4 w-4 text-[#0E5A6D]" aria-hidden="true" />
              <span>Fila local de operações pendentes ({pendingOps.length})</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              {cloudUser
                ? 'Alterações feitas offline ficam enfileiradas aqui até a próxima sincronização em nuvem.'
                : 'Conecte sua conta Google acima para enviar as alterações locais para a nuvem.'}
            </p>
          </div>
          {cloudUser && pendingOps.length > 0 && (
            <button
              type="button"
              onClick={() => void syncNow(false)}
              disabled={syncing || !isOnline}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{syncing ? 'Sincronizando...' : 'Sincronizar fila'}</span>
            </button>
          )}
        </div>

        {pendingOps.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">
            Nenhuma operação pendente registrada na fila local.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Entidade</th>
                  <th className="px-4 py-2.5 font-semibold">Operação</th>
                  <th className="px-4 py-2.5 font-semibold">Registro</th>
                  <th className="px-4 py-2.5 font-semibold">Versão base</th>
                  <th className="px-4 py-2.5 font-semibold">Criado em</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pendingOps.map((op) => (
                  <tr key={op.operationId}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {ENTITY_LABELS[op.entity]}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">
                      {OPERATION_LABELS[op.operation]}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">
                      {op.recordId.slice(0, 8)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                      v{op.baseVersion}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                      {formatDateTimeBR(op.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal de confirmação de importação de backup */}
      <Modal
        open={Boolean(pendingBackup)}
        title="Confirmar importação de backup local"
        onClose={() => {
          if (busyAction !== 'backup-import') setPendingBackup(null);
        }}
        maxWidthClass="max-w-lg"
      >
        {pendingBackup && (
          <div className="space-y-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 space-y-1">
              <p>
                <span className="font-semibold text-slate-900">Arquivo:</span>{' '}
                <span className="font-mono">{pendingBackup.fileName}</span>
              </p>
              <p>
                <span className="font-semibold text-slate-900">Exportado em:</span>{' '}
                {formatDateTimeBR(pendingBackup.bundle.payload.exportedAt)}
                {pendingBackup.bundle.payload.exportedBy
                  ? ` por ${pendingBackup.bundle.payload.exportedBy.fullName}`
                  : ''}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 p-2.5">
                <p className="text-[11px] text-slate-500">Equipamentos</p>
                <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                  {pendingBackup.bundle.summary.rootEquipment}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-2.5">
                <p className="text-[11px] text-slate-500">Sub-ativos</p>
                <p className="mt-0.5 text-base font-bold text-[#0E5A6D] tabular-nums">
                  {pendingBackup.bundle.summary.subAssets}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-2.5">
                <p className="text-[11px] text-slate-500">OTs / Ativ.</p>
                <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                  {pendingBackup.bundle.summary.workOrders} /{' '}
                  {pendingBackup.bundle.summary.activities}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-2.5">
                <p className="text-[11px] text-slate-500">Usuários / Fotos</p>
                <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                  {pendingBackup.bundle.summary.activeUsers} /{' '}
                  {pendingBackup.bundle.summary.attachments}
                </p>
              </div>
            </div>

            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-slate-800">
                Modo de restauração
              </legend>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                <input
                  type="radio"
                  name="backup-import-mode"
                  value="replace"
                  checked={importMode === 'replace'}
                  onChange={() => setImportMode('replace')}
                  className="mt-0.5"
                />
                <span className="text-xs text-slate-700">
                  <strong className="block text-slate-900">
                    Substituir dados atuais (Restauração completa)
                  </strong>
                  Limpa a base local e restaura exatamente o conteúdo do arquivo de backup. Ideal
                  após reinstalar o aplicativo.
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                <input
                  type="radio"
                  name="backup-import-mode"
                  value="merge"
                  checked={importMode === 'merge'}
                  onChange={() => setImportMode('merge')}
                  className="mt-0.5"
                />
                <span className="text-xs text-slate-700">
                  <strong className="block text-slate-900">Mesclar com dados atuais</strong>
                  Mantém registros locais existentes e adiciona ou atualiza registros presentes no
                  arquivo de backup.
                </span>
              </label>
            </fieldset>

            <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={busyAction === 'backup-import'}
                onClick={() => setPendingBackup(null)}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busyAction === 'backup-import'}
                onClick={() => void handleConfirmImportBackup()}
                data-testid="confirm-import-backup-btn"
                className="min-h-[42px] rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B4A5B] disabled:opacity-50"
              >
                {busyAction === 'backup-import'
                  ? 'Restaurando dados...'
                  : 'Confirmar restauração'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
