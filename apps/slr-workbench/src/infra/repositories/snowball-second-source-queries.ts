import { and, desc, eq } from 'drizzle-orm';
import type {
  SecondSourceCommitBatchPayload,
  SecondSourceFetchRunRecord,
  SecondSourceRawResponseRow,
} from '@/application/ports/second-source-ports';
import type { SecondSourceFetchPreviewDto } from '@/domain/snowballing/second-source-types';
import type { DrizzleDb } from '../db/connection';
import {
  importBatchesTable,
  recordsTable,
  recordSourcesTable,
  recordTagsTable,
  searchesTable,
  snowballFetchRunsTable,
  snowballIterationsTable,
  snowballLinksTable,
  snowballRawResponsesTable,
  snowballSeedChasesTable,
  sourceRowsTable,
} from '../db/schema';

const CHUNK_SIZE = 500;

function runInChunks<T>(items: readonly T[], fn: (chunk: T[]) => void): void {
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    fn(items.slice(i, i + CHUNK_SIZE));
  }
}

export function saveSecondSourceFetchRunAtomic(
  db: DrizzleDb,
  projectId: string,
  payload: {
    readonly fetchRun: Omit<
      SecondSourceFetchRunRecord,
      'projectId' | 'importedBatchIds' | 'importedAt'
    >;
    readonly rawResponses: ReadonlyArray<SecondSourceRawResponseRow>;
  }
): void {
  db.transaction((tx) => {
    tx.insert(snowballFetchRunsTable)
      .values({
        id: payload.fetchRun.id,
        projectId,
        iterationNumber: payload.fetchRun.iterationNumber,
        fetchDate: payload.fetchRun.fetchDate,
        seedRecordIdsJson: JSON.stringify(payload.fetchRun.seedRecordIds),
        status: payload.fetchRun.status,
        previewJson: JSON.stringify(payload.fetchRun.preview),
        importedBatchIdsJson: null,
        importedAt: null,
        createdAt: payload.fetchRun.createdAt,
      })
      .run();

    const rawRows = payload.rawResponses.map((r) => ({
      id: r.id,
      projectId,
      fetchRunId: payload.fetchRun.id,
      seedRecordId: r.seedRecordId,
      seedDoi: r.seedDoi,
      source: r.source,
      direction: r.direction,
      requestUrl: r.requestUrl,
      httpStatus: r.httpStatus,
      rawBodyJson: r.rawBodyJson,
      fetchDate: r.fetchDate,
      createdAt: r.createdAt,
    }));
    runInChunks(rawRows, (chunk) => {
      tx.insert(snowballRawResponsesTable).values(chunk).run();
    });
  });
}

function mapFetchRunRow(
  row: typeof snowballFetchRunsTable.$inferSelect
): SecondSourceFetchRunRecord {
  const preview = JSON.parse(row.previewJson) as SecondSourceFetchPreviewDto;
  const importedBatchIds = row.importedBatchIdsJson
    ? (JSON.parse(row.importedBatchIdsJson) as string[])
    : null;
  const status = row.status as 'PREVIEWED' | 'IMPORTED';
  return {
    id: row.id,
    projectId: row.projectId,
    iterationNumber: row.iterationNumber,
    fetchDate: row.fetchDate,
    seedRecordIds: JSON.parse(row.seedRecordIdsJson) as string[],
    status,
    preview: {
      ...preview,
      status,
      importedAt: row.importedAt ?? null,
      importedBatchIds: importedBatchIds ?? undefined,
    },
    importedBatchIds,
    importedAt: row.importedAt ?? null,
    createdAt: row.createdAt,
  };
}

export function querySecondSourceFetchRun(
  db: DrizzleDb,
  projectId: string,
  fetchRunId: string
): SecondSourceFetchRunRecord | null {
  const row = db
    .select()
    .from(snowballFetchRunsTable)
    .where(
      and(
        eq(snowballFetchRunsTable.projectId, projectId),
        eq(snowballFetchRunsTable.id, fetchRunId)
      )
    )
    .get();
  return row ? mapFetchRunRow(row) : null;
}

export function querySecondSourceFetchRuns(
  db: DrizzleDb,
  projectId: string
): ReadonlyArray<SecondSourceFetchRunRecord> {
  return db
    .select()
    .from(snowballFetchRunsTable)
    .where(eq(snowballFetchRunsTable.projectId, projectId))
    .orderBy(desc(snowballFetchRunsTable.createdAt))
    .all()
    .map(mapFetchRunRow);
}

export function commitSecondSourceImportInTx(
  db: DrizzleDb,
  projectId: string,
  payload: {
    readonly fetchRunId: string;
    readonly importedAt: string;
    readonly batches: ReadonlyArray<SecondSourceCommitBatchPayload>;
  }
): { readonly batchIds: ReadonlyArray<string>; readonly totalLinksCreated: number } {
  return db.transaction((tx) => {
    const batchIds: string[] = [];
    let totalLinksCreated = 0;

    for (const item of payload.batches) {
      tx.insert(searchesTable)
        .values({ ...item.search, projectId })
        .run();

      tx.insert(importBatchesTable)
        .values({
          ...item.batch,
          projectId,
          searchId: item.search.id,
          isLegacy: 0,
        })
        .run();

      tx.insert(snowballIterationsTable)
        .values({
          ...item.iteration,
          projectId,
          batchId: item.batch.id,
        })
        .run();

      runInChunks(
        item.sourceRows.map((sr) => ({
          ...sr,
          projectId,
          batchId: item.batch.id,
        })),
        (chunk) => tx.insert(sourceRowsTable).values(chunk).run()
      );

      runInChunks(
        item.newRecords.map((rec) => ({
          ...rec,
          projectId,
          updatedAt: rec.createdAt,
        })),
        (chunk) => tx.insert(recordsTable).values(chunk).run()
      );

      runInChunks(
        item.recordSources.map((rs) => ({
          ...rs,
          projectId,
          batchId: item.batch.id,
        })),
        (chunk) => tx.insert(recordSourcesTable).values(chunk).run()
      );

      for (const bt of item.benchmarkTags) {
        tx.insert(recordTagsTable)
          .values({
            id: `tag-${bt.recordId}-${bt.tag}`,
            projectId,
            recordId: bt.recordId,
            tag: bt.tag,
            createdAt: bt.createdAt,
          })
          .onConflictDoNothing()
          .run();
      }

      runInChunks(
        item.links.map((lnk) => ({
          ...lnk,
          projectId,
          iterationId: item.iteration.id,
        })),
        (chunk) => tx.insert(snowballLinksTable).values(chunk).run()
      );

      for (const sc of item.chasedSeeds ?? []) {
        tx.insert(snowballSeedChasesTable)
          .values({
            id: `sc-${item.batch.id}-${sc.seedRecordId}`,
            projectId,
            iterationNumber: item.iteration.iterationNumber,
            seedRecordId: sc.seedRecordId,
            direction: item.iteration.direction,
            batchId: item.batch.id,
            chasedDate: payload.importedAt,
            notes: item.iteration.notes,
            createdAt: payload.importedAt,
          })
          .onConflictDoNothing()
          .run();
      }

      batchIds.push(item.batch.id);
      totalLinksCreated += item.links.length;
    }

    tx.update(snowballFetchRunsTable)
      .set({
        status: 'IMPORTED',
        importedBatchIdsJson: JSON.stringify(batchIds),
        importedAt: payload.importedAt,
      })
      .where(
        and(
          eq(snowballFetchRunsTable.projectId, projectId),
          eq(snowballFetchRunsTable.id, payload.fetchRunId)
        )
      )
      .run();

    return { batchIds, totalLinksCreated };
  });
}
