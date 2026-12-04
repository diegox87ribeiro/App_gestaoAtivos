import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Cloud,
  CloudCog,
  Code2,
  Cpu,
  Database,
  FileSpreadsheet,
  FolderKanban,
  GanttChart,
  GitBranch,
  History,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Users,
  UsersRound,
  Wifi,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { useCloudAuth } from '../../app/CloudAuthContext';
import { ACTIVE_MODULES, FUTURE_MODULES } from '../../domain/enums';
import { hasPermission } from '../../domain/permissions';
import { formatDateTimeBR } from '../../domain/rules';
import type { GlobalSearchResult } from '../../domain/types';
import { PWAInstallButton } from '../../pwa/PWAInstallButton';
import { useServiceWorkerRegistration } from '../../pwa/registerSW';
import { dashboardService } from '../../services/DashboardService';
import { notificationService } from '../../services/NotificationService';
import {
  useHasActiveDemoData,
  useNotifications,
  usePendingSyncCount,
  useUnreadNotificationCount,
} from '../../services/queries';
import { useOnlineStatus } from '../../sync/useOnlineStatus';
import { PendingQueueModal } from './PendingQueueModal';

const MODULE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  equipment: Cpu,
  'work-orders': Wrench,
  activities: CheckSquare,
  workflow: GitBranch,
  approvals: ShieldCheck,
  teams: UsersRound,
  sync: CloudCog,
  history: History,
  users: Users,
  settings: Settings,
  requisitions: ClipboardList,
  materials: Package,
  purchases: ShoppingCart,
  'machine-programs': Code2,
  gantt: GanttChart,
  reports: BarChart3,
  'export-integration': FileSpreadsheet,
};

export const AppShell: React.FC = () => {
  const { session, logout } = useAuth();
  const { cloudUser, syncing } = useCloudAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isOnline = useOnlineStatus();
  const hasDemoData = useHasActiveDemoData();
  const pendingCount = usePendingSyncCount();
  const notifications = useNotifications(session?.userId) ?? [];
  const unreadNotifCount = useUnreadNotificationCount(session?.userId);
  const swState = useServiceWorkerRegistration();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [queueModalOpen, setQueueModalOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  // Pesquisa global
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GlobalSearchResult | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const notifBoxRef = useRef<HTMLDivElement>(null);
  const mainScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!session || !searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await dashboardService.globalSearch(session, searchQuery);
        if (!cancelled) {
          setSearchResults(res);
          setSearchOpen(true);
        }
      } catch {
        if (!cancelled) setSearchResults(null);
      }
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, session]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
      if (notifBoxRef.current && !notifBoxRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  if (!session) return null;

  const visibleActiveModules = ACTIVE_MODULES.filter(
    (m) => !m.permissionModule || hasPermission(session.role, m.permissionModule, 'view')
  );

  const totalSearchMatches = searchResults
    ? searchResults.equipment.length +
      searchResults.workOrders.length +
      searchResults.activities.length
    : 0;

  const handleSelectSearchTarget = (path: string) => {
    setSearchOpen(false);
    setSearchQuery('');
    navigate(path);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/', { replace: true });
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F8FAFC] text-slate-900">
      {/* Faixa fixa DADOS DEMONSTRATIVOS */}
      {hasDemoData && (
        <div
          role="status"
          data-testid="demo-data-banner"
          className="z-40 flex shrink-0 items-center justify-center gap-2 bg-amber-600 px-4 py-1.5 text-center text-xs font-semibold tracking-wide text-white"
        >
          <span>DADOS DEMONSTRATIVOS</span>
          <span aria-hidden="true">·</span>
          <span className="font-normal">
            Há registros de demonstração ativos no banco local
          </span>
        </div>
      )}

      {/* Aviso de nova versão do Service Worker sem perda de dados */}
      {swState.needRefresh && (
        <div
          role="status"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-sky-200 bg-sky-50 px-4 py-2 text-xs text-sky-950"
        >
          <span>
            Nova versão do IMS disponível. Seus dados locais no IndexedDB serão preservados.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void swState.applyUpdate()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[#0E5A6D] px-3 py-1.5 font-medium text-white hover:bg-[#0B4A5B]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Atualizar agora</span>
            </button>
            <button
              type="button"
              onClick={swState.dismiss}
              className="min-h-[36px] rounded-md px-2 text-slate-600 hover:bg-sky-100"
            >
              Depois
            </button>
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Sidebar Desktop recolhível */}
        <aside
          aria-label="Menu principal"
          className={`hidden md:flex md:shrink-0 md:flex-col md:border-r md:border-slate-200 md:bg-white transition-all duration-150 ${
            sidebarCollapsed ? 'md:w-[72px]' : 'md:w-[280px]'
          }`}
        >
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 px-4">
            <Link
              to="/"
              className="flex items-center gap-2.5 overflow-hidden text-slate-900"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0E5A6D] text-xs font-bold tracking-tight text-white">
                IMS
              </span>
              {!sidebarCollapsed && (
                <span className="truncate text-sm font-bold tracking-tight text-slate-900">
                  IMS Industrial
                </span>
              )}
            </Link>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              {sidebarCollapsed ? (
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
            <div>
              {!sidebarCollapsed && (
                <p className="mb-2 px-2.5 text-[11px] font-semibold text-slate-400">
                  Módulos ativos
                </p>
              )}
              <ul className="space-y-1">
                {visibleActiveModules.map((mod) => {
                  const Icon = MODULE_ICONS[mod.id] ?? FolderKanban;
                  return (
                    <li key={mod.id}>
                      <NavLink
                        to={mod.path!}
                        end={mod.path === '/'}
                        title={sidebarCollapsed ? mod.label : undefined}
                        className={({ isActive }) =>
                          `flex min-h-[44px] items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                            isActive
                              ? 'bg-[#E6F2F5] text-[#0E5A6D]'
                              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                          }`
                        }
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {!sidebarCollapsed && <span className="truncate">{mod.label}</span>}
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="border-t border-slate-200 pt-4">
              {!sidebarCollapsed && (
                <p className="mb-2 px-2.5 text-[11px] font-semibold text-slate-400">
                  Próximas etapas
                </p>
              )}
              <ul className="space-y-1">
                {FUTURE_MODULES.map((mod) => {
                  const Icon = MODULE_ICONS[mod.id] ?? Lock;
                  return (
                    <li key={mod.id}>
                      <div
                        aria-disabled="true"
                        title={`${mod.label} (${mod.stageLabel}) — disponível em etapa futura`}
                        className="flex min-h-[38px] cursor-not-allowed items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[13px] text-slate-400 select-none"
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon className="h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
                          {!sidebarCollapsed && (
                            <span className="truncate">{mod.label}</span>
                          )}
                        </span>
                        {!sidebarCollapsed && mod.stageLabel && (
                          <span className="shrink-0 text-[11px] font-medium text-slate-400">
                            {mod.stageLabel}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </nav>

          {/* Rodapé da Sidebar: Usuário logado e Sair */}
          <div className="shrink-0 border-t border-slate-200 p-3">
            {!sidebarCollapsed && (
              <div className="mb-2 px-2">
                <p className="truncate text-xs font-semibold text-slate-900">
                  {session.fullName}
                </p>
                <p className="truncate text-[11px] text-slate-500">
                  {session.role} · {session.employeeId}
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Sair da sessão local"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-red-700"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              {!sidebarCollapsed && <span>Sair</span>}
            </button>
          </div>
        </aside>

        {/* Área principal */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Cabeçalho */}
          <header className="z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 lg:px-6">
            {/* Marca compacta no celular + Busca global */}
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <Link
                to="/"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0E5A6D] text-xs font-bold text-white md:hidden"
                aria-label="Início IMS"
              >
                IMS
              </Link>

              <div ref={searchBoxRef} className="relative w-full max-w-md">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onFocus={() => {
                    if (searchResults) setSearchOpen(true);
                  }}
                  placeholder="Buscar equipamento, OT ou atividade..."
                  aria-label="Pesquisa global de equipamentos, OTs e atividades"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0E5A6D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E5A6D]/20"
                />

                {searchOpen && searchResults && (
                  <div className="absolute right-0 left-0 z-50 mt-1.5 max-h-96 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                    {totalSearchMatches === 0 ? (
                      <p className="px-3 py-4 text-center text-xs text-slate-500">
                        Nenhum resultado encontrado para &ldquo;{searchQuery}&rdquo;.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {searchResults.equipment.length > 0 && (
                          <div>
                            <p className="px-2.5 py-1 text-[11px] font-semibold text-slate-400">
                              Equipamentos
                            </p>
                            {searchResults.equipment.map((eq) => (
                              <button
                                key={eq.id}
                                type="button"
                                onClick={() =>
                                  handleSelectSearchTarget(`/equipment/${eq.id}`)
                                }
                                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-slate-100"
                              >
                                <span className="truncate font-medium text-slate-900">
                                  <span className="font-mono text-[#0E5A6D]">{eq.code}</span>{' '}
                                  — {eq.name}
                                </span>
                                <span className="shrink-0 text-slate-500">{eq.tag}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        {searchResults.workOrders.length > 0 && (
                          <div>
                            <p className="px-2.5 py-1 text-[11px] font-semibold text-slate-400">
                              Ordens de trabalho
                            </p>
                            {searchResults.workOrders.map((wo) => (
                              <button
                                key={wo.id}
                                type="button"
                                onClick={() =>
                                  handleSelectSearchTarget(`/work-orders/${wo.id}`)
                                }
                                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-slate-100"
                              >
                                <span className="truncate font-medium text-slate-900">
                                  <span className="font-mono text-[#0E5A6D]">
                                    {wo.provisionalNumber}
                                  </span>{' '}
                                  — {wo.title}
                                </span>
                                <span className="shrink-0 text-slate-500">{wo.status}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        {searchResults.activities.length > 0 && (
                          <div>
                            <p className="px-2.5 py-1 text-[11px] font-semibold text-slate-400">
                              Atividades
                            </p>
                            {searchResults.activities.map((act) => (
                              <button
                                key={act.id}
                                type="button"
                                onClick={() =>
                                  handleSelectSearchTarget(`/activities/${act.id}`)
                                }
                                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-slate-100"
                              >
                                <span className="truncate font-medium text-slate-900">
                                  {act.title}
                                </span>
                                <span className="shrink-0 font-mono text-slate-500 tabular-nums">
                                  {act.progress}%
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Indicadores do cabeçalho: conectividade, fila pendente tocável e PWA install */}
            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              <div
                data-testid="connectivity-indicator"
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  isOnline
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}
              >
                {isOnline ? (
                  <Wifi className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{isOnline ? 'Online' : 'Offline'}</span>
              </div>

              <button
                type="button"
                onClick={() => setQueueModalOpen(true)}
                data-testid="pending-queue-button"
                aria-label={
                  syncing
                    ? 'Sincronizando dados com a nuvem'
                    : `Fila de sincronização com ${pendingCount} operações pendentes`
                }
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                {syncing ? (
                  <RefreshCw
                    className="h-3.5 w-3.5 shrink-0 animate-spin text-[#0E5A6D]"
                    aria-hidden="true"
                  />
                ) : cloudUser ? (
                  <Cloud className="h-3.5 w-3.5 shrink-0 text-[#0E5A6D]" aria-hidden="true" />
                ) : (
                  <Database className="h-3.5 w-3.5 shrink-0 text-[#0E5A6D]" aria-hidden="true" />
                )}
                <span className="tabular-nums">{pendingCount}</span>
                <span className="hidden sm:inline font-normal text-slate-600">
                  {syncing ? 'sincronizando...' : 'pendente(s)'}
                </span>
              </button>

              {/* Notificações */}
              <div ref={notifBoxRef} className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((prev) => !prev)}
                  aria-label={`Notificações (${unreadNotifCount} não lidas)`}
                  aria-expanded={notifOpen}
                  data-testid="notifications-bell-button"
                  className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <Bell className="h-4 w-4" aria-hidden="true" />
                  {unreadNotifCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#0E5A6D] px-1 text-[10px] font-bold text-white tabular-nums">
                      {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 z-50 mt-2 w-96 max-w-[92vw] rounded-xl border border-slate-200 bg-white shadow-lg">
                    <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
                      <span className="text-xs font-bold text-slate-900">
                        Notificações ({unreadNotifCount} não lidas)
                      </span>
                      {unreadNotifCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void notificationService.markAllAsRead(session.userId)}
                          className="shrink-0 text-xs font-semibold text-[#0E5A6D] hover:underline"
                        >
                          Marcar todas como lidas
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {notifications.length === 0 ? (
                        <p className="px-4 py-6 text-center text-xs text-slate-500">
                          Nenhuma notificação registrada.
                        </p>
                      ) : (
                        notifications.slice(0, 15).map((notif) => (
                          <button
                            key={notif.id}
                            type="button"
                            onClick={() => {
                              void notificationService.markAsRead(notif.id);
                              setNotifOpen(false);
                              if (notif.actionPath) navigate(notif.actionPath);
                            }}
                            className={`block w-full px-4 py-3 text-left transition-colors hover:bg-slate-50 ${
                              notif.readAt ? 'bg-white' : 'bg-[#F0F7F9]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-semibold text-slate-900">
                                {notif.title}
                              </p>
                              {!notif.readAt && (
                                <span
                                  className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#0E5A6D]"
                                  aria-label="Não lida"
                                />
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-slate-600">{notif.message}</p>
                            <p className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
                              {formatDateTimeBR(notif.createdAt)}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="hidden lg:block">
                <PWAInstallButton compact />
              </div>
            </div>
          </header>

          {/* Conteúdo */}
          <div ref={mainScrollRef} className="min-h-0 flex-1 overflow-y-auto">
            <main className="mx-auto w-full max-w-7xl px-4 pt-5 pb-24 md:px-6 md:pb-8">
              <Outlet />
            </main>
          </div>
        </div>
      </div>

      {/* Barra inferior no celular (5 destinos: Dashboard, Equipamentos, OTs, Atividades, Mais) */}
      <nav
        aria-label="Navegação inferior"
        className="fixed right-0 bottom-0 left-0 z-40 grid h-16 grid-cols-5 border-t border-slate-200 bg-white pb-safe md:hidden"
      >
        <NavLink
          to="/"
          end
          className={({ isActive }) =>
            `flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
              isActive ? 'text-[#0E5A6D]' : 'text-slate-600'
            }`
          }
        >
          <LayoutDashboard className="h-5 w-5" aria-hidden="true" />
          <span>Dashboard</span>
        </NavLink>
        <NavLink
          to="/equipment"
          className={({ isActive }) =>
            `flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
              isActive ? 'text-[#0E5A6D]' : 'text-slate-600'
            }`
          }
        >
          <Cpu className="h-5 w-5" aria-hidden="true" />
          <span>Equip.</span>
        </NavLink>
        <NavLink
          to="/work-orders"
          className={({ isActive }) =>
            `flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
              isActive ? 'text-[#0E5A6D]' : 'text-slate-600'
            }`
          }
        >
          <Wrench className="h-5 w-5" aria-hidden="true" />
          <span>OTs</span>
        </NavLink>
        <NavLink
          to="/activities"
          className={({ isActive }) =>
            `flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
              isActive ? 'text-[#0E5A6D]' : 'text-slate-600'
            }`
          }
        >
          <CheckSquare className="h-5 w-5" aria-hidden="true" />
          <span>Atividades</span>
        </NavLink>
        <button
          type="button"
          onClick={() => setMobileMoreOpen(true)}
          className="flex flex-col items-center justify-center gap-1 text-[11px] font-medium text-slate-600"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
          <span>Mais</span>
        </button>
      </nav>

      {/* Drawer "Mais" para celular */}
      {mobileMoreOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Menu completo"
          className="fixed inset-0 z-50 flex flex-col justify-end bg-slate-900/50 md:hidden"
        >
          <div className="max-h-[85vh] overflow-y-auto rounded-t-2xl bg-white p-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">{session.fullName}</p>
                <p className="text-xs text-slate-500">
                  {session.role} · {session.employeeId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                aria-label="Fechar menu"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-1">
              {visibleActiveModules
                .filter((m) =>
                  [
                    'workflow',
                    'approvals',
                    'teams',
                    'sync',
                    'history',
                    'users',
                    'settings',
                  ].includes(m.id)
                )
                .map((mod) => {
                  const Icon = MODULE_ICONS[mod.id] ?? Clock;
                  return (
                    <Link
                      key={mod.id}
                      to={mod.path!}
                      onClick={() => setMobileMoreOpen(false)}
                      className="flex min-h-[48px] items-center gap-3 rounded-lg px-3 text-sm font-medium text-slate-800 hover:bg-slate-100"
                    >
                      <Icon className="h-5 w-5 text-[#0E5A6D]" aria-hidden="true" />
                      <span>{mod.label}</span>
                    </Link>
                  );
                })}
            </div>

            <div className="mt-4 border-t border-slate-200 pt-4">
              <p className="mb-2 px-3 text-xs font-semibold text-slate-400">
                Próximas etapas
              </p>
              <div className="space-y-1">
                {FUTURE_MODULES.map((mod) => (
                  <div
                    key={mod.id}
                    aria-disabled="true"
                    className="flex min-h-[40px] items-center justify-between px-3 text-sm text-slate-400"
                  >
                    <span>{mod.label}</span>
                    <span className="text-xs">{mod.stageLabel}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2 border-t border-slate-200 pt-4">
              <PWAInstallButton />
              <button
                type="button"
                onClick={() => {
                  setMobileMoreOpen(false);
                  void handleLogout();
                }}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-800"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sair da sessão local</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal da fila local */}
      <PendingQueueModal
        open={queueModalOpen}
        onClose={() => setQueueModalOpen(false)}
      />
    </div>
  );
};
