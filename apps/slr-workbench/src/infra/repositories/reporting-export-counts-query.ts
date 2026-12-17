import type Database from 'better-sqlite3';
import { and, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { selectCodingOfRecordRows } from '@/domain/coding/queue-filters';
import { computeEffectiveScreeningStatus } from '@/domain/screening/effective-status';
import type { DrizzleDb } from '../db/connection';
import { codingRecordsTable, importBatchesTable, recordsTable, runsTable, searchesTable } from '../db/schema';
import {
  isFulltextExclusionCandidate,
  isIncludedStudyCandidate,
  isRetrievalLogCandidate,
  isRmnSynthesisCandidate,
} from './reporting-additional-exports-query';
import type { ReportingExportSnapshotData } from './reporting-export-snapshot';
import { getCachedStmt, queryScreeningContext } from './reporting-queries';
import { buildScreeningIndex } from './reporting-screening-index';

export interface CanonicalScreeningExportCounts {
  readonly includedStudies: number;
  readonly primaryStudiesIncluded: number;
  readonly fulltextExclusions: number;
  readonly retrievalLog: number;
  readonly rmnTable: number;
}

export function countSearchAndImportLogData(
  db: DrizzleDb,
  projectId: string,
  sqlite?: Database.Database
): number {
  if (sqlite) {
    const row = sqlite
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM import_batches ib
         INNER JOIN searches s ON ib.search_id = s.id AND s.project_id = ib.project_id
         WHERE ib.project_id = ?`
      )
      .get(projectId) as { cnt: number } | undefined;
    return row?.cnt ?? 0;
  }
  const row = db
    .select({ cnt: sql<number>`COUNT(*)` })
    .from(importBatchesTable)
    .innerJoin(searchesTable, and(eq(importBatchesTable.searchId, searchesTable.id), eq(searchesTable.projectId, projectId)))
    .where(eq(importBatchesTable.projectId, projectId))
    .get();
  return row?.cnt ?? 0;
}

export function countScreeningLongData(
  db: DrizzleDb,
  projectId: string,
  sqlite?: Database.Database
): number {
  if (sqlite) {
    const row = sqlite
      .prepare(`SELECT COUNT(*) AS cnt FROM records WHERE project_id = ? AND canonical_into_id IS NULL`)
      .get(projectId) as { cnt: number } | undefined;
    return row?.cnt ?? 0;
  }
  const row = db
    .select({ cnt: sql<number>`COUNT(*)` })
    .from(recordsTable)
    .where(and(eq(recordsTable.projectId, projectId), isNull(recordsTable.canonicalIntoId)))
    .get();
  return row?.cnt ?? 0;
}

export function countMethodsLogEntries(
  db: DrizzleDb,
  projectId: string,
  sqlite?: Database.Database
): number {
  if (sqlite) {
    const row = sqlite
      .prepare(
        `SELECT COUNT(*) AS cnt FROM runs
         WHERE project_id = ? AND run_kind != 'CONNECTION_TEST'`
      )
      .get(projectId) as { cnt: number } | undefined;
    return row?.cnt ?? 0;
  }
  const row = db
    .select({ cnt: sql<number>`COUNT(*)` })
    .from(runsTable)
    .where(
      and(
        eq(runsTable.projectId, projectId),
        ne(runsTable.runKind, 'CONNECTION_TEST')
      )
    )
    .get();
  return row?.cnt ?? 0;
}

export function countCanonicalScreeningExports(
  db: DrizzleDb,
  projectId: string,
  protocolVersionId?: string,
  sqlite?: Database.Database,
  excludeCodedRecordIds?: ReadonlySet<string>,
  snapshot?: ReportingExportSnapshotData
): CanonicalScreeningExportCounts {
  const canonicalRecords = snapshot
    ? snapshot.canonicalRecords
    : sqlite
      ? (sqlite
          .prepare(`SELECT id, primary_study_record_id AS primaryStudyRecordId FROM records WHERE project_id = ? AND canonical_into_id IS NULL`)
          .all(projectId) as Array<{ id: string; primaryStudyRecordId: string | null }>)
      : db
          .select({ id: recordsTable.id, primaryStudyRecordId: recordsTable.primaryStudyRecordId })
          .from(recordsTable)
          .where(and(eq(recordsTable.projectId, projectId), isNull(recordsTable.canonicalIntoId)))
          .all();

  const idx = snapshot
    ? snapshot.idx
    : buildScreeningIndex(queryScreeningContext(db, projectId, protocolVersionId, sqlite, { skipQuoteChecks: true }));

  const codingRecords = db
    .select({
      id: codingRecordsTable.id,
      recordId: codingRecordsTable.recordId,
      protocolVersionId: codingRecordsTable.protocolVersionId,
      coderType: codingRecordsTable.coderType,
      status: codingRecordsTable.status,
      createdAt: codingRecordsTable.createdAt,
    })
    .from(codingRecordsTable)
    .where(
      and(
        eq(codingRecordsTable.projectId, projectId),
        isNull(codingRecordsTable.supersededBy),
        inArray(codingRecordsTable.status, ['VALID', 'VALID_WITH_FLAGS']),
        or(isNull(codingRecordsTable.codingRole), ne(codingRecordsTable.codingRole, 'BLIND_CORE_CHECK'))
      )
    )
    .all();
  const codingMap = selectCodingOfRecordRows(codingRecords, null);

  let includedStudies = 0;
  let fulltextExclusions = 0;
  let retrievalLog = 0;
  let rmnTable = 0;
  const primaryIncludedIds = new Set<string>();
  const EMPTY: never[] = [];

  for (const rec of canonicalRecords) {
    const s1 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: idx.s1ResByRec.get(rec.id) ?? EMPTY,
      humanDecisions: idx.s1HumByRec.get(rec.id) ?? EMPTY,
    });
    if (isRetrievalLogCandidate(s1)) retrievalLog += 1;

    const s2 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: idx.s2ResByRec.get(rec.id) ?? EMPTY,
      humanDecisions: idx.s2HumByRec.get(rec.id) ?? EMPTY,
    });
    if (isIncludedStudyCandidate(s1, s2)) {
      includedStudies += 1;
      primaryIncludedIds.add(rec.primaryStudyRecordId ?? rec.id);
    }
    if (isFulltextExclusionCandidate(s1, s2)) {
      fulltextExclusions += 1;
    }
    if (isRmnSynthesisCandidate(rec, s1, s2, codingMap, excludeCodedRecordIds)) {
      rmnTable += 1;
    }
  }

  return {
    includedStudies,
    primaryStudiesIncluded: primaryIncludedIds.size,
    fulltextExclusions,
    retrievalLog,
    rmnTable,
  };
}

interface DbMarkerCacheEntry {
  readonly id: number;
  readonly perProject: Map<string, { readonly sig: string; readonly marker: string }>;
}

const globalForDbMarker = globalThis as unknown as {
  __slrDbMarkerCache?: WeakMap<Database.Database, DbMarkerCacheEntry>;
  __slrNextDbId?: number;
};

function getDbMarkerCacheEntry(sqlite: Database.Database): DbMarkerCacheEntry {
  globalForDbMarker.__slrDbMarkerCache ??= new WeakMap();
  let entry = globalForDbMarker.__slrDbMarkerCache.get(sqlite);
  if (!entry) {
    globalForDbMarker.__slrNextDbId = (globalForDbMarker.__slrNextDbId ?? 0) + 1; // invariant-ok: monotonic DB instance counter
    entry = { id: globalForDbMarker.__slrNextDbId, perProject: new Map() };
    globalForDbMarker.__slrDbMarkerCache.set(sqlite, entry);
  }
  return entry;
}

export function getExportCountsCacheMarker(
  sqlite: Database.Database | undefined,
  projectId: string
): string | null {
  if (!sqlite) return null;
  const entry = getDbMarkerCacheEntry(sqlite);
  const dataVer = sqlite.pragma('data_version', { simple: true }) as number | bigint;
  const tcRow = getCachedStmt(sqlite, 'SELECT total_changes() AS tc').get() as { tc: number };
  const sig = `${String(dataVer)}:${tcRow.tc}`;
  const cached = entry.perProject.get(projectId);
  if (cached && cached.sig === sig) {
    return cached.marker;
  }

  const row = getCachedStmt(
    sqlite,
    `SELECT
         (SELECT COALESCE(updated_at, '') FROM projects WHERE id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM searches WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM import_batches WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(updated_at), '') FROM records WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM record_sources WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM dedupe_decisions WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM record_tags WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM reference_decisions WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM runs WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM stage_results WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM human_decisions WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM files WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM retrieval_events WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM file_check_decisions WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') || ':' || COUNT(superseded_by) || ':' || COUNT(DISTINCT protocol_version_id) FROM coding_records WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') || ':' || COALESCE(MAX(superseded_at), '') FROM samples WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM sample_members WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') || ':' || COALESCE(MAX(frozen_at), '') || ':' || COALESCE(MAX(content_sha256), '') FROM protocol_versions WHERE project_id = ?) || '|' ||
         (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM audit_events WHERE project_id = ?) AS marker`
  ).get(
    projectId, projectId, projectId, projectId, projectId,
    projectId, projectId, projectId, projectId, projectId,
    projectId, projectId, projectId, projectId, projectId,
    projectId, projectId, projectId, projectId
  ) as { marker: string } | undefined;
  const marker = row?.marker ? `db${entry.id}|${row.marker}` : null;
  if (marker) {
    entry.perProject.set(projectId, { sig, marker });
  }
  return marker;
}
