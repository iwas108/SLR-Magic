import type Database from 'better-sqlite3';
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import type { DeduplicationLogRow } from '@/domain/reporting/synthesis-exports';
import type { DrizzleDb } from '../db/connection';
import {
  importBatchesTable,
  recordsTable,
  recordSourcesTable,
  searchesTable,
  sourceRowsTable,
} from '../db/schema';

export const DEDUP_SOURCE_STATUSES = [
  'DUP_WITHIN_FILE',
  'DUP_EXISTING',
  'POST_IMPORT_MERGED',
] as const;

export function countDeduplicationLogData(
  db: DrizzleDb,
  projectId: string,
  sqlite?: Database.Database
): number {
  if (!sqlite) {
    return queryDeduplicationLogData(db, projectId).length;
  }
  const placeholders = DEDUP_SOURCE_STATUSES.map(() => '?').join(', ');
  const row = sqlite
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM record_sources WHERE project_id = ? AND status IN (${placeholders}))
         +
         (SELECT COUNT(*) FROM records r
          WHERE r.project_id = ? AND r.canonical_into_id IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM record_sources rs
              WHERE rs.project_id = r.project_id AND rs.record_id = r.id AND rs.status = 'POST_IMPORT_MERGED'
            )) AS total`
    )
    .get(projectId, ...DEDUP_SOURCE_STATUSES, projectId) as { total: number } | undefined;
  return row?.total ?? 0;
}

export function queryDeduplicationLogData(
  db: DrizzleDb,
  projectId: string
): readonly DeduplicationLogRow[] {
  const batches = db
    .select({ id: importBatchesTable.id, searchId: importBatchesTable.searchId })
    .from(importBatchesTable)
    .where(eq(importBatchesTable.projectId, projectId))
    .all();
  const searches = db
    .select({ id: searchesTable.id, prismaColumn: searchesTable.prismaColumn })
    .from(searchesTable)
    .where(eq(searchesTable.projectId, projectId))
    .all();

  const searchColById = new Map(searches.map((s) => [s.id, s.prismaColumn]));
  const armByBatchId = new Map<string, 'DATABASES' | 'OTHER_METHODS'>();
  for (const b of batches) {
    const col = searchColById.get(b.searchId);
    armByBatchId.set(b.id, col === 'OTHER_METHODS' ? 'OTHER_METHODS' : 'DATABASES');
  }

  const dupeSources = db
    .select({
      id: recordSourcesTable.id,
      batchId: recordSourcesTable.batchId,
      sourceRowId: recordSourcesTable.sourceRowId,
      recordId: recordSourcesTable.recordId,
      status: recordSourcesTable.status,
      matchedBy: recordSourcesTable.matchedBy,
      createdAt: recordSourcesTable.createdAt,
      rawTitle: sourceRowsTable.rawTitle,
      rawYear: sourceRowsTable.rawYear,
      rawDoi: sourceRowsTable.rawDoi,
    })
    .from(recordSourcesTable)
    .leftJoin(
      sourceRowsTable,
      and(
        eq(sourceRowsTable.id, recordSourcesTable.sourceRowId),
        eq(sourceRowsTable.projectId, projectId)
      )
    )
    .where(
      and(
        eq(recordSourcesTable.projectId, projectId),
        inArray(recordSourcesTable.status, [...DEDUP_SOURCE_STATUSES])
      )
    )
    .orderBy(asc(recordSourcesTable.createdAt))
    .all();

  const mergedRecords = db
    .select()
    .from(recordsTable)
    .where(and(eq(recordsTable.projectId, projectId), isNotNull(recordsTable.canonicalIntoId)))
    .all();
  const mergedById = new Map(mergedRecords.map((r) => [r.id, r]));

  const primarySources = db
    .select({
      recordId: recordSourcesTable.recordId,
      batchId: recordSourcesTable.batchId,
    })
    .from(recordSourcesTable)
    .where(and(eq(recordSourcesTable.projectId, projectId), eq(recordSourcesTable.status, 'PRIMARY')))
    .orderBy(asc(recordSourcesTable.createdAt))
    .all();
  const primaryArmByRecId = new Map<string, 'DATABASES' | 'OTHER_METHODS'>();
  for (const ps of primarySources) {
    if (ps.recordId && !primaryArmByRecId.has(ps.recordId)) {
      primaryArmByRecId.set(ps.recordId, armByBatchId.get(ps.batchId) ?? 'DATABASES');
    }
  }

  const results: DeduplicationLogRow[] = [];
  const seenPostImportMergedIds = new Set<string>();

  for (const ds of dupeSources) {
    const rec = ds.recordId ? mergedById.get(ds.recordId) : undefined;
    if (ds.status === 'POST_IMPORT_MERGED' && ds.recordId) {
      seenPostImportMergedIds.add(ds.recordId);
    }
    const parsedYear = ds.rawYear ? Number.parseInt(ds.rawYear, 10) : Number.NaN;
    results.push({
      recordId: ds.recordId ?? ds.id,
      identificationArm: armByBatchId.get(ds.batchId) ?? 'DATABASES',
      title: rec?.title ?? ds.rawTitle?.trim() ?? `Duplicate entry in batch ${ds.batchId}`,
      year: rec?.year ?? (Number.isFinite(parsedYear) ? parsedYear : null),
      doi: rec?.doi ?? (ds.rawDoi?.trim() || null),
      matchedBy: ds.matchedBy ?? 'DOI',
      status: ds.status,
      canonicalIntoId: rec?.canonicalIntoId ?? ds.recordId ?? null,
      createdAt: ds.createdAt,
    });
  }

  for (const rec of mergedRecords) {
    if (seenPostImportMergedIds.has(rec.id)) continue;
    results.push({
      recordId: rec.id,
      identificationArm: primaryArmByRecId.get(rec.id) ?? 'DATABASES',
      title: rec.title,
      year: rec.year ?? null,
      doi: rec.doi ?? null,
      matchedBy: 'MANUAL_MERGE',
      status: 'POST_IMPORT_MERGED',
      canonicalIntoId: rec.canonicalIntoId,
      createdAt: rec.updatedAt || rec.createdAt,
    });
  }

  return results;
}
