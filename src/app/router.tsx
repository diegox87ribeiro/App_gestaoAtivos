import React from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { EmptyState } from '../components/ui/EmptyState';
import type { PermissionModule } from '../domain/enums';
import { hasPermission, type PermissionAction } from '../domain/permissions';
import { ActivityDetailPage } from '../features/activities/ActivityDetailPage';
import { ActivityFormPage } from '../features/activities/ActivityFormPage';
import { ActivityListPage } from '../features/activities/ActivityListPage';
import { ApprovalsPage } from '../features/approvals/ApprovalsPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { EquipmentDetailPage } from '../features/equipment/EquipmentDetailPage';
import { EquipmentFormPage } from '../features/equipment/EquipmentFormPage';
import { EquipmentListPage } from '../features/equipment/EquipmentListPage';
import { HistoryPage } from '../features/history/HistoryPage';
import { ReportsPage } from '../features/reports/ReportsPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { SyncCenterPage } from '../features/sync/SyncCenterPage';
import { TeamsAndRolesPage } from '../features/teams/TeamsAndRolesPage';
import { UsersPage } from '../features/users/UsersPage';
import { WorkOrderDetailPage } from '../features/work-orders/WorkOrderDetailPage';
import { WorkOrderFormPage } from '../features/work-orders/WorkOrderFormPage';
import { WorkOrderListPage } from '../features/work-orders/WorkOrderListPage';
import { WorkflowPage } from '../features/workflow/WorkflowPage';
import { useAuth } from './AuthContext';

const RequirePermission: React.FC<{
  module: PermissionModule;
  action: PermissionAction;
  children: React.ReactNode;
}> = ({ module, action, children }) => {
  const { session } = useAuth();
  if (!session || !hasPermission(session.role, module, action)) {
    return (
      <EmptyState
        title="Acesso restrito"
        description={`Seu perfil (${session?.role ?? '—'}) não possui permissão para acessar esta tela ou operação.`}
        action={
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center rounded-lg bg-[#0E5A6D] px-4 py-2 text-sm font-semibold text-white"
          >
            Voltar ao Dashboard
          </Link>
        }
      />
    );
  }
  return <>{children}</>;
};

export const AppRoutes: React.FC = () => {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<DashboardPage />} />

        {/* Equipamentos */}
        <Route path="/equipment" element={<EquipmentListPage />} />
        <Route
          path="/equipment/new"
          element={
            <RequirePermission module="equipment" action="create">
              <EquipmentFormPage />
            </RequirePermission>
          }
        />
        <Route path="/equipment/:id" element={<EquipmentDetailPage />} />
        <Route
          path="/equipment/:id/edit"
          element={
            <RequirePermission module="equipment" action="edit">
              <EquipmentFormPage />
            </RequirePermission>
          }
        />

        {/* Ordens de Trabalho */}
        <Route path="/work-orders" element={<WorkOrderListPage />} />
        <Route
          path="/work-orders/new"
          element={
            <RequirePermission module="workOrders" action="create">
              <WorkOrderFormPage />
            </RequirePermission>
          }
        />
        <Route path="/work-orders/:id" element={<WorkOrderDetailPage />} />
        <Route
          path="/work-orders/:id/edit"
          element={
            <RequirePermission module="workOrders" action="edit">
              <WorkOrderFormPage />
            </RequirePermission>
          }
        />

        {/* Atividades */}
        <Route path="/activities" element={<ActivityListPage />} />
        <Route
          path="/activities/new"
          element={
            <RequirePermission module="activities" action="create">
              <ActivityFormPage />
            </RequirePermission>
          }
        />
        <Route path="/activities/:id" element={<ActivityDetailPage />} />
        <Route
          path="/activities/:id/edit"
          element={
            <RequirePermission module="activities" action="edit">
              <ActivityFormPage />
            </RequirePermission>
          }
        />

        {/* Workflow Operacional */}
        <Route path="/workflow" element={<WorkflowPage />} />

        {/* Aprovações */}
        <Route
          path="/approvals"
          element={
            <RequirePermission module="approvals" action="view">
              <ApprovalsPage />
            </RequirePermission>
          }
        />

        {/* Relatórios PDF / CSV */}
        <Route path="/reports" element={<ReportsPage />} />

        {/* Equipes e Perfis */}
        <Route
          path="/teams"
          element={
            <RequirePermission module="teams" action="view">
              <TeamsAndRolesPage />
            </RequirePermission>
          }
        />

        {/* Sincronização e Conflitos */}
        <Route
          path="/sync"
          element={
            <RequirePermission module="sync" action="view">
              <SyncCenterPage />
            </RequirePermission>
          }
        />

        {/* Histórico */}
        <Route
          path="/history"
          element={
            <RequirePermission module="history" action="view">
              <HistoryPage />
            </RequirePermission>
          }
        />

        {/* Usuários */}
        <Route
          path="/users"
          element={
            <RequirePermission module="users" action="view">
              <UsersPage />
            </RequirePermission>
          }
        />

        {/* Configurações */}
        <Route path="/settings" element={<SettingsPage />} />

        {/* Fallback */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
};
