import { db, type IMSDatabase } from '../data/db';
import { repositories } from '../data/repositories';
import type { AuditOperation, EntityType } from '../domain/enums';
import { assertPermission } from '../domain/permissions';
import { toDateOnlyString } from '../domain/rules';
import type { AuditLog, LocalSession } from '../domain/types';

export interface AuditFilter {
  entity?: EntityType | '';
  userId?: string;
  operation?: AuditOperation | '';
  dateFrom?: string;
  dateTo?: string;
}

export class AuditService {
  private readonly database: IMSDatabase;

  constructor(database: IMSDatabase = db) {
    this.database = database;
  }

  async list(session: LocalSession, filter: AuditFilter = {}): Promise<AuditLog[]> {
    assertPermission(session.role, 'history', 'view');
    const all = await repositories.auditLogs.listAll(this.database);

    return all.filter((log) => {
      if (filter.entity && log.entity !== filter.entity) return false;
      if (filter.userId && log.userId !== filter.userId) return false;
      if (filter.operation && log.operation !== filter.operation) return false;
      const logDay = toDateOnlyString(log.timestamp);
      if (filter.dateFrom && logDay && logDay < filter.dateFrom) return false;
      if (filter.dateTo && logDay && logDay > filter.dateTo) return false;
      return true;
    });
  }

  async listByRecord(
    session: LocalSession,
    entity: EntityType,
    recordId: string
  ): Promise<AuditLog[]> {
    assertPermission(session.role, 'dashboard', 'view');
    return repositories.auditLogs.listByRecord(entity, recordId, this.database);
  }
}

export const auditService = new AuditService();
