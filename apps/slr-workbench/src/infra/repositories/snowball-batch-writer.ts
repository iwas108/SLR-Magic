import type {
  CreateSnowballBatchPayload,
  CreateSnowballBatchResult,
} from '@/application/ports/snowball-ports';
import { normalizeDoi, normalizeTitle } from '@/domain/identification/normalizer';
import type { DrizzleDb } from '../db/connection';
import {
  importBatchesTable,
  recordsTable,
  recordSourcesTable,
  recordTagsTable,
  searchesTable,
  snowballIterationsTable,
  snowballLinksTable,
  snowballSeedChasesTable,
  sourceRowsTable,
} from '../db/schema';

const CHUNK_SIZE = 500;

function runInChunks<T>(items: readonly T[], fn: (chunk: T[]) => void): void {
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    fn(items.slice(i, i + CHUNK_SIZE));
  }
}

export function writeSnowballBatchAtomic(
  db: DrizzleDb,
  projectId: string,
  payload: CreateSnowballBatchPayload
): CreateSnowballBatchResult {
  return db.transaction((tx) => {
    let searchId = payload.batch.searchId;
    if (!searchId) {
      searchId = `search-${payload.iteration.id}`;
      tx.insert(searchesTable)
        .values({
          id: searchId,
          projectId,
          sourceDb: 'Citation chasing',
          searchArm:
            payload.direction === 'BACKWARD'
              ? 'BACKWARD_CITATION'
              : 'FORWARD_CITATION',
          prismaColumn: 'OTHER_METHODS',
          platformInterface: 'Snowballing',
          searchDate: payload.iteration.createdAt.slice(0, 10),
          searchString: payload.seedRecordId,
          hitsReported: payload.batch.rowsInFile,
          notes: payload.iteration.notes,
          createdAt: payload.iteration.createdAt,
        })
        .run();
    }

    tx.insert(importBatchesTable)
      .values({
        id: payload.batch.id,
        projectId,
        searchId,
        format: payload.batch.format,
        fileName: payload.batch.fileName,
        fileSha256: payload.batch.fileSha256,
        rowsInFile: payload.batch.rowsInFile,
        rowsInvalid: payload.batch.rowsInvalid,
        rowsDupWithinFile: payload.batch.rowsDupWithinFile,
        rowsDupExisting: payload.batch.rowsDupExisting,
        rowsInserted: payload.batch.rowsInserted,
        notes: payload.batch.notes,
        createdAt: payload.batch.createdAt,
      })
      .run();

    tx.insert(snowballIterationsTable)
      .values({
        id: payload.iteration.id,
        projectId,
        iterationNumber: payload.iteration.iterationNumber,
        direction: payload.direction,
        batchId: payload.batch.id,
        notes: payload.iteration.notes,
        createdAt: payload.iteration.createdAt,
      })
      .run();

    const sourceRows = payload.evaluatedRows.map((row) => ({
      id: row.sourceRowId,
      projectId,
      batchId: payload.batch.id,
      rowIndex: row.rowIndex,
      rawTitle: row.citation.title,
      rawAuthors: row.citation.authors ?? null,
      rawYear: row.citation.year ? String(row.citation.year) : null,
      rawDoi: row.citation.doi ?? null,
      rawRowJson: JSON.stringify(row.citation.rawRow),
      createdAt: payload.iteration.createdAt,
    }));
    runInChunks(sourceRows, (chunk) => {
      tx.insert(sourceRowsTable).values(chunk).run();
    });

    const newRecRows = payload.newRecords.map((rec) => ({
      id: rec.id,
      projectId,
      title: rec.title,
      titleNorm: rec.titleNorm,
      authors: rec.authors ?? '',
      year: rec.year,
      doi: rec.doi,
      doiNorm: rec.doiNorm,
      venue: rec.venue ?? '',
      abstract: rec.abstractText ?? '',
      createdAt: rec.createdAt,
      updatedAt: rec.createdAt,
    }));
    if (newRecRows.length > 0) {
      runInChunks(newRecRows, (chunk) => {
        tx.insert(recordsTable).values(chunk).run();
      });
    }

    const recSources: (typeof recordSourcesTable.$inferInsert)[] = [];
    const benchmarkTagsToInsert: { recordId: string; tag: string }[] = [];
    const newRecordIdByDoi = new Map<string, string>();
    const newRecordIdByTitleNorm = new Map<string, string>();
    for (const r of payload.newRecords) {
      if (r.doiNorm) newRecordIdByDoi.set(r.doiNorm, r.id);
      if (r.titleNorm) newRecordIdByTitleNorm.set(r.titleNorm, r.id);
    }

    for (const row of payload.evaluatedRows) {
      if (!row.citation.title.trim()) {
        recSources.push({
          id: `rs-${row.sourceRowId}`,
          projectId,
          recordId: null,
          batchId: payload.batch.id,
          sourceRowId: row.sourceRowId,
          status: 'INVALID',
          matchedBy: null,
          createdAt: payload.iteration.createdAt,
        });
        continue;
      }
      const normDoi = normalizeDoi(row.citation.doi);
      const normTitle = normalizeTitle(row.citation.title);
      const targetRecordId =
        row.matchedRecordId ??
        (normDoi ? newRecordIdByDoi.get(normDoi) : undefined) ??
        (normTitle ? newRecordIdByTitleNorm.get(normTitle) : undefined) ??
        null;

      const status = row.isDuplicateWithinBatch
        ? 'DUP_WITHIN_FILE'
        : row.isDuplicateExisting
          ? 'DUP_EXISTING'
          : 'PRIMARY';

      recSources.push({
        id: `rs-${row.sourceRowId}`,
        projectId,
        recordId: targetRecordId,
        batchId: payload.batch.id,
        sourceRowId: row.sourceRowId,
        status,
        matchedBy: row.matchedBy ?? null,
        createdAt: payload.iteration.createdAt,
      });

      // Must Hold 6: Tag recovered missing benchmark studies
      if (targetRecordId && row.matchedBenchmarkKey) {
        benchmarkTagsToInsert.push(
          { recordId: targetRecordId, tag: 'benchmark' },
          { recordId: targetRecordId, tag: 'citation_chasing_benchmark' }
        );
      }
    }

    tx.insert(snowballSeedChasesTable)
      .values({
        id: `sc-${payload.iteration.id}-${payload.seedRecordId}`,
        projectId,
        iterationNumber: payload.iteration.iterationNumber,
        seedRecordId: payload.seedRecordId,
        direction: payload.direction,
        batchId: payload.batch.id,
        chasedDate: payload.iteration.createdAt,
        notes: payload.iteration.notes,
        createdAt: payload.iteration.createdAt,
      })
      .onConflictDoNothing()
      .run();

    if (recSources.length > 0) {
      runInChunks(recSources, (chunk) => {
        tx.insert(recordSourcesTable).values(chunk).run();
      });
    }

    if (benchmarkTagsToInsert.length > 0) {
      for (const bt of benchmarkTagsToInsert) {
        tx.insert(recordTagsTable)
          .values({
            id: `tag-${bt.recordId}-${bt.tag}`,
            projectId,
            recordId: bt.recordId,
            tag: bt.tag,
            createdAt: payload.iteration.createdAt,
          })
          .onConflictDoNothing()
          .run();
      }
    }

    const links = payload.linksToInsert.map((link) => ({
      id: link.id,
      projectId,
      iterationId: payload.iteration.id,
      seedRecordId: payload.seedRecordId,
      foundRecordId: link.foundRecordId,
      direction: payload.direction,
      sourceRowId: link.sourceRowId,
      createdAt: link.createdAt,
    }));
    if (links.length > 0) {
      runInChunks(links, (chunk) => {
        tx.insert(snowballLinksTable).values(chunk).run();
      });
    }

    return {
      iterationId: payload.iteration.id,
      batchId: payload.batch.id,
      iterationNumber: payload.iteration.iterationNumber,
      totalCitations: payload.evaluatedRows.length,
      newRecordsCount: payload.newRecords.length,
      duplicateRecordsCount:
        payload.batch.rowsDupExisting + payload.batch.rowsDupWithinFile,
      selfCitationsCount: payload.evaluatedRows.filter((r) => r.isSelfCitation)
        .length,
    };
  });
}
