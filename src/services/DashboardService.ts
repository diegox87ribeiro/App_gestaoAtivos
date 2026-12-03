import { db, getOrCreateSettings, type IMSDatabase } from '../data/db';
import { repositories } from '../data/repositories';
import { loadDemoData, removeDemoData, type SeedDemoResult } from '../data/seed';
import { assertPermission } from '../domain/permissions';
import {
  isActivityDueSoon,
  isActivityOverdue,
  toDateOnlyString,
} from '../domain/rules';
import { sessionExpirationSchema } from '../domain/schemas';
import type {
  AppSettings,
  DashboardMetrics,
  GlobalSearchResult,
  LocalSession,
} from '../domain/types';

export interface DashboardFilter {
  dateFrom?: string;
  dateTo?: string;
  responsibleId?: string;
}

export class DashboardService {
  private readonly database: IMSDatabase;

  constructor(database: IMSDatabase = db) {
    this.database = database;
  }

  async getMetrics(
    session: LocalSession,
    filter: DashboardFilter = {}
  ): Promise<DashboardMetrics> {
    assertPermission(session.role, 'dashboard', 'view');

    const [equipment, workOrders, activities, links, users, pendingSyncCount] =
      await Promise.all([
        repositories.equipment.listActive(this.database),
        repositories.workOrders.listActive(this.database),
        repositories.activities.listActive(this.database),
        repositories.activityEquipment.listActive(this.database),
        repositories.users.listAll(this.database),
        repositories.syncQueue.countPending(this.database),
      ]);

    const hasAnyBusinessData =
      equipment.length > 0 || workOrders.length > 0 || activities.length > 0;

    const inPeriod = (startIso: string | null, endIso: string | null): boolean => {
      if (!filter.dateFrom && !filter.dateTo) return true;
      const targetDay = toDateOnlyString(endIso) || toDateOnlyString(startIso);
      if (!targetDay) return false;
      if (filter.dateFrom && targetDay < filter.dateFrom) return false;
      if (filter.dateTo && targetDay > filter.dateTo) return false;
      return true;
    };

    const filteredWOs = workOrders.filter((wo) => {
      if (filter.responsibleId && wo.responsibleId !== filter.responsibleId) return false;
      return inPeriod(wo.plannedStart, wo.plannedEnd);
    });

    const filteredActivities = activities.filter((act) => {
      if (filter.responsibleId && act.responsibleId !== filter.responsibleId) return false;
      return inPeriod(act.plannedStart, act.plannedDeadline);
    });

    const now = new Date();
    const totalActiveEquipment = equipment.filter((e) => e.status === 'Ativo').length;
    const openWorkOrders = filteredWOs.filter((w) => w.status === 'Aberta').length;
    const inProgressWorkOrders = filteredWOs.filter(
      (w) => w.status === 'Em andamento'
    ).length;
    const completedWorkOrders = filteredWOs.filter(
      (w) => w.status === 'Concluída'
    ).length;

    const overdueActivities = filteredActivities.filter((a) =>
      isActivityOverdue(a, now)
    ).length;
    const dueSoonActivities = filteredActivities.filter((a) =>
      isActivityDueSoon(a, now)
    ).length;

    // Atividades por responsável
    const userMap = new Map(users.map((u) => [u.id, u.fullName]));
    const respMap = new Map<
      string,
      {
        userId: string;
        userName: string;
        total: number;
        pending: number;
        inProgress: number;
        completed: number;
        overdue: number;
      }
    >();

    for (const act of filteredActivities) {
      const uid = act.responsibleId;
      const existing = respMap.get(uid) ?? {
        userId: uid,
        userName: userMap.get(uid) ?? 'Usuário não identificado',
        total: 0,
        pending: 0,
        inProgress: 0,
        completed: 0,
        overdue: 0,
      };
      existing.total += 1;
      if (act.status === 'Pendente') existing.pending += 1;
      if (act.status === 'Em andamento') existing.inProgress += 1;
      if (act.status === 'Concluída') existing.completed += 1;
      if (isActivityOverdue(act, now)) existing.overdue += 1;
      respMap.set(uid, existing);
    }

    const activitiesByResponsible = Array.from(respMap.values()).sort(
      (a, b) => b.total - a.total
    );

    // Top 5 equipamentos com mais atividades vinculadas
    const filteredActIds = new Set(filteredActivities.map((a) => a.id));
    const eqCountMap = new Map<string, number>();
    for (const link of links) {
      if (!filteredActIds.has(link.activityId)) continue;
      eqCountMap.set(link.equipmentId, (eqCountMap.get(link.equipmentId) ?? 0) + 1);
    }

    const eqMap = new Map(equipment.map((e) => [e.id, e]));
    const topEquipmentByActivities = Array.from(eqCountMap.entries())
      .map(([equipmentId, activityCount]) => {
        const eq = eqMap.get(equipmentId);
        if (!eq) return null;
        return {
          equipmentId,
          code: eq.code,
          name: eq.name,
          tag: eq.tag,
          activityCount,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => b.activityCount - a.activityCount)
      .slice(0, 5);

    return {
      totalActiveEquipment,
      openWorkOrders,
      inProgressWorkOrders,
      completedWorkOrders,
      overdueActivities,
      dueSoonActivities,
      totalActivities: filteredActivities.length,
      activitiesByResponsible,
      topEquipmentByActivities,
      pendingSyncCount,
      hasAnyBusinessData,
    };
  }

  async globalSearch(session: LocalSession, rawQuery: string): Promise<GlobalSearchResult> {
    assertPermission(session.role, 'dashboard', 'view');
    const q = rawQuery.trim().toLowerCase();
    if (!q) {
      return { equipment: [], workOrders: [], activities: [] };
    }

    const [equipment, workOrders, activities] = await Promise.all([
      repositories.equipment.listActive(this.database),
      repositories.workOrders.listActive(this.database),
      repositories.activities.listActive(this.database),
    ]);

    return {
      equipment: equipment
        .filter(
          (e) =>
            e.code.toLowerCase().includes(q) ||
            e.tag.toLowerCase().includes(q) ||
            e.name.toLowerCase().includes(q)
        )
        .slice(0, 6),
      workOrders: workOrders
        .filter(
          (w) =>
            w.provisionalNumber.toLowerCase().includes(q) ||
            w.title.toLowerCase().includes(q)
        )
        .slice(0, 6),
      activities: activities
        .filter((a) => a.title.toLowerCase().includes(q))
        .slice(0, 6),
    };
  }
}

export class SettingsService {
  private readonly database: IMSDatabase;

  constructor(database: IMSDatabase = db) {
    this.database = database;
  }

  async getSettings(session: LocalSession): Promise<AppSettings> {
    assertPermission(session.role, 'settings', 'viewDevice');
    return getOrCreateSettings(this.database);
  }

  async updateSessionExpirationHours(
    session: LocalSession,
    hours: number
  ): Promise<AppSettings> {
    assertPermission(session.role, 'settings', 'manageAll');
    const parsed = sessionExpirationSchema.parse({ sessionExpirationHours: hours });
    const current = await getOrCreateSettings(this.database);
    const updated: AppSettings = {
      ...current,
      sessionExpirationHours: parsed.sessionExpirationHours,
    };
    await this.database.settings.put(updated);
    return updated;
  }

  async loadDemo(session: LocalSession): Promise<SeedDemoResult> {
    return loadDemoData(session, this.database);
  }

  async removeDemo(session: LocalSession): Promise<number> {
    return removeDemoData(session, this.database);
  }

  async hasActiveDemo(): Promise<boolean> {
    return repositories.demo.hasActiveDemoData(this.database);
  }
}

export const dashboardService = new DashboardService();
export const settingsService = new SettingsService();
