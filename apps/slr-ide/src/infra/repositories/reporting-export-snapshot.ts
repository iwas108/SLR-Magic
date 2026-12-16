import { and, asc, desc, eq } from 'drizzle-orm';
import type Database from 'better-sqlite3';
import { computeRecordProvenanceMap } from '@/domain/identification/prisma-accounting';
import type { CanonicalRecord, ImportBatch, RecordSource, SearchEntry } from '@/domain/identification/types';
import type { DrizzleDb } from '../db/connection';
import {
  auditEventsTable,
  importBatchesTable,
  protocolVersionsTable,
  recordsTable,
  recordSourcesTable,
  runsTable,
  searchesTable,
} from '../db/schema';
import { getCachedStmt, getStageSources, queryScreeningContext, type ScreeningContext } from './reporting-queries';
import { buildScreeningIndex, type ScreeningIndex } from './reporting-screening-index';

export interface SlimExportRecord {
  readonly id: string;
  readonly projectId: string;
  readonly canonicalIntoId: string | null;
  readonly primaryStudyRecordId: string | null;
  readonly dbRecordId: string | null;
  readonly title: string;
  readonly authors: string;
  readonly year: number | null;
  readonly venue: string;
  readonly doi: string | null;
  readonly createdAt: string;
}

export interface ReportingExportSnapshotData {
  readonly projectId: string;
  readonly protocolVersionId?: string;
  readonly searches: SearchEntry[];
  readonly batches: ImportBatch[];
  readonly records: SlimExportRecord[];
  readonly canonicalRecords: SlimExportRecord[];
  readonly recordSources: RecordSource[];
  readonly provMap: ReturnType<typeof computeRecordProvenanceMap>;
  readonly manualDoiIds: ReadonlySet<string>;
  readonly ctx: ScreeningContext;
  readonly idx: ScreeningIndex;
  readonly protocolCriteria: ReadonlyArray<{ code: string; title: string; stage?: string }>;
  readonly stageSources: ReturnType<typeof getStageSources>;
  readonly uncountedProtocolRuns: Array<{ readonly semver: string; readonly runCount: number }>;
  readonly hasMultipleProtocolVersions: boolean;
  readonly hasNoFrozenProtocolVersion: boolean;
}

function loadProtocolRunSummary(
  sqlite: Database.Database | undefined,
  db: DrizzleDb,
  projectId: string,
  protocolVersionId: string | undefined,
  stageSrc: ReturnType<typeof getStageSources>
) {
  let hasMultipleProtocolVersions = false;
  let uncountedProtocolRuns: Array<{ readonly semver: string; readonly runCount: number }> = [];
  if (sqlite) {
    if (protocolVersionId) {
      uncountedProtocolRuns = getCachedStmt(
        sqlite,
        `SELECT COALESCE(pv.semver, r.protocol_version_id) AS semver, COUNT(*) AS runCount
         FROM runs r
         LEFT JOIN protocol_versions pv ON pv.id = r.protocol_version_id AND pv.project_id = r.project_id
         WHERE r.project_id = ? AND r.protocol_version_id IS NOT NULL
           AND r.protocol_version_id != (
             CASE r.stage
               WHEN 'STAGE_1' THEN ?
               WHEN 'STAGE_2' THEN ?
               WHEN 'STAGE_3' THEN ?
               WHEN 'STAGE_4' THEN ?
               ELSE ?
             END
           )
         GROUP BY COALESCE(pv.semver, r.protocol_version_id)`
      ).all(projectId, stageSrc.s1, stageSrc.s2, stageSrc.s3, stageSrc.s4, protocolVersionId) as Array<{ semver: string; runCount: number }>;
    } else {
      const rows = getCachedStmt(sqlite, 'SELECT DISTINCT protocol_version_id AS pvId FROM runs WHERE project_id = ?').all(projectId) as Array<{ pvId: string | null }>;
      hasMultipleProtocolVersions = new Set(rows.map((r) => r.pvId).filter(Boolean)).size > 1;
    }
    return { hasMultipleProtocolVersions, uncountedProtocolRuns };
  }

  const distinctRuns = db.select({ pvId: runsTable.protocolVersionId, stage: runsTable.stage }).from(runsTable).where(eq(runsTable.projectId, projectId)).all();
  const otherPvIds = distinctRuns.filter((r) => {
    if (!protocolVersionId) return Boolean(r.pvId);
    const expected = r.stage === 'STAGE_1' ? stageSrc.s1 : r.stage === 'STAGE_2' ? stageSrc.s2 : r.stage === 'STAGE_3' ? stageSrc.s3 : r.stage === 'STAGE_4' ? stageSrc.s4 : protocolVersionId;
    return Boolean(r.pvId) && r.pvId !== expected;
  }).map((r) => r.pvId as string);
  if (!protocolVersionId) {
    hasMultipleProtocolVersions = new Set(otherPvIds).size > 1;
  } else if (otherPvIds.length > 0) {
    const countsByPv = new Map<string, number>();
    for (const id of otherPvIds) countsByPv.set(id, (countsByPv.get(id) ?? 0) + 1);
    uncountedProtocolRuns = Array.from(countsByPv.entries()).map(([semver, runCount]) => ({ semver, runCount }));
  }
  return { hasMultipleProtocolVersions, uncountedProtocolRuns };
}

function loadProtocolCriteria(
  sqlite: Database.Database | undefined,
  db: DrizzleDb,
  projectId: string,
  protocolVersionId?: string
): { readonly criteria: ReadonlyArray<{ code: string; title: string; stage?: string }>; readonly hasNoFrozenProtocolVersion: boolean } {
  let protoCriteriaJson: string | null = null;
  if (sqlite) {
    if (protocolVersionId) {
      const row = getCachedStmt(sqlite, 'SELECT criteria_json AS criteriaJson FROM protocol_versions WHERE project_id = ? AND id = ?').get(projectId, protocolVersionId) as { criteriaJson: string } | undefined;
      protoCriteriaJson = row?.criteriaJson ?? null;
    }
    if (!protoCriteriaJson) {
      const row = getCachedStmt(sqlite, 'SELECT criteria_json AS criteriaJson FROM protocol_versions WHERE project_id = ? AND status = ? ORDER BY created_at DESC LIMIT 1').get(projectId, 'FROZEN') as { criteriaJson: string } | undefined;
      protoCriteriaJson = row?.criteriaJson ?? null;
    }
  } else {
    let protoRow = null;
    if (protocolVersionId) {
      protoRow = db.select({ criteriaJson: protocolVersionsTable.criteriaJson }).from(protocolVersionsTable).where(and(eq(protocolVersionsTable.projectId, projectId), eq(protocolVersionsTable.id, protocolVersionId))).get();
    }
    if (!protoRow) {
      protoRow = db.select({ criteriaJson: protocolVersionsTable.criteriaJson }).from(protocolVersionsTable).where(and(eq(protocolVersionsTable.projectId, projectId), eq(protocolVersionsTable.status, 'FROZEN'))).orderBy(desc(protocolVersionsTable.createdAt)).limit(1).get();
    }
    protoCriteriaJson = protoRow?.criteriaJson ?? null;
  }
  let criteria: ReadonlyArray<{ code: string; title: string; stage?: string }> = [];
  if (protoCriteriaJson) {
    try { criteria = JSON.parse(protoCriteriaJson); } catch { /* ignore */ }
  }
  return { criteria, hasNoFrozenProtocolVersion: !protoCriteriaJson };
}

export function buildReportingExportSnapshot(
  db: DrizzleDb,
  projectId: string,
  protocolVersionId?: string,
  sqlite?: Database.Database,
  options?: { readonly skipQuoteChecks?: boolean | 'STAGE_2_AND_3' }
): ReportingExportSnapshotData {
  let searches: SearchEntry[];
  let batches: ImportBatch[];
  let records: SlimExportRecord[];
  let recordSources: RecordSource[];
  let manualDoiIds: Set<string>;

  if (sqlite) {
    searches = getCachedStmt(sqlite, 'SELECT id, project_id AS projectId, source_db AS sourceDb, search_arm AS searchArm, prisma_column AS prismaColumn, platform_interface AS platformInterface, search_date AS searchDate, search_string AS searchString, filters, hits_reported AS hitsReported, notes, created_at AS createdAt FROM searches WHERE project_id = ?').all(projectId) as SearchEntry[];
    batches = getCachedStmt(sqlite, 'SELECT id, project_id AS projectId, search_id AS searchId, format, file_name AS fileName, file_sha256 AS fileSha256, rows_in_file AS rowsInFile, rows_invalid AS rowsInvalid, rows_dup_within_file AS rowsDupWithinFile, rows_dup_existing AS rowsDupExisting, rows_inserted AS rowsInserted, automation_removed_count AS automationRemovedCount, automation_removed_reason AS automationRemovedReason, other_removed_count AS otherRemovedCount, other_removed_reason AS otherRemovedReason, notes, is_legacy AS isLegacy, created_at AS createdAt FROM import_batches WHERE project_id = ?').all(projectId) as ImportBatch[];
    records = getCachedStmt(sqlite, 'SELECT id, project_id AS projectId, canonical_into_id AS canonicalIntoId, primary_study_record_id AS primaryStudyRecordId, db_record_id AS dbRecordId, title, authors, year, venue, doi, created_at AS createdAt FROM records WHERE project_id = ? ORDER BY created_at ASC').all(projectId) as SlimExportRecord[];
    recordSources = getCachedStmt(sqlite, 'SELECT id, batch_id AS batchId, record_id AS recordId, status, matched_by AS matchedBy FROM record_sources WHERE project_id = ?').all(projectId) as RecordSource[];
    const doiRows = getCachedStmt(sqlite, "SELECT entity_id AS entityId FROM audit_events WHERE project_id = ? AND event_type = 'RECORD_DOI_EDITED'").all(projectId) as Array<{ entityId: string }>;
    manualDoiIds = new Set(doiRows.map((r) => r.entityId));
  } else {
    searches = db.select().from(searchesTable).where(eq(searchesTable.projectId, projectId)).all() as unknown as SearchEntry[];
    batches = db.select().from(importBatchesTable).where(eq(importBatchesTable.projectId, projectId)).all() as unknown as ImportBatch[];
    records = db.select({
      id: recordsTable.id, projectId: recordsTable.projectId, canonicalIntoId: recordsTable.canonicalIntoId,
      primaryStudyRecordId: recordsTable.primaryStudyRecordId, dbRecordId: recordsTable.dbRecordId,
      title: recordsTable.title, authors: recordsTable.authors, year: recordsTable.year,
      venue: recordsTable.venue, doi: recordsTable.doi, createdAt: recordsTable.createdAt,
    }).from(recordsTable).where(eq(recordsTable.projectId, projectId)).orderBy(asc(recordsTable.createdAt)).all();
    recordSources = db.select({ id: recordSourcesTable.id, batchId: recordSourcesTable.batchId, recordId: recordSourcesTable.recordId, status: recordSourcesTable.status, matchedBy: recordSourcesTable.matchedBy }).from(recordSourcesTable).where(eq(recordSourcesTable.projectId, projectId)).all() as unknown as RecordSource[];
    const doiRows = db.select({ entityId: auditEventsTable.entityId }).from(auditEventsTable).where(and(eq(auditEventsTable.projectId, projectId), eq(auditEventsTable.eventType, 'RECORD_DOI_EDITED'))).all();
    manualDoiIds = new Set(doiRows.map((r) => r.entityId));
  }

  const canonicalRecords = records.filter((r) => r.canonicalIntoId === null);
  const provMap = computeRecordProvenanceMap({ searches, batches, records: records as unknown as CanonicalRecord[], recordSources });
  const ctx = queryScreeningContext(db, projectId, protocolVersionId, sqlite, {
    skipQuoteChecks: options?.skipQuoteChecks ?? 'STAGE_2_AND_3',
  });
  const idx = buildScreeningIndex(ctx);
  const stageSources = getStageSources(sqlite, db, projectId, protocolVersionId);
  const { hasMultipleProtocolVersions, uncountedProtocolRuns } = loadProtocolRunSummary(sqlite, db, projectId, protocolVersionId, stageSources);
  const { criteria: protocolCriteria, hasNoFrozenProtocolVersion } = loadProtocolCriteria(sqlite, db, projectId, protocolVersionId);

  return {
    projectId, protocolVersionId, searches, batches, records, canonicalRecords, recordSources,
    provMap, manualDoiIds, ctx, idx, protocolCriteria, stageSources,
    uncountedProtocolRuns, hasMultipleProtocolVersions, hasNoFrozenProtocolVersion,
  };
}
