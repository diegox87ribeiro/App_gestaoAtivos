import { db, type IMSDatabase } from '../data/db';
import { repositories } from '../data/repositories';
import type { NotificationCategory, NotificationSeverity } from '../domain/enums';
import type { NotificationItem } from '../domain/types';

export interface CreateNotificationInput {
  userId: string;
  title: string;
  message: string;
  category: NotificationCategory;
  severity?: NotificationSeverity;
  entityType?: string | null;
  recordId?: string | null;
  actionPath?: string | null;
}

export const notificationService = {
  async listForUser(userId: string, database: IMSDatabase = db): Promise<NotificationItem[]> {
    return repositories.notifications.listForUser(userId, database);
  },

  async countUnread(userId: string, database: IMSDatabase = db): Promise<number> {
    return repositories.notifications.countUnreadForUser(userId, database);
  },

  async createNotification(
    input: CreateNotificationInput,
    database: IMSDatabase = db
  ): Promise<NotificationItem> {
    const item: NotificationItem = {
      id: crypto.randomUUID(),
      userId: input.userId,
      title: input.title.trim(),
      message: input.message.trim(),
      category: input.category,
      severity: input.severity ?? 'info',
      entityType: input.entityType ?? null,
      recordId: input.recordId ?? null,
      actionPath: input.actionPath ?? null,
      readAt: null,
      createdAt: new Date().toISOString(),
    };
    await database.notifications.put(item);
    return item;
  },

  async markAsRead(notificationId: string, database: IMSDatabase = db): Promise<void> {
    const existing = await database.notifications.get(notificationId);
    if (!existing || existing.readAt) return;
    await database.notifications.put({
      ...existing,
      readAt: new Date().toISOString(),
    });
  },

  async markAllAsRead(userId: string, database: IMSDatabase = db): Promise<number> {
    const unread = await database.notifications
      .filter((n) => (n.userId === userId || n.userId === '*') && !n.readAt)
      .toArray();
    if (unread.length === 0) return 0;
    const nowIso = new Date().toISOString();
    await database.notifications.bulkPut(
      unread.map((item) => ({
        ...item,
        readAt: nowIso,
      }))
    );
    return unread.length;
  },
};
