import { useLiveQuery } from 'dexie-react-hooks';
import { repositories } from '../data/repositories';
import { syncProvider } from '../sync/LocalOnlySyncProvider';
import type { AttachmentEntityType, LocalSession } from '../domain/types';
import { activityService } from './ActivityService';
import { approvalService } from './ApprovalService';
import { attachmentService } from './AttachmentService';
import { auditService, type AuditFilter } from './AuditService';
import {
  dashboardService,
  settingsService,
  type DashboardFilter,
} from './DashboardService';
import { equipmentService } from './EquipmentService';
import { notificationService } from './NotificationService';
import { teamService } from './TeamService';
import { userService } from './UserService';
import { workOrderService } from './WorkOrderService';

/**
 * Hooks reativos encapsulados na camada de serviços.
 * Nenhum componente React importa Dexie ou `src/data/db` diretamente (Seção 4.2).
 */

export function useHasActiveDemoData(): boolean {
  const result = useLiveQuery(() => settingsService.hasActiveDemo(), [], false);
  return Boolean(result);
}

export function usePendingSyncCount(): number {
  const count = useLiveQuery(() => syncProvider.getPendingCount(), [], 0);
  return count ?? 0;
}

export function usePendingSyncOperations() {
  return useLiveQuery(() => syncProvider.getPendingOperations(), [], []);
}

export function useAllSyncQueueItems() {
  return useLiveQuery(() => repositories.syncQueue.listAll(), [], []);
}

export function useSyncConflicts() {
  return useLiveQuery(() => repositories.syncConflicts.listAll(), [], []);
}

export function useOpenSyncConflictsCount(): number {
  const open = useLiveQuery(() => repositories.syncConflicts.listOpen(), [], []);
  return open?.length ?? 0;
}

export function useDashboardMetrics(
  session: LocalSession | null,
  filter: DashboardFilter
) {
  return useLiveQuery(
    () => (session ? dashboardService.getMetrics(session, filter) : null),
    [session?.userId, session?.role, filter.dateFrom, filter.dateTo, filter.responsibleId]
  );
}

export function useEquipmentList(session: LocalSession | null) {
  return useLiveQuery(
    () => (session ? equipmentService.listActive(session) : []),
    [session?.userId, session?.role]
  );
}

export function useEquipmentDetail(session: LocalSession | null, id: string | undefined) {
  return useLiveQuery(
    () => (session && id ? equipmentService.getDetail(session, id) : null),
    [session?.userId, session?.role, id]
  );
}

export function useWorkOrderList(session: LocalSession | null) {
  return useLiveQuery(
    () => (session ? workOrderService.listActive(session) : []),
    [session?.userId, session?.role]
  );
}

export function useWorkOrderDetail(session: LocalSession | null, id: string | undefined) {
  return useLiveQuery(
    () => (session && id ? workOrderService.getDetail(session, id) : null),
    [session?.userId, session?.role, id]
  );
}

export function useActivitiesList(session: LocalSession | null) {
  return useLiveQuery(
    () => (session ? activityService.listActive(session) : []),
    [session?.userId, session?.role]
  );
}

export function useActivityLinksList(session: LocalSession | null) {
  return useLiveQuery(
    () => (session ? activityService.listActiveLinks(session) : []),
    [session?.userId, session?.role]
  );
}

export function useActivityDetail(session: LocalSession | null, id: string | undefined) {
  return useLiveQuery(
    () => (session && id ? activityService.getDetail(session, id) : null),
    [session?.userId, session?.role, id]
  );
}

export function useAttachmentsByRecord(
  session: LocalSession | null,
  entityType: AttachmentEntityType,
  recordId: string | undefined
) {
  return useLiveQuery(
    () =>
      session && recordId
        ? attachmentService.listByRecord(session, entityType, recordId)
        : [],
    [session?.userId, session?.role, entityType, recordId],
    []
  );
}

const EMPTY_COUNTS: Record<string, number> = {};

export function useAttachmentCounts(
  session: LocalSession | null,
  entityType: AttachmentEntityType
): Record<string, number> {
  return useLiveQuery<Record<string, number>, Record<string, number>>(
    async () =>
      session
        ? attachmentService.getCountsByEntityType(session, entityType)
        : EMPTY_COUNTS,
    [session?.userId, session?.role, entityType],
    EMPTY_COUNTS
  );
}

export function useAuditLogs(session: LocalSession | null, filter: AuditFilter) {
  return useLiveQuery(
    () => (session ? auditService.list(session, filter) : []),
    [
      session?.userId,
      session?.role,
      filter.entity,
      filter.userId,
      filter.operation,
      filter.dateFrom,
      filter.dateTo,
    ]
  );
}

export function useUsersList(session: LocalSession | null) {
  return useLiveQuery(
    () => (session ? userService.listUsers(session) : []),
    [session?.userId, session?.role]
  );
}

export function useUserDirectory() {
  return useLiveQuery(() => userService.listDirectory(), [], []);
}

export function useAppSettings(session: LocalSession | null) {
  return useLiveQuery(
    () => (session ? settingsService.getSettings(session) : null),
    [session?.userId, session?.role]
  );
}

export function useSubactivitiesByActivity(activityId: string | undefined) {
  return useLiveQuery(
    () => (activityId ? repositories.subactivities.listByActivity(activityId) : []),
    [activityId],
    []
  );
}

export function useTeamsList(session: LocalSession | null) {
  return useLiveQuery(
    () => (session ? teamService.listTeams(session) : []),
    [session?.userId, session?.role],
    []
  );
}

export function useTeamMembersList(session: LocalSession | null) {
  return useLiveQuery(
    () => (session ? teamService.listMembers(session) : []),
    [session?.userId, session?.role],
    []
  );
}

export function useCustomRolesList(session: LocalSession | null) {
  return useLiveQuery(
    () => (session ? teamService.listCustomRoles(session) : []),
    [session?.userId, session?.role],
    []
  );
}

export function useApprovalWorkflows(session: LocalSession | null) {
  return useLiveQuery(
    () => (session ? approvalService.listWorkflows(session) : []),
    [session?.userId, session?.role],
    []
  );
}

export function useApprovalInstances(session: LocalSession | null) {
  return useLiveQuery(
    () => (session ? approvalService.listInstances(session) : []),
    [session?.userId, session?.role],
    []
  );
}

export function useApprovalDecisions(session: LocalSession | null) {
  return useLiveQuery(
    () => (session ? approvalService.listDecisions(session) : []),
    [session?.userId, session?.role],
    []
  );
}

export function useNotifications(userId: string | undefined) {
  return useLiveQuery(
    () => (userId ? notificationService.listForUser(userId) : []),
    [userId],
    []
  );
}

export function useUnreadNotificationCount(userId: string | undefined): number {
  const count = useLiveQuery(
    () => (userId ? notificationService.countUnread(userId) : 0),
    [userId],
    0
  );
  return count ?? 0;
}
