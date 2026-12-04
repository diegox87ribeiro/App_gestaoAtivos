import type { EntityType } from '../domain/enums';
import type { SyncQueueItem } from '../domain/types';

export interface SyncStatusSummary {
  connected: false;
  mode: 'local-only';
  message: string;
  pendingCount: number;
}

/**
 * Ordem de dependência futura para envio ao servidor (Seção 5.2):
 * 1. usuários, equipamentos e OTs
 * 2. atividades
 * 3. subatividades e vínculos atividade-equipamento
 */
export const SYNC_ENTITY_ORDER: Record<EntityType, number> = {
  users: 1,
  teams: 1,
  customRoles: 1,
  equipment: 1,
  workOrders: 1,
  teamMembers: 2,
  workOrderEquipment: 2,
  activities: 2,
  approvalWorkflows: 2,
  subactivities: 3,
  activityEquipment: 3,
  approvalInstances: 3,
  attachments: 4,
};

/**
 * Interface substituível para sincronização (Seção 4.2).
 * Na Etapa 1 é implementada por LocalOnlySyncProvider (sem envio remoto).
 */
export interface SyncProvider {
  getStatus(): Promise<SyncStatusSummary>;
  getPendingOperations(): Promise<SyncQueueItem[]>;
  getPendingCount(): Promise<number>;
}
