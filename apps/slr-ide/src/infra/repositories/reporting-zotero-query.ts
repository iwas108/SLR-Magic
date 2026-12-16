import type Database from 'better-sqlite3';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { ZoteroExportRecordRow } from '@/application/ports/reporting-ports';
import { selectActiveFileForRecord } from '@/domain/fulltext/active-file-selection';
import type { StoredFile } from '@/domain/fulltext/fulltext-rules';
import { isFileEligibleForScreening, type FileCheckRecord } from '@/domain/fulltext/pdf-checks';
import { normalizeDoi } from '@/domain/identification/normalizer';
import type { CanonicalRecord } from '@/domain/identification/types';
import type { ZoteroExportScope } from '@/domain/reporting/zotero-bibtex';
import { computeEffectiveScreeningStatus } from '@/domain/screening/effective-status';
import type { DrizzleDb } from '../db/connection';
import { fileChecksTable, recordsTable, recordSourcesTable, sourceRowsTable } from '../db/schema';
import { isFulltextExclusionCandidate, isIncludedStudyCandidate } from './reporting-additional-exports-query';
import { queryScreeningContext } from './reporting-queries';
import { buildScreeningIndex } from './reporting-screening-index';

const SOURCE_ROW_CHUNK_SIZE = 400;

function parseRawRowJson(rawJson: string): Readonly<Record<string, string>> | null {
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (v !== null && v !== undefined) {
        const s = String(v).trim();
        if (s.length > 0) out[k] = s;
      }
    }
    return out;
  } catch {
    return null;
  }
}

function loadRawRowsByCanonicalRecordId(
  db: DrizzleDb,
  projectId: string,
  targetCanonicalIds: ReadonlyArray<string>,
  mergedChildrenByCanonical: ReadonlyMap<string, ReadonlyArray<string>>,
  sqlite?: Database.Database
): Map<string, ReadonlyArray<Readonly<Record<string, string>>>> {
  const result = new Map<string, Array<Readonly<Record<string, string>>>>();
  if (targetCanonicalIds.length === 0) return result;

  const ownerByRecordId = new Map<string, string>();
  const allQueryRecordIds: string[] = [];
  for (const cid of targetCanonicalIds) {
    ownerByRecordId.set(cid, cid);
    allQueryRecordIds.push(cid);
    const children = mergedChildrenByCanonical.get(cid);
    if (children) {
      for (const childId of children) {
        ownerByRecordId.set(childId, cid);
        allQueryRecordIds.push(childId);
      }
    }
  }

  for (let i = 0; i < allQueryRecordIds.length; i += SOURCE_ROW_CHUNK_SIZE) {
    const chunk = allQueryRecordIds.slice(i, i + SOURCE_ROW_CHUNK_SIZE);
    let rows: Array<{ recordId: string | null; rawRowJson: string }>;
    if (sqlite) {
      const placeholders = chunk.map(() => '?').join(',');
      rows = sqlite
        .prepare(
          `SELECT rs.record_id AS recordId, sr.raw_row_json AS rawRowJson
           FROM record_sources rs
           INNER JOIN source_rows sr ON rs.source_row_id = sr.id AND rs.project_id = sr.project_id
           WHERE rs.project_id = ? AND sr.project_id = ? AND rs.record_id IN (${placeholders})
           ORDER BY rs.created_at ASC, sr.id ASC`
        )
        .all(projectId, projectId, ...chunk) as Array<{ recordId: string | null; rawRowJson: string }>;
    } else {
      rows = db
        .select({ recordId: recordSourcesTable.recordId, rawRowJson: sourceRowsTable.rawRowJson })
        .from(recordSourcesTable)
        .innerJoin(
          sourceRowsTable,
          and(eq(recordSourcesTable.sourceRowId, sourceRowsTable.id), eq(sourceRowsTable.projectId, projectId))
        )
        .where(and(eq(recordSourcesTable.projectId, projectId), inArray(recordSourcesTable.recordId, chunk)))
        .orderBy(asc(recordSourcesTable.createdAt), asc(sourceRowsTable.id))
        .all();
    }

    for (const r of rows) {
      if (!r.recordId) continue;
      const canonicalId = ownerByRecordId.get(r.recordId);
      if (!canonicalId) continue;
      const parsed = parseRawRowJson(r.rawRowJson);
      if (!parsed) continue;
      const list = result.get(canonicalId) ?? [];
      list.push(parsed);
      result.set(canonicalId, list);
    }
  }

  return result;
}

function loadLatestFileChecksMap(
  db: DrizzleDb,
  projectId: string,
  sqlite?: Database.Database
): Map<string, FileCheckRecord> {
  const rows: FileCheckRecord[] = sqlite
    ? (sqlite
        .prepare(
          `SELECT id, project_id AS projectId, file_id AS fileId, status, reasons_json AS reasonsJson,
                  title_similarity AS titleSimilarity, matched_rule AS matchedRule, settings_json AS settingsJson,
                  settings_hash AS settingsHash, checked_at AS checkedAt
           FROM file_checks WHERE project_id = ? ORDER BY checked_at ASC, id ASC`
        )
        .all(projectId) as FileCheckRecord[])
    : (db
        .select()
        .from(fileChecksTable)
        .where(eq(fileChecksTable.projectId, projectId))
        .orderBy(asc(fileChecksTable.checkedAt), asc(fileChecksTable.id))
        .all() as unknown as FileCheckRecord[]);

  const map = new Map<string, FileCheckRecord>();
  for (const row of rows) map.set(row.fileId, row);
  return map;
}

function resolveOriginalPdfForRecord(
  recordId: string,
  recFiles: ReadonlyArray<StoredFile>,
  latestCheckByFile: ReadonlyMap<string, FileCheckRecord>,
  decisionsByFile: ReadonlyMap<string, ReadonlyArray<{ readonly action: 'CONFIRM' | 'REPLACE' | 'REJECT' }>>
): { readonly activeFile: StoredFile | null; readonly reason: 'OK' | 'NO_FILE_ATTACHED' | 'NO_ELIGIBLE_FILE' } {
  if (recFiles.length === 0) {
    return { activeFile: null, reason: 'NO_FILE_ATTACHED' };
  }
  let latestEligible: StoredFile | null = null;
  for (const f of recFiles) {
    const decs = decisionsByFile.get(f.id) ?? [];
    const latestDec = decs.length > 0 ? decs[decs.length - 1] : null;
    const check = latestCheckByFile.get(f.id) ?? null;
    if (isFileEligibleForScreening(check, latestDec)) {
      latestEligible = f;
    }
  }
  if (latestEligible) {
    return { activeFile: latestEligible, reason: 'OK' };
  }

  const fallback = selectActiveFileForRecord({
    recordId,
    files: recFiles,
    getFileDecision: (fileId) => {
      const decs = decisionsByFile.get(fileId) ?? [];
      return decs.length > 0 ? decs[decs.length - 1] : null;
    },
  });
  return fallback
    ? { activeFile: fallback, reason: 'OK' }
    : { activeFile: null, reason: 'NO_ELIGIBLE_FILE' };
}

export function queryZoteroExportRecords(
  db: DrizzleDb,
  projectId: string,
  options: { readonly scope: ZoteroExportScope; readonly protocolVersionId?: string },
  sqlite?: Database.Database
): ZoteroExportRecordRow[] {
  const allRecords = db
    .select()
    .from(recordsTable)
    .where(eq(recordsTable.projectId, projectId))
    .all() as unknown as CanonicalRecord[];

  const canonicalRecords: CanonicalRecord[] = [];
  const mergedChildren = new Map<string, string[]>();
  for (const r of allRecords) {
    if (r.canonicalIntoId === null) {
      canonicalRecords.push(r);
    } else {
      const list = mergedChildren.get(r.canonicalIntoId) ?? [];
      list.push(r.id);
      mergedChildren.set(r.canonicalIntoId, list);
    }
  }

  const ctx = queryScreeningContext(db, projectId, options.protocolVersionId, sqlite, { skipQuoteChecks: true });
  const idx = buildScreeningIndex(ctx);
  const EMPTY: never[] = [];

  const matched: Array<{
    readonly rec: CanonicalRecord;
    readonly isIncluded: boolean;
    readonly primaryExclusionCode: string | null;
  }> = [];

  for (const rec of canonicalRecords) {
    const s1 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: idx.s1ResByRec.get(rec.id) ?? EMPTY,
      humanDecisions: idx.s1HumByRec.get(rec.id) ?? EMPTY,
    });
    const s2 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: idx.s2ResByRec.get(rec.id) ?? EMPTY,
      humanDecisions: idx.s2HumByRec.get(rec.id) ?? EMPTY,
    });
    const isIncluded = isIncludedStudyCandidate(s1, s2);
    const isExcluded = options.scope === 'assessed' && isFulltextExclusionCandidate(s1, s2);
    if (!isIncluded && !isExcluded) continue;
    matched.push({
      rec,
      isIncluded,
      primaryExclusionCode: isExcluded ? (s2.effectivePrimaryCode ?? null) : null,
    });
  }

  const rawRowsByRec = loadRawRowsByCanonicalRecordId(
    db,
    projectId,
    matched.map((m) => m.rec.id),
    mergedChildren,
    sqlite
  );
  const includePdfs = options.scope === 'included';
  const latestChecks = includePdfs ? loadLatestFileChecksMap(db, projectId, sqlite) : new Map<string, FileCheckRecord>();

  const rows: ZoteroExportRecordRow[] = matched.map(({ rec, isIncluded, primaryExclusionCode }) => {
    const isCompanion = Boolean(rec.primaryStudyRecordId);
    const resolvedPdf = includePdfs
      ? resolveOriginalPdfForRecord(rec.id, idx.filesByRec.get(rec.id) ?? EMPTY, latestChecks, idx.decisionsByFile)
      : { activeFile: null, reason: 'NO_FILE_ATTACHED' as const };
    const normDoi = normalizeDoi(rec.doiNorm ?? rec.doi);

    return {
      recordId: rec.id,
      shortId: rec.id.slice(-8),
      isIncluded,
      reportRole: isCompanion ? 'COMPANION' : 'PRIMARY',
      primaryStudyRecordId: rec.primaryStudyRecordId ?? null,
      primaryExclusionCode,
      title: rec.title,
      authors: rec.authors || '',
      year: rec.year ?? null,
      venue: rec.venue || '',
      documentType: rec.documentType || '',
      doi: normDoi,
      abstract: rec.abstract || '',
      rawRows: rawRowsByRec.get(rec.id) ?? EMPTY,
      activeFile: resolvedPdf.activeFile,
      fileResolutionReason: resolvedPdf.reason,
    };
  });

  rows.sort((a, b) => {
    if (a.isIncluded !== b.isIncluded) return a.isIncluded ? -1 : 1;
    if (a.reportRole !== b.reportRole) return a.reportRole === 'PRIMARY' ? -1 : 1;
    const ya = a.year ?? -1;
    const yb = b.year ?? -1;
    if (ya !== yb) return yb - ya;
    const tCmp = a.title.localeCompare(b.title);
    return tCmp !== 0 ? tCmp : a.recordId.localeCompare(b.recordId);
  });

  return rows;
}
