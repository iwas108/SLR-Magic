import { eq, sql } from 'drizzle-orm';
import type {
  BulkSeedChaseInsertInput,
  CreateSnowballBatchPayload,
  CreateSnowballBatchResult,
  SnowballRepositoryPort,
} from '@/application/ports/snowball-ports';
import type {
  SecondSourceCommitBatchPayload,
  SecondSourceFetchRunRecord,
  SecondSourceRawResponseRow,
} from '@/application/ports/second-source-ports';
import { computeSnowballPrismaMetrics } from '@/domain/snowballing/snowball-engine';
import type {
  SnowballAvailableBatchDto,
  SnowballDirection,
  SnowballIterationDto,
  SnowballIterationStatus,
  SnowballLinkDto,
  SnowballPrismaMetrics,
  SnowballSeedSummary,
} from '@/domain/snowballing/types';
import type { DrizzleDb } from '../db/connection';
import {
  appSettingsTable,
  auditEventsTable,
  recordsTable,
  snowballIterationsTable,
  snowballLinksTable,
} from '../db/schema';
import { writeSnowballBatchAtomic } from './snowball-batch-writer';
import {
  queryIterations,
  queryLinks,
  querySeedCandidates,
} from './snowball-queries';
import {
  insertBulkSeedChasesAtomic,
  insertSeedNoteRecord,
  queryAvailableImportBatches,
} from './snowball-bulk-chase-queries';
import {
  commitSecondSourceImportInTx,
  querySecondSourceFetchRun,
  querySecondSourceFetchRuns,
  saveSecondSourceFetchRunAtomic,
} from './snowball-second-source-queries';

interface StoredIterationStatus {
  activeIteration: number;
  isOpen: boolean;
  closedAt: string | null;
}

export class SqliteSnowballRepository implements SnowballRepositoryPort {
  constructor(private readonly db: DrizzleDb) {}

  async getSeedCandidates(
    projectId: string
  ): Promise<ReadonlyArray<SnowballSeedSummary>> {
    return querySeedCandidates(this.db, projectId);
  }

  async getIterations(
    projectId: string
  ): Promise<ReadonlyArray<SnowballIterationDto>> {
    return queryIterations(this.db, projectId);
  }

  async getLinks(
    projectId: string,
    filter?: { iterationId?: string; seedRecordId?: string }
  ): Promise<ReadonlyArray<SnowballLinkDto>> {
    return queryLinks(this.db, projectId, filter);
  }

  async getIterationStatus(projectId: string): Promise<SnowballIterationStatus> {
    const key = `snowball_iteration_status_${projectId}`;
    const row = this.db
      .select({ valueJson: appSettingsTable.valueJson })
      .from(appSettingsTable)
      .where(eq(appSettingsTable.key, key))
      .get();

    if (!row) {
      return { activeIteration: 1, isOpen: true, closedAt: null };
    }
    try {
      const parsed = JSON.parse(row.valueJson) as StoredIterationStatus;
      return {
        activeIteration: parsed.activeIteration ?? 1,
        isOpen: parsed.isOpen ?? true,
        closedAt: parsed.closedAt ?? null,
      };
    } catch {
      return { activeIteration: 1, isOpen: true, closedAt: null };
    }
  }

  private setIterationStatus(projectId: string, updated: StoredIterationStatus, eventType: string, payloadJson: string, nowIso: string): StoredIterationStatus {
    const key = `snowball_iteration_status_${projectId}`;
    this.db.insert(appSettingsTable).values({ key, valueJson: JSON.stringify(updated), updatedAt: nowIso })
      .onConflictDoUpdate({ target: appSettingsTable.key, set: { valueJson: JSON.stringify(updated), updatedAt: nowIso } }).run();
    this.db.insert(auditEventsTable).values({
      id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      projectId, eventType, entityType: 'snowball_iteration', entityId: String(updated.activeIteration), payloadJson, createdAt: nowIso,
    }).run();
    return updated;
  }

  async closeIteration(projectId: string, closedAt?: string): Promise<SnowballIterationStatus> {
    const current = await this.getIterationStatus(projectId);
    const nowIso = closedAt ?? new Date().toISOString();
    return this.setIterationStatus(
      projectId,
      { activeIteration: current.activeIteration + 1, isOpen: false, closedAt: nowIso },
      'SNOWBALL_ITERATION_CLOSED',
      JSON.stringify({ closedIteration: current.activeIteration, closedAt: nowIso }),
      nowIso
    );
  }

  async openNextIteration(projectId: string, openedAt?: string): Promise<SnowballIterationStatus> {
    const current = await this.getIterationStatus(projectId);
    const nowIso = openedAt ?? new Date().toISOString();
    return this.setIterationStatus(
      projectId,
      { activeIteration: current.activeIteration, isOpen: true, closedAt: null },
      'SNOWBALL_ITERATION_OPENED',
      JSON.stringify({ activeIteration: current.activeIteration, openedAt: nowIso }),
      nowIso
    );
  }

  async getNextIterationNumber(projectId: string): Promise<number> {
    const status = await this.getIterationStatus(projectId);
    if (status.isOpen) {
      return status.activeIteration;
    }
    return status.activeIteration;
  }

  async getExistingRecordsForMatching(
    projectId: string
  ): Promise<
    ReadonlyArray<{
      id: string;
      doi: string | null;
      title: string;
      year: number | null;
      authors: string | null;
      canonicalIntoId: string | null;
    }>
  > {
    return this.db
      .select({
        id: recordsTable.id,
        doi: recordsTable.doi,
        title: recordsTable.title,
        year: recordsTable.year,
        authors: recordsTable.authors,
        canonicalIntoId: recordsTable.canonicalIntoId,
      })
      .from(recordsTable)
      .where(eq(recordsTable.projectId, projectId))
      .all();
  }

  async getExistingSnowballLinks(
    projectId: string
  ): Promise<
    ReadonlyArray<{
      seedRecordId: string;
      foundRecordId: string;
      direction: SnowballDirection;
    }>
  > {
    return this.db
      .select({
        seedRecordId: snowballLinksTable.seedRecordId,
        foundRecordId: snowballLinksTable.foundRecordId,
        direction: sql<SnowballDirection>`${snowballLinksTable.direction}`,
      })
      .from(snowballLinksTable)
      .where(eq(snowballLinksTable.projectId, projectId))
      .all();
  }

  async createSnowballBatch(
    projectId: string,
    payload: CreateSnowballBatchPayload
  ): Promise<CreateSnowballBatchResult> {
    return writeSnowballBatchAtomic(this.db, projectId, payload);
  }

  async getPrismaMetrics(projectId: string): Promise<SnowballPrismaMetrics> {
    const iterations = this.db
      .select({
        id: snowballIterationsTable.id,
        direction: sql<SnowballDirection>`${snowballIterationsTable.direction}`,
      })
      .from(snowballIterationsTable)
      .where(eq(snowballIterationsTable.projectId, projectId))
      .all();

    const links = await this.getLinks(projectId);
    const uniqueSeeds = new Set(links.map((l) => l.seedRecordId)).size;
    const totalCountRow = this.db
      .select({ count: sql<number>`COUNT(*)` })
      .from(recordsTable)
      .where(eq(recordsTable.projectId, projectId))
      .get();
    const totalDbRecords = totalCountRow?.count ?? 0;

    return computeSnowballPrismaMetrics({
      iterations,
      links: links.map((l) => ({
        seedRecordId: l.seedRecordId,
        foundRecordId: l.foundRecordId,
        direction: l.direction,
        isNewRecord: l.isNewRecord,
      })),
      uniqueSeedCount: uniqueSeeds,
      totalDbRecordsCount: totalDbRecords,
    });
  }

  async listAvailableImportBatches(
    projectId: string
  ): Promise<ReadonlyArray<SnowballAvailableBatchDto>> {
    return queryAvailableImportBatches(this.db, projectId);
  }

  async insertBulkSeedChases(
    projectId: string,
    rows: ReadonlyArray<BulkSeedChaseInsertInput>
  ): Promise<{ readonly insertedCount: number; readonly skippedExistingCount: number }> {
    return insertBulkSeedChasesAtomic(this.db, projectId, rows);
  }

  async insertSeedNote(
    projectId: string,
    row: {
      readonly id: string;
      readonly seedRecordId: string;
      readonly note: string;
      readonly createdAt: string;
    }
  ): Promise<void> {
    insertSeedNoteRecord(this.db, projectId, row);
  }

  async saveSecondSourceFetchRun(
    projectId: string,
    payload: {
      readonly fetchRun: Omit<SecondSourceFetchRunRecord, 'projectId' | 'importedBatchIds' | 'importedAt'>;
      readonly rawResponses: ReadonlyArray<SecondSourceRawResponseRow>;
    }
  ): Promise<void> {
    saveSecondSourceFetchRunAtomic(this.db, projectId, payload);
  }

  async findSecondSourceFetchRun(projectId: string, fetchRunId: string): Promise<SecondSourceFetchRunRecord | null> {
    return querySecondSourceFetchRun(this.db, projectId, fetchRunId);
  }

  async listSecondSourceFetchRuns(projectId: string): Promise<ReadonlyArray<SecondSourceFetchRunRecord>> {
    return querySecondSourceFetchRuns(this.db, projectId);
  }

  async commitSecondSourceImportAtomic(
    projectId: string,
    payload: {
      readonly fetchRunId: string;
      readonly importedAt: string;
      readonly batches: ReadonlyArray<SecondSourceCommitBatchPayload>;
    }
  ): Promise<{ readonly batchIds: ReadonlyArray<string>; readonly totalLinksCreated: number }> {
    return commitSecondSourceImportInTx(this.db, projectId, payload);
  }
}
