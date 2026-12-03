import { db, type IMSDatabase } from '../data/db';
import { repositories } from '../data/repositories';
import type { SyncQueueItem } from '../domain/types';
import {
  SYNC_ENTITY_ORDER,
  type SyncProvider,
  type SyncStatusSummary,
} from './SyncProvider';

export const SYNC_DISABLED_MESSAGE = 'Sincronização ainda não habilitada nesta versão';

/**
 * Implementação da Etapa 1: somente leitura da fila local.
 * Nunca envia dados nem reporta "Sincronizado" ou "Em sincronização".
 */
export class LocalOnlySyncProvider implements SyncProvider {
  private readonly database: IMSDatabase;

  constructor(database: IMSDatabase = db) {
    this.database = database;
  }

  async getStatus(): Promise<SyncStatusSummary> {
    const pendingCount = await this.getPendingCount();
    return {
      connected: false,
      mode: 'local-only',
      message: SYNC_DISABLED_MESSAGE,
      pendingCount,
    };
  }

  async getPendingOperations(): Promise<SyncQueueItem[]> {
    const items = await repositories.syncQueue.listPending(this.database);
    return items.sort((a, b) => {
      const orderDiff = SYNC_ENTITY_ORDER[a.entity] - SYNC_ENTITY_ORDER[b.entity];
      if (orderDiff !== 0) return orderDiff;
      return a.createdAt.localeCompare(b.createdAt);
    });
  }

  async getPendingCount(): Promise<number> {
    return repositories.syncQueue.countPending(this.database);
  }
}

export const syncProvider = new LocalOnlySyncProvider();
