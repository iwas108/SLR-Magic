import { and, desc, eq } from 'drizzle-orm';
import type Database from 'better-sqlite3';
import type { CanonicalRecord, ImportBatch, RecordSource, SearchEntry } from '@/domain/identification/types';
import type { EnabledStagesConfig } from '@/domain/project/workflow-config';
import { projectWorkflowConfigKey } from '@/application/use-cases/project-workflow-use-cases';
import type { DrizzleDb } from '../db/connection';
import {
  appSettingsTable,
  importBatchesTable,
  protocolVersionsTable,
  recordsTable,
  recordSourcesTable,
  runsTable,
  searchesTable,
} from '../db/schema';
import type { ReportingExportSnapshotData } from './reporting-export-snapshot';
import { getCachedStmt } from './reporting-queries';

export function loadPrismaRawSources(
  db: DrizzleDb,
  projectId: string,
  sqlite?: Database.Database,
  snapshot?: ReportingExportSnapshotData
): { searches: SearchEntry[]; batches: ImportBatch[]; records: CanonicalRecord[]; sources: RecordSource[] } {
  if (snapshot) {
    return {
      searches: snapshot.searches,
      batches: snapshot.batches,
      records: snapshot.records as unknown as CanonicalRecord[],
      sources: snapshot.recordSources,
    };
  }
  if (sqlite) {
    return {
      searches: getCachedStmt(sqlite, 'SELECT id, project_id AS projectId, source_db AS sourceDb, search_arm AS searchArm, prisma_column AS prismaColumn, platform_interface AS platformInterface, search_date AS searchDate, search_string AS searchString, filters, hits_reported AS hitsReported, created_at AS createdAt FROM searches WHERE project_id = ?').all(projectId) as SearchEntry[],
      batches: getCachedStmt(sqlite, 'SELECT id, project_id AS projectId, search_id AS searchId, format, file_name AS fileName, file_sha256 AS fileSha256, rows_in_file AS rowsInFile, rows_invalid AS rowsInvalid, rows_dup_within_file AS rowsDupWithinFile, rows_dup_existing AS rowsDupExisting, rows_inserted AS rowsInserted, automation_removed_count AS automationRemovedCount, automation_removed_reason AS automationRemovedReason, other_removed_count AS otherRemovedCount, other_removed_reason AS otherRemovedReason, is_legacy AS isLegacy, created_at AS createdAt FROM import_batches WHERE project_id = ?').all(projectId) as ImportBatch[],
      records: getCachedStmt(sqlite, 'SELECT id, canonical_into_id AS canonicalIntoId, primary_study_record_id AS primaryStudyRecordId FROM records WHERE project_id = ?').all(projectId) as CanonicalRecord[],
      sources: getCachedStmt(sqlite, 'SELECT id, batch_id AS batchId, record_id AS recordId, status, matched_by AS matchedBy FROM record_sources WHERE project_id = ?').all(projectId) as RecordSource[],
    };
  }
  return {
    searches: db.select().from(searchesTable).where(eq(searchesTable.projectId, projectId)).all() as unknown as SearchEntry[],
    batches: db.select().from(importBatchesTable).where(eq(importBatchesTable.projectId, projectId)).all() as unknown as ImportBatch[],
    records: db.select({ id: recordsTable.id, canonicalIntoId: recordsTable.canonicalIntoId, primaryStudyRecordId: recordsTable.primaryStudyRecordId }).from(recordsTable).where(eq(recordsTable.projectId, projectId)).all() as unknown as CanonicalRecord[],
    sources: db.select({ id: recordSourcesTable.id, batchId: recordSourcesTable.batchId, recordId: recordSourcesTable.recordId, status: recordSourcesTable.status, matchedBy: recordSourcesTable.matchedBy }).from(recordSourcesTable).where(eq(recordSourcesTable.projectId, projectId)).all() as unknown as RecordSource[],
  };
}

export function loadEnabledStagesConfig(
  db: DrizzleDb,
  projectId: string,
  sqlite?: Database.Database
): EnabledStagesConfig | undefined {
  try {
    const wfKey = projectWorkflowConfigKey(projectId);
    const wfRow = sqlite
      ? (getCachedStmt(sqlite, 'SELECT value_json AS wf FROM app_settings WHERE key = ?').get(wfKey) as { wf?: string | null } | undefined)
      : db.select({ wf: appSettingsTable.valueJson }).from(appSettingsTable).where(eq(appSettingsTable.key, wfKey)).get();
    if (wfRow?.wf) {
      return (JSON.parse(wfRow.wf) as { enabledStages?: EnabledStagesConfig }).enabledStages;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function loadProtocolVersionStatusForPrisma(
  db: DrizzleDb,
  projectId: string,
  stageSrc: { s1: string; s2: string; s3: string; s4: string },
  protocolVersionId?: string,
  sqlite?: Database.Database,
  snapshot?: ReportingExportSnapshotData
): {
  hasMultipleProtocolVersions: boolean;
  uncountedProtocolRuns: Array<{ readonly semver: string; readonly runCount: number }>;
} {
  if (snapshot) {
    return {
      hasMultipleProtocolVersions: snapshot.hasMultipleProtocolVersions,
      uncountedProtocolRuns: snapshot.uncountedProtocolRuns,
    };
  }
  if (sqlite) {
    if (protocolVersionId) {
      const uncountedProtocolRuns = getCachedStmt(
        sqlite,
        `SELECT COALESCE(pv.semver, r.protocol_version_id) AS semver, COUNT(*) AS runCount
         FROM runs r LEFT JOIN protocol_versions pv ON pv.id = r.protocol_version_id AND pv.project_id = r.project_id
         WHERE r.project_id = ? AND r.protocol_version_id IS NOT NULL
           AND r.protocol_version_id != (CASE r.stage WHEN 'STAGE_1' THEN ? WHEN 'STAGE_2' THEN ? WHEN 'STAGE_3' THEN ? WHEN 'STAGE_4' THEN ? ELSE ? END)
         GROUP BY COALESCE(pv.semver, r.protocol_version_id)`
      ).all(projectId, stageSrc.s1, stageSrc.s2, stageSrc.s3, stageSrc.s4, protocolVersionId) as Array<{ semver: string; runCount: number }>;
      return { hasMultipleProtocolVersions: false, uncountedProtocolRuns };
    }
    const rows = getCachedStmt(sqlite, 'SELECT DISTINCT protocol_version_id AS pvId FROM runs WHERE project_id = ?').all(projectId) as Array<{ pvId: string | null }>;
    return { hasMultipleProtocolVersions: new Set(rows.map((r) => r.pvId).filter(Boolean)).size > 1, uncountedProtocolRuns: [] };
  }
  const distinctRuns = db.select({ pvId: runsTable.protocolVersionId, stage: runsTable.stage }).from(runsTable).where(eq(runsTable.projectId, projectId)).all();
  const otherPvIds = distinctRuns.filter((r) => {
    if (!protocolVersionId) return Boolean(r.pvId);
    const expected = r.stage === 'STAGE_1' ? stageSrc.s1 : r.stage === 'STAGE_2' ? stageSrc.s2 : r.stage === 'STAGE_3' ? stageSrc.s3 : r.stage === 'STAGE_4' ? stageSrc.s4 : protocolVersionId;
    return Boolean(r.pvId) && r.pvId !== expected;
  }).map((r) => r.pvId as string);
  if (!protocolVersionId) return { hasMultipleProtocolVersions: new Set(otherPvIds).size > 1, uncountedProtocolRuns: [] };
  const countsByPv = new Map<string, number>();
  for (const id of otherPvIds) countsByPv.set(id, (countsByPv.get(id) ?? 0) + 1);
  return {
    hasMultipleProtocolVersions: false,
    uncountedProtocolRuns: Array.from(countsByPv.entries()).map(([semver, runCount]) => ({ semver, runCount })),
  };
}

export function loadProtocolCriteriaForPrisma(
  db: DrizzleDb,
  projectId: string,
  protocolVersionId?: string,
  sqlite?: Database.Database,
  snapshot?: ReportingExportSnapshotData
): {
  hasNoFrozenProtocolVersion: boolean;
  protocolCriteria: ReadonlyArray<{ code: string; title: string; stage?: string }>;
} {
  if (snapshot) {
    return {
      hasNoFrozenProtocolVersion: snapshot.hasNoFrozenProtocolVersion,
      protocolCriteria: snapshot.protocolCriteria,
    };
  }
  let protoCriteriaJson: string | null = null;
  if (sqlite) {
    if (protocolVersionId) {
      protoCriteriaJson = (getCachedStmt(sqlite, 'SELECT criteria_json AS criteriaJson FROM protocol_versions WHERE project_id = ? AND id = ?').get(projectId, protocolVersionId) as { criteriaJson: string } | undefined)?.criteriaJson ?? null;
    }
    if (!protoCriteriaJson) {
      protoCriteriaJson = (getCachedStmt(sqlite, 'SELECT criteria_json AS criteriaJson FROM protocol_versions WHERE project_id = ? AND status = ? ORDER BY created_at DESC LIMIT 1').get(projectId, 'FROZEN') as { criteriaJson: string } | undefined)?.criteriaJson ?? null;
    }
  } else {
    let protoRow = protocolVersionId
      ? db.select().from(protocolVersionsTable).where(and(eq(protocolVersionsTable.projectId, projectId), eq(protocolVersionsTable.id, protocolVersionId))).get()
      : null;
    if (!protoRow) {
      protoRow = db.select().from(protocolVersionsTable).where(and(eq(protocolVersionsTable.projectId, projectId), eq(protocolVersionsTable.status, 'FROZEN'))).orderBy(desc(protocolVersionsTable.createdAt)).limit(1).get();
    }
    protoCriteriaJson = protoRow?.criteriaJson ?? null;
  }
  let protocolCriteria: ReadonlyArray<{ code: string; title: string; stage?: string }> = [];
  if (protoCriteriaJson) {
    try { protocolCriteria = JSON.parse(protoCriteriaJson); } catch { /* ignore */ }
  }
  return { hasNoFrozenProtocolVersion: !protoCriteriaJson, protocolCriteria };
}

export function buildDatabaseAutomationBreakdown(batches: ReadonlyArray<ImportBatch>, searches: ReadonlyArray<SearchEntry[] extends Array<infer U> ? U : never>) {
  const autoByDb = new Map<string, { total: number; arms: Map<string, number> }>();
  for (const b of batches) {
    if (b.automationRemovedCount > 0) {
      const search = searches.find((s) => s.id === b.searchId);
      if (search && search.prismaColumn === 'DATABASES') {
        const dbName = search.sourceDb ?? 'Other';
        const entry = autoByDb.get(dbName) ?? { total: 0, arms: new Map<string, number>() };
        entry.total += b.automationRemovedCount;
        const arm = search.searchArm ?? 'S1';
        entry.arms.set(arm, (entry.arms.get(arm) ?? 0) + b.automationRemovedCount);
        autoByDb.set(dbName, entry);
      }
    }
  }
  return Array.from(autoByDb.entries()).map(([name, data]) => ({
    name,
    count: data.total,
    armBreakdown: data.arms.size > 1
      ? Array.from(data.arms.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([arm, count]) => `${count.toLocaleString()} ${arm}`).join(' + ')
      : undefined,
  }));
}
