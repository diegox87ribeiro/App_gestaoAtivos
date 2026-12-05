import { z } from 'zod';
import { db, getOrCreateSettings, type IMSDatabase } from '../data/db';
import { APP_VERSION, LOCAL_SCHEMA_VERSION } from '../domain/enums';
import { formatExportTimestampSlug } from '../domain/reportFormatters';
import type {
  Activity,
  ActivityEquipment,
  ApprovalDecision,
  ApprovalInstance,
  ApprovalWorkflow,
  AuditLog,
  CustomRole,
  Equipment,
  LocalSession,
  MediaAttachment,
  NotificationItem,
  Subactivity,
  Team,
  TeamMember,
  User,
  WorkOrder,
  WorkOrderEquipment,
} from '../domain/types';
import { saveFileToDownloads } from './fileDownloadService';

export const BACKUP_FORMAT_ID = 'ims-full-backup' as const;
export const BACKUP_VERSION = 1;

const recordWithIdSchema = z.object({ id: z.string().min(1) }).passthrough();

const backupDataSchema = z.object({
  users: z.array(recordWithIdSchema).default([]),
  teams: z.array(recordWithIdSchema).default([]),
  teamMembers: z.array(recordWithIdSchema).default([]),
  customRoles: z.array(recordWithIdSchema).default([]),
  equipment: z.array(recordWithIdSchema).default([]),
  workOrders: z.array(recordWithIdSchema).default([]),
  workOrderEquipment: z.array(recordWithIdSchema).default([]),
  activities: z.array(recordWithIdSchema).default([]),
  subactivities: z.array(recordWithIdSchema).default([]),
  activityEquipment: z.array(recordWithIdSchema).default([]),
  attachments: z.array(recordWithIdSchema).default([]),
  approvalWorkflows: z.array(recordWithIdSchema).default([]),
  approvalInstances: z.array(recordWithIdSchema).default([]),
  approvalDecisions: z.array(recordWithIdSchema).default([]),
  notifications: z.array(recordWithIdSchema).default([]),
  auditLogs: z.array(recordWithIdSchema).default([]),
});

const fullBackupSchema = z.object({
  format: z.literal(BACKUP_FORMAT_ID),
  backupVersion: z.number().int().min(1),
  schemaVersion: z.number().int().min(1).default(LOCAL_SCHEMA_VERSION),
  appVersion: z.string().optional(),
  exportedAt: z.string().min(1),
  exportedBy: z
    .object({
      userId: z.string(),
      fullName: z.string(),
      employeeId: z.string().optional(),
      role: z.string(),
    })
    .optional(),
  deviceId: z.string().optional(),
  workOrderCounter: z.number().int().min(0).default(0),
  sessionExpirationHours: z.number().int().min(1).max(168).optional(),
  data: backupDataSchema,
});

export interface IMSFullBackupData {
  users: User[];
  teams: Team[];
  teamMembers: TeamMember[];
  customRoles: CustomRole[];
  equipment: Equipment[];
  workOrders: WorkOrder[];
  workOrderEquipment: WorkOrderEquipment[];
  activities: Activity[];
  subactivities: Subactivity[];
  activityEquipment: ActivityEquipment[];
  attachments: MediaAttachment[];
  approvalWorkflows: ApprovalWorkflow[];
  approvalInstances: ApprovalInstance[];
  approvalDecisions: ApprovalDecision[];
  notifications: NotificationItem[];
  auditLogs: AuditLog[];
}

export interface IMSFullBackupPayload {
  format: typeof BACKUP_FORMAT_ID;
  backupVersion: number;
  schemaVersion: number;
  appVersion: string;
  exportedAt: string;
  exportedBy?: {
    userId: string;
    fullName: string;
    employeeId?: string;
    role: string;
  };
  deviceId?: string;
  workOrderCounter: number;
  sessionExpirationHours?: number;
  data: IMSFullBackupData;
}

export interface BackupSummaryCounts {
  users: number;
  activeUsers: number;
  equipment: number;
  rootEquipment: number;
  subAssets: number;
  workOrders: number;
  activities: number;
  subactivities: number;
  attachments: number;
  teams: number;
  auditLogs: number;
  totalRecords: number;
}

export interface ParsedBackupBundle {
  payload: IMSFullBackupPayload;
  summary: BackupSummaryCounts;
}

export interface BackupExportResult {
  fileName: string;
  savedLocation: string;
  sizeBytes: number;
  summary: BackupSummaryCounts;
}

export interface BackupImportResult {
  mode: 'replace' | 'merge';
  importedRecords: number;
  summary: BackupSummaryCounts;
  sessionCleared: boolean;
}

function isNotDeleted(row: { deletedAt?: string | null }): boolean {
  return !row.deletedAt;
}

export function computeBackupSummary(data: IMSFullBackupData): BackupSummaryCounts {
  const activeUsers = data.users.filter((u) => isNotDeleted(u) && u.status !== 'Inativo').length;
  const activeEquipment = data.equipment.filter(isNotDeleted);
  const subAssets = activeEquipment.filter((e) => Boolean(e.parentEquipmentId)).length;
  const rootEquipment = activeEquipment.length - subAssets;
  const workOrders = data.workOrders.filter(isNotDeleted).length;
  const activities = data.activities.filter(isNotDeleted).length;
  const subactivities = data.subactivities.filter(isNotDeleted).length;
  const attachments = data.attachments.filter(isNotDeleted).length;
  const teams = data.teams.filter(isNotDeleted).length;
  const auditLogs = data.auditLogs.length;

  const totalRecords =
    data.users.length +
    data.teams.length +
    data.teamMembers.length +
    data.customRoles.length +
    data.equipment.length +
    data.workOrders.length +
    data.workOrderEquipment.length +
    data.activities.length +
    data.subactivities.length +
    data.activityEquipment.length +
    data.attachments.length +
    data.approvalWorkflows.length +
    data.approvalInstances.length +
    data.approvalDecisions.length +
    data.notifications.length +
    data.auditLogs.length;

  return {
    users: data.users.length,
    activeUsers,
    equipment: activeEquipment.length,
    rootEquipment,
    subAssets,
    workOrders,
    activities,
    subactivities,
    attachments,
    teams,
    auditLogs,
    totalRecords,
  };
}

/**
 * Pure parser & validator for an IMS backup JSON string.
 * Rejects malformed JSON or incompatible files with clear Brazilian Portuguese messages.
 */
export function parseAndValidateBackupJson(rawText: string): ParsedBackupBundle {
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(rawText);
  } catch {
    throw new Error(
      'Arquivo inválido: o conteúdo não é um JSON válido. Selecione um arquivo de backup gerado pelo IMS (.json).',
    );
  }

  const parsed = fullBackupSchema.safeParse(rawJson);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    if (firstIssue?.path[0] === 'format') {
      throw new Error(
        'Este arquivo JSON não é um backup oficial do IMS. Exporte o backup pelo menu Configurações do aplicativo.',
      );
    }
    throw new Error(
      `Estrutura de backup incompatível (${firstIssue?.path.join('.') || 'raiz'}: ${firstIssue?.message ?? 'formato inválido'}).`,
    );
  }

  const v = parsed.data;
  const normalizedEquipment = (v.data.equipment as unknown as Equipment[]).map((eq) => ({
    ...eq,
    parentEquipmentId: eq.parentEquipmentId ?? null,
  }));

  const data: IMSFullBackupData = {
    users: v.data.users as unknown as User[],
    teams: v.data.teams as unknown as Team[],
    teamMembers: v.data.teamMembers as unknown as TeamMember[],
    customRoles: v.data.customRoles as unknown as CustomRole[],
    equipment: normalizedEquipment,
    workOrders: v.data.workOrders as unknown as WorkOrder[],
    workOrderEquipment: v.data.workOrderEquipment as unknown as WorkOrderEquipment[],
    activities: v.data.activities as unknown as Activity[],
    subactivities: v.data.subactivities as unknown as Subactivity[],
    activityEquipment: v.data.activityEquipment as unknown as ActivityEquipment[],
    attachments: v.data.attachments as unknown as MediaAttachment[],
    approvalWorkflows: v.data.approvalWorkflows as unknown as ApprovalWorkflow[],
    approvalInstances: v.data.approvalInstances as unknown as ApprovalInstance[],
    approvalDecisions: v.data.approvalDecisions as unknown as ApprovalDecision[],
    notifications: v.data.notifications as unknown as NotificationItem[],
    auditLogs: v.data.auditLogs as unknown as AuditLog[],
  };

  const payload: IMSFullBackupPayload = {
    format: BACKUP_FORMAT_ID,
    backupVersion: v.backupVersion,
    schemaVersion: v.schemaVersion,
    appVersion: v.appVersion ?? APP_VERSION,
    exportedAt: v.exportedAt,
    exportedBy: v.exportedBy,
    deviceId: v.deviceId,
    workOrderCounter: v.workOrderCounter,
    sessionExpirationHours: v.sessionExpirationHours,
    data,
  };

  return {
    payload,
    summary: computeBackupSummary(data),
  };
}

/**
 * Reads all local Dexie tables and builds a complete versioned backup snapshot.
 */
export async function buildFullBackupPayload(
  session: LocalSession | null,
  database: IMSDatabase = db,
): Promise<IMSFullBackupPayload> {
  const settings = await getOrCreateSettings(database);
  const [
    users,
    teams,
    teamMembers,
    customRoles,
    equipment,
    workOrders,
    workOrderEquipment,
    activities,
    subactivities,
    activityEquipment,
    attachments,
    approvalWorkflows,
    approvalInstances,
    approvalDecisions,
    notifications,
    auditLogs,
  ] = await Promise.all([
    database.users.toArray(),
    database.teams.toArray(),
    database.teamMembers.toArray(),
    database.customRoles.toArray(),
    database.equipment.toArray(),
    database.workOrders.toArray(),
    database.workOrderEquipment.toArray(),
    database.activities.toArray(),
    database.subactivities.toArray(),
    database.activityEquipment.toArray(),
    database.attachments.toArray(),
    database.approvalWorkflows.toArray(),
    database.approvalInstances.toArray(),
    database.approvalDecisions.toArray(),
    database.notifications.toArray(),
    database.auditLogs.toArray(),
  ]);

  return {
    format: BACKUP_FORMAT_ID,
    backupVersion: BACKUP_VERSION,
    schemaVersion: LOCAL_SCHEMA_VERSION,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    exportedBy: session
      ? {
          userId: session.userId,
          fullName: session.fullName,
          employeeId: session.employeeId,
          role: session.role,
        }
      : undefined,
    deviceId: settings.deviceId,
    workOrderCounter: settings.workOrderCounter,
    sessionExpirationHours: settings.sessionExpirationHours,
    data: {
      users,
      teams,
      teamMembers,
      customRoles,
      equipment: equipment.map((eq) => ({
        ...eq,
        parentEquipmentId: eq.parentEquipmentId ?? null,
      })),
      workOrders,
      workOrderEquipment,
      activities,
      subactivities,
      activityEquipment,
      attachments,
      approvalWorkflows,
      approvalInstances,
      approvalDecisions,
      notifications,
      auditLogs,
    },
  };
}

/**
 * Exports all local IMS data as a single JSON backup file saved directly to the Downloads folder.
 */
export async function exportFullBackup(
  session: LocalSession | null,
  database: IMSDatabase = db,
): Promise<BackupExportResult> {
  const payload = await buildFullBackupPayload(session, database);
  const summary = computeBackupSummary(payload.data);
  const jsonText = JSON.stringify(payload, null, 2);
  const mimeType = 'application/json;charset=utf-8';
  const blob = new Blob([jsonText], { type: mimeType });
  const fileName = `ims-backup-${formatExportTimestampSlug()}.json`;
  const saved = await saveFileToDownloads(blob, fileName, mimeType);

  return {
    fileName: saved.fileName,
    savedLocation: saved.savedLocation,
    sizeBytes: blob.size,
    summary,
  };
}

function shouldReplaceOnMerge(
  existing: Record<string, unknown> | undefined,
  incoming: Record<string, unknown>,
): boolean {
  if (!existing) return true;
  const exVer = typeof existing.version === 'number' ? existing.version : null;
  const inVer = typeof incoming.version === 'number' ? incoming.version : null;
  if (exVer !== null && inVer !== null) {
    if (inVer !== exVer) return inVer > exVer;
  }
  const exUpd = typeof existing.updatedAt === 'string' ? existing.updatedAt : '';
  const inUpd = typeof incoming.updatedAt === 'string' ? incoming.updatedAt : '';
  if (exUpd && inUpd) {
    return inUpd >= exUpd;
  }
  return true;
}

/**
 * Restores a validated backup bundle into local IndexedDB inside a single atomic transaction.
 * - mode: 'replace' clears local tables and restores the exact backup snapshot (ideal after reinstall).
 * - mode: 'merge' upserts records keeping newer versions without deleting existing local items.
 */
export async function importFullBackup(
  bundle: ParsedBackupBundle,
  options: {
    mode: 'replace' | 'merge';
    preserveCurrentSession?: boolean;
  },
  database: IMSDatabase = db,
): Promise<BackupImportResult> {
  const { payload, summary } = bundle;
  const { data } = payload;

  if (options.mode === 'replace' && data.users.length === 0) {
    throw new Error(
      'O backup selecionado não possui nenhum usuário cadastrado. Para restauração completa, o arquivo precisa conter ao menos 1 usuário.',
    );
  }

  const allTables = [
    database.users,
    database.teams,
    database.teamMembers,
    database.customRoles,
    database.equipment,
    database.workOrders,
    database.workOrderEquipment,
    database.activities,
    database.subactivities,
    database.activityEquipment,
    database.attachments,
    database.approvalWorkflows,
    database.approvalInstances,
    database.approvalDecisions,
    database.notifications,
    database.auditLogs,
    database.syncQueue,
    database.syncConflicts,
    database.settings,
  ];

  let importedRecords = 0;
  let sessionCleared = false;

  await database.transaction('rw', allTables, async () => {
    const existingSettings = await getOrCreateSettings(database);

    const tablePairs: Array<{
      table: {
        clear: () => Promise<void>;
        bulkPut: (items: never[]) => Promise<unknown>;
        toArray: () => Promise<Array<{ id: string }>>;
      };
      items: Array<{ id: string }>;
    }> = [
      { table: database.users as never, items: data.users },
      { table: database.teams as never, items: data.teams },
      { table: database.teamMembers as never, items: data.teamMembers },
      { table: database.customRoles as never, items: data.customRoles },
      { table: database.equipment as never, items: data.equipment },
      { table: database.workOrders as never, items: data.workOrders },
      { table: database.workOrderEquipment as never, items: data.workOrderEquipment },
      { table: database.activities as never, items: data.activities },
      { table: database.subactivities as never, items: data.subactivities },
      { table: database.activityEquipment as never, items: data.activityEquipment },
      { table: database.attachments as never, items: data.attachments },
      { table: database.approvalWorkflows as never, items: data.approvalWorkflows },
      { table: database.approvalInstances as never, items: data.approvalInstances },
      { table: database.approvalDecisions as never, items: data.approvalDecisions },
      { table: database.notifications as never, items: data.notifications },
      { table: database.auditLogs as never, items: data.auditLogs },
    ];

    if (options.mode === 'replace') {
      await Promise.all([
        ...tablePairs.map(({ table }) => table.clear()),
        database.syncQueue.clear(),
        database.syncConflicts.clear(),
      ]);

      for (const { table, items } of tablePairs) {
        if (items.length > 0) {
          await table.bulkPut(items as never[]);
          importedRecords += items.length;
        }
      }
    } else {
      for (const { table, items } of tablePairs) {
        if (items.length === 0) continue;
        const currentRows = await table.toArray();
        const existingMap = new Map(currentRows.map((row) => [row.id, row]));
        const toPut = items.filter((item) =>
          shouldReplaceOnMerge(
            existingMap.get(item.id) as unknown as Record<string, unknown> | undefined,
            item as unknown as Record<string, unknown>,
          ),
        );
        if (toPut.length > 0) {
          await table.bulkPut(toPut as never[]);
          importedRecords += toPut.length;
        }
      }
    }

    // Check whether existing session remains valid after restore
    let nextSession = existingSettings.session;
    if (options.mode === 'replace') {
      if (!options.preserveCurrentSession || !existingSettings.session) {
        nextSession = null;
        sessionCleared = Boolean(existingSettings.session);
      } else {
        const matchedUser = data.users.find(
          (u) =>
            u.id === existingSettings.session?.userId &&
            !u.deletedAt &&
            u.status !== 'Inativo',
        );
        if (!matchedUser) {
          nextSession = null;
          sessionCleared = true;
        }
      }
    }

    await database.settings.put({
      ...existingSettings,
      schemaVersion: LOCAL_SCHEMA_VERSION,
      workOrderCounter:
        options.mode === 'replace'
          ? payload.workOrderCounter
          : Math.max(existingSettings.workOrderCounter, payload.workOrderCounter),
      sessionExpirationHours:
        payload.sessionExpirationHours ?? existingSettings.sessionExpirationHours,
      session: nextSession,
      loginThrottle: {
        consecutiveFailures: 0,
        lockedUntil: null,
      },
    });
  });

  return {
    mode: options.mode,
    importedRecords,
    summary,
    sessionCleared,
  };
}
