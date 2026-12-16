import { and, desc, eq, isNull } from 'drizzle-orm';
import type {
  AuditEventRecord,
  AuditEventRepositoryPort,
} from '@/application/ports';
import type { DrizzleDb } from '../db/connection';
import { auditEventsTable } from '../db/schema';

export class SqliteAuditEventRepository implements AuditEventRepositoryPort {
  constructor(private readonly db: DrizzleDb) {}

  insertProjectScoped(
    projectId: string,
    event: Omit<AuditEventRecord, 'projectId'>
  ): void {
    this.db
      .insert(auditEventsTable)
      .values({
        id: event.id,
        projectId,
        eventType: event.eventType,
        entityType: event.entityType,
        entityId: event.entityId,
        payloadJson: event.payloadJson,
        createdAt: event.createdAt,
      })
      .run();
  }

  insertGlobal(event: Omit<AuditEventRecord, 'projectId'>): void {
    this.db
      .insert(auditEventsTable)
      .values({
        id: event.id,
        projectId: null,
        eventType: event.eventType,
        entityType: event.entityType,
        entityId: event.entityId,
        payloadJson: event.payloadJson,
        createdAt: event.createdAt,
      })
      .run();
  }

  listByProject(projectId: string): AuditEventRecord[] {
    const rows = this.db
      .select()
      .from(auditEventsTable)
      .where(eq(auditEventsTable.projectId, projectId))
      .orderBy(desc(auditEventsTable.createdAt))
      .all();

    return rows.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      eventType: row.eventType,
      entityType: row.entityType,
      entityId: row.entityId,
      payloadJson: row.payloadJson,
      createdAt: row.createdAt,
    }));
  }

  listGlobal(limit = 50): AuditEventRecord[] {
    const rows = this.db
      .select()
      .from(auditEventsTable)
      .where(isNull(auditEventsTable.projectId))
      .orderBy(desc(auditEventsTable.createdAt))
      .limit(limit)
      .all();

    return rows.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      eventType: row.eventType,
      entityType: row.entityType,
      entityId: row.entityId,
      payloadJson: row.payloadJson,
      createdAt: row.createdAt,
    }));
  }

  findLatestByEntityAndType(
    projectId: string,
    entityId: string,
    eventType: string
  ): AuditEventRecord | null {
    const row = this.db
      .select()
      .from(auditEventsTable)
      .where(
        and(
          eq(auditEventsTable.projectId, projectId),
          eq(auditEventsTable.entityId, entityId),
          eq(auditEventsTable.eventType, eventType)
        )
      )
      .orderBy(desc(auditEventsTable.createdAt))
      .limit(1)
      .get();

    if (!row) return null;
    return {
      id: row.id,
      projectId: row.projectId,
      eventType: row.eventType,
      entityType: row.entityType,
      entityId: row.entityId,
      payloadJson: row.payloadJson,
      createdAt: row.createdAt,
    };
  }
}
