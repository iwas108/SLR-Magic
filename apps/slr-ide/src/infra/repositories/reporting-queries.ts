import { and, asc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';

import type { FileCheckDecisionAction } from '@/domain/fulltext/pdf-checks';
import type {
  FileMatchMethod,
  NotRetrievedReason,
  RetrievalEvent,
  RetrievalSource,
  RetrievalStatus,
  StoredFile,
} from '@/domain/fulltext/fulltext-rules';
import type { HumanDecision, StageResult } from '@/domain/screening/types';
import type Database from 'better-sqlite3';
import type { DrizzleDb } from '../db/connection';
import {
  codingRecordsTable,
  fileCheckDecisionsTable,
  filesTable,
  humanDecisionsTable,
  recordsTable,
  retrievalEventsTable,
  runsTable,
  snowballLinksTable,
  stageResultsTable,
} from '../db/schema';
import {
  mapHumanDecisionRow,
  mapStageResultRow,
} from './screening-mappers';
import { selectCodingOfRecordRows } from '@/domain/coding/queue-filters';
import { getStageSources } from './reporting-stage-sources';

export { queryMethodsLogEntries, queryPdfOptimizationsForMethodsLog } from './reporting-methods-log-query';
export { countEvidenceQuotes, queryEvidenceQuotes } from './reporting-evidence-quotes-query';
export { getStageSources };

const stmtCache = new WeakMap<Database.Database, Map<string, Database.Statement>>();
export function getCachedStmt(sqlite: Database.Database, sql: string): Database.Statement {
  let cache = stmtCache.get(sqlite);
  if (!cache) {
    cache = new Map();
    stmtCache.set(sqlite, cache);
  }
  let stmt = cache.get(sql);
  if (!stmt) {
    stmt = sqlite.prepare(sql);
    cache.set(sql, stmt);
  }
  return stmt;
}

export function queryReplicationCounts(
  db: DrizzleDb,
  projectId: string
): {
  canonicalRecords: number;
  screeningDecisions: number;
  fulltextsAttached: number;
  codedRecords: number;
  snowballLinks: number;
} {
  const canRec = db.select({ count: sql<number>`COUNT(*)` }).from(recordsTable).where(and(eq(recordsTable.projectId, projectId), isNull(recordsTable.canonicalIntoId))).get();
  const stageRows = db
    .select({
      recordId: stageResultsTable.recordId,
      runId: stageResultsTable.runId,
      outcomeStatus: stageResultsTable.outcomeStatus,
    })
    .from(stageResultsTable)
    .where(eq(stageResultsTable.projectId, projectId))
    .orderBy(asc(stageResultsTable.createdAt), sql`${stageResultsTable}.rowid ASC`)
    .all();
  const latestStageByRecRun = new Map<string, string | null>();
  for (const r of stageRows) {
    latestStageByRecRun.set(`${r.recordId}::${r.runId}`, r.outcomeStatus);
  }
  let assessedStageCount = 0;
  for (const status of latestStageByRecRun.values()) {
    if (status !== 'NOT_ASSESSED') assessedStageCount += 1;
  }
  const humanDec = db.select({ count: sql<number>`COUNT(*)` }).from(humanDecisionsTable).where(eq(humanDecisionsTable.projectId, projectId)).get();
  const files = db.select({ count: sql<number>`COUNT(*)` }).from(filesTable).where(and(eq(filesTable.projectId, projectId), isNull(filesTable.deletedAt))).get();
  const coded = db
    .select({ count: sql<number>`COUNT(DISTINCT ${codingRecordsTable.recordId})` })
    .from(codingRecordsTable)
    .where(and(eq(codingRecordsTable.projectId, projectId), isNull(codingRecordsTable.supersededBy), inArray(codingRecordsTable.status, ['VALID', 'VALID_WITH_FLAGS']), or(isNull(codingRecordsTable.codingRole), ne(codingRecordsTable.codingRole, 'BLIND_CORE_CHECK'))))
    .get();
  const links = db.select({ count: sql<number>`COUNT(*)` }).from(snowballLinksTable).where(eq(snowballLinksTable.projectId, projectId)).get();

  return {
    canonicalRecords: canRec?.count ?? 0,
    screeningDecisions: assessedStageCount + (humanDec?.count ?? 0),
    fulltextsAttached: files?.count ?? 0,
    codedRecords: coded?.count ?? 0,
    snowballLinks: links?.count ?? 0,
  };
}

type RawStageSqliteRow = {
  id: string; projectId: string; runId: string; recordId: string; stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
  decision: 'INCLUDE' | 'EXCLUDE' | null; primaryCode: StageResult['primaryCode']; allCodesJson: string | null;
  qaTotal: number | null; qaBand: StageResult['qaBand']; needsHuman: number; quoteChecksJson: string | null;
  outcomeStatus: 'ASSESSED' | 'NOT_ASSESSED' | null; errorCode: string | null; createdAt: string;
};
type RawHumanSqliteRow = {
  id: string; projectId: string; recordId: string; stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
  mode: HumanDecision['mode']; sampleId: string | null; decision: 'INCLUDE' | 'EXCLUDE';
  primaryCode: HumanDecision['primaryCode']; allCodesJson: string | null; qaScoresJson: string | null;
  qaTotal: number | null; qaBand: HumanDecision['qaBand']; rationale: string | null;
  protocolVersionId: string | null; createdAt: string;
};
type RawRetrievalEventSqliteRow = {
  id: string; projectId: string; recordId: string; status: RetrievalStatus; source: RetrievalSource;
  notRetrievedReason: NotRetrievedReason | null; fileId: string | null; detailJson: string | null; createdAt: string;
};
type RawCodedSqliteRow = { id: string; recordId: string; protocolVersionId: string | null; coderType: string; status: string; createdAt: string; derivedJson: string | null };
export type FileDecisionContextRow = {
  id: string; projectId: string; fileId: string; action: FileCheckDecisionAction;
  note: string | null; actor: string; createdAt: string;
};

function queryScreeningContextSqlite(
  sqlite: Database.Database,
  db: DrizzleDb,
  projectId: string,
  protocolVersionId?: string,
  options?: { readonly skipQuoteChecks?: boolean | 'STAGE_2_AND_3' }
) {
  let stageRows: RawStageSqliteRow[];
  const src = protocolVersionId ? getStageSources(sqlite, db, projectId, protocolVersionId) : null;
  const qcSelect =
    options?.skipQuoteChecks === true
      ? `'' AS quoteChecksJson`
      : options?.skipQuoteChecks === 'STAGE_2_AND_3'
        ? `CASE WHEN sr.stage = 'STAGE_1' THEN sr.quote_checks_json ELSE '' END AS quoteChecksJson`
        : `sr.quote_checks_json AS quoteChecksJson`;
  if (protocolVersionId && src) {
    const stageSql = `SELECT sr.id, sr.project_id AS projectId, sr.run_id AS runId, sr.record_id AS recordId, sr.stage, sr.decision, sr.primary_code AS primaryCode, sr.all_codes_json AS allCodesJson, sr.qa_total AS qaTotal, sr.qa_band AS qaBand, sr.needs_human AS needsHuman, ${qcSelect}, sr.outcome_status AS outcomeStatus, sr.error_code AS errorCode, sr.created_at AS createdAt FROM stage_results sr INNER JOIN runs r ON sr.run_id = r.id WHERE sr.project_id = ? AND sr.stage IN ('STAGE_1', 'STAGE_2', 'STAGE_3') AND r.protocol_version_id = (CASE sr.stage WHEN 'STAGE_1' THEN ? WHEN 'STAGE_2' THEN ? WHEN 'STAGE_3' THEN ? ELSE ? END) AND r.run_kind NOT IN ('REPEAT_SAMPLE', 'REPEAT') ORDER BY sr.created_at ASC, sr.rowid ASC`;
    stageRows = getCachedStmt(sqlite, stageSql).all(projectId, src.s1, src.s2, src.s3, protocolVersionId) as RawStageSqliteRow[];
  } else {
    const stageSql = `SELECT sr.id, sr.project_id AS projectId, sr.run_id AS runId, sr.record_id AS recordId, sr.stage, sr.decision, sr.primary_code AS primaryCode, sr.all_codes_json AS allCodesJson, sr.qa_total AS qaTotal, sr.qa_band AS qaBand, sr.needs_human AS needsHuman, ${qcSelect}, sr.outcome_status AS outcomeStatus, sr.error_code AS errorCode, sr.created_at AS createdAt FROM stage_results sr INNER JOIN runs r ON sr.run_id = r.id WHERE sr.project_id = ? AND sr.stage IN ('STAGE_1', 'STAGE_2', 'STAGE_3') AND r.run_kind NOT IN ('REPEAT_SAMPLE', 'REPEAT') ORDER BY sr.created_at ASC, sr.rowid ASC`;
    stageRows = getCachedStmt(sqlite, stageSql).all(projectId) as RawStageSqliteRow[];
  }
  const latestByRecStage = new Map<string, RawStageSqliteRow>();
  for (const r of stageRows) {
    latestByRecStage.set(`${r.recordId}::${r.stage}`, r);
  }
  const s1Res: StageResult[] = [];
  const s2Res: StageResult[] = [];
  const s3Res: StageResult[] = [];
  for (const r of latestByRecStage.values()) {
    const isNotAssessed = r.outcomeStatus === 'NOT_ASSESSED';
    const mapped: StageResult = {
      id: r.id, projectId: r.projectId, runId: r.runId, llmCallId: '', recordId: r.recordId, stage: r.stage,
      payload: {} as unknown as StageResult['payload'], derived: {} as unknown as StageResult['derived'],
      decision: isNotAssessed ? null : r.decision, primaryCode: isNotAssessed ? null : r.primaryCode,
      allCodes: isNotAssessed ? [] : (r.allCodesJson ? JSON.parse(r.allCodesJson) : []),
      qaTotal: isNotAssessed ? null : r.qaTotal, qaBand: isNotAssessed ? null : r.qaBand,
      needsHuman: isNotAssessed ? true : r.needsHuman === 1, needsHumanReasons: [], quoteChecks: options?.skipQuoteChecks !== true && r.quoteChecksJson ? JSON.parse(r.quoteChecksJson) : [],
      outcomeStatus: isNotAssessed ? 'NOT_ASSESSED' : 'ASSESSED', errorCode: r.errorCode ?? null, createdAt: r.createdAt,
    };
    if (r.stage === 'STAGE_1') s1Res.push(mapped);
    else if (r.stage === 'STAGE_2') s2Res.push(mapped);
    else if (r.stage === 'STAGE_3') s3Res.push(mapped);
  }
  const humSql = `SELECT id, project_id AS projectId, record_id AS recordId, stage, mode, sample_id AS sampleId, decision, primary_code AS primaryCode, all_codes_json AS allCodesJson, qa_scores_json AS qaScoresJson, qa_total AS qaTotal, qa_band AS qaBand, rationale, protocol_version_id AS protocolVersionId, created_at AS createdAt FROM human_decisions WHERE project_id = ? AND stage IN ('STAGE_1', 'STAGE_2', 'STAGE_3') AND mode = 'STANDARD' ORDER BY created_at ASC, rowid ASC`;
  const humRows = getCachedStmt(sqlite, humSql).all(projectId) as RawHumanSqliteRow[];
  const s1Hum: HumanDecision[] = [];
  const s2Hum: HumanDecision[] = [];
  const s3Hum: HumanDecision[] = [];
  for (const h of humRows) {
    const mapped: HumanDecision = {
      id: h.id, projectId: h.projectId, recordId: h.recordId, stage: h.stage, mode: h.mode,
      sampleId: h.sampleId, decision: h.decision, primaryCode: h.primaryCode,
      allCodes: h.allCodesJson ? JSON.parse(h.allCodesJson) : [],
      qaScoresJson: h.qaScoresJson, qaTotal: h.qaTotal, qaBand: h.qaBand,
      rationale: h.rationale ?? '', protocolVersionId: h.protocolVersionId, createdAt: h.createdAt,
    };
    if (h.stage === 'STAGE_1') s1Hum.push(mapped);
    else if (h.stage === 'STAGE_2') s2Hum.push(mapped);
    else if (h.stage === 'STAGE_3') s3Hum.push(mapped);
  }
  const files = getCachedStmt(sqlite, `SELECT id, project_id AS projectId, record_id AS recordId, relative_path AS relativePath, file_name AS fileName, file_sha256 AS fileSha256, size_bytes AS sizeBytes, page_count AS pageCount, matched_by AS matchedBy, created_at AS createdAt, deleted_at AS deletedAt FROM files WHERE project_id = ? AND deleted_at IS NULL ORDER BY created_at ASC`).all(projectId) as StoredFile[];
  const events: RetrievalEvent[] = (getCachedStmt(sqlite, `SELECT id, project_id AS projectId, record_id AS recordId, status, source, not_retrieved_reason AS notRetrievedReason, file_id AS fileId, detail_json AS detailJson, created_at AS createdAt FROM retrieval_events WHERE project_id = ? ORDER BY created_at ASC`).all(projectId) as RawRetrievalEventSqliteRow[])
    .map((e) => ({ ...e, detailJson: e.detailJson ?? '', notRetrievedReason: e.notRetrievedReason ?? null }));
  const rawCoded = getCachedStmt(sqlite, `SELECT id, record_id AS recordId, protocol_version_id AS protocolVersionId, coder_type AS coderType, coding_role AS codingRole, status, created_at AS createdAt, derived_json AS derivedJson FROM coding_records WHERE project_id = ? AND superseded_by IS NULL AND status IN ('VALID', 'VALID_WITH_FLAGS') AND COALESCE(coding_role, 'FULL_REVIEW') != 'BLIND_CORE_CHECK'`).all(projectId) as RawCodedSqliteRow[];
  const coded = Array.from(selectCodingOfRecordRows(rawCoded, (src?.s4 || protocolVersionId) ?? null).values());
  const fileDecisions = getCachedStmt(sqlite, `SELECT id, project_id AS projectId, file_id AS fileId, action, note, actor, created_at AS createdAt FROM file_check_decisions WHERE project_id = ? ORDER BY created_at ASC, id ASC`).all(projectId) as FileDecisionContextRow[];
  return assembleScreeningContext(s1Res, s2Res, s3Res, s1Hum, s2Hum, s3Hum, files, events, coded, fileDecisions);
}

function assembleScreeningContext(
  s1Res: StageResult[], s2Res: StageResult[], s3Res: StageResult[],
  s1Hum: HumanDecision[], s2Hum: HumanDecision[], s3Hum: HumanDecision[],
  files: StoredFile[],
  events: RetrievalEvent[],
  coded: ReadonlyArray<{ recordId: string; derivedJson: string | null }>,
  fileDecisions: FileDecisionContextRow[]
) {
  let latencyR = 0;
  let latencyM = 0;
  let latencyN = 0;
  for (const row of coded) {
    try {
      const derived = (typeof row.derivedJson === 'string' ? JSON.parse(row.derivedJson) : row.derivedJson) as { status_LATENCY?: string } | null;
      if (derived?.status_LATENCY === 'R') latencyR++;
      else if (derived?.status_LATENCY === 'M') latencyM++;
      else latencyN++;
    } catch { latencyN++; }
  }
  return {
    s1Res, s1Hum, s2Res, s2Hum, s3Res, s3Hum,
    files, events, fileDecisions,
    codedRows: coded,
    codedRecordIds: new Set(coded.map((c) => c.recordId)),
    rmnLatencyCounts: { R: latencyR, M: latencyM, N: latencyN },
  };
}

function queryScreeningContextDrizzle(db: DrizzleDb, projectId: string, protocolVersionId?: string) {
  const src = getStageSources(undefined, db, projectId, protocolVersionId);
  const rawRows = db.select({ sr: stageResultsTable, stage: stageResultsTable.stage, pvId: runsTable.protocolVersionId }).from(stageResultsTable)
    .innerJoin(runsTable, eq(stageResultsTable.runId, runsTable.id))
    .where(and(eq(stageResultsTable.projectId, projectId), inArray(stageResultsTable.stage, ['STAGE_1', 'STAGE_2', 'STAGE_3']),
      ne(runsTable.runKind, 'REPEAT_SAMPLE'), ne(runsTable.runKind, 'REPEAT')))
    .orderBy(asc(stageResultsTable.createdAt), sql`${stageResultsTable}.rowid ASC`)
    .all();
  const stageRows = rawRows.filter((r) => {
    if (!protocolVersionId) return true;
    if (r.stage === 'STAGE_1') return r.pvId === src.s1;
    if (r.stage === 'STAGE_2') return r.pvId === src.s2;
    if (r.stage === 'STAGE_3') return r.pvId === src.s3;
    return r.pvId === protocolVersionId;
  });
  const latestByRecStage = new Map<string, (typeof stageRows)[number]>();
  for (const r of stageRows) {
    latestByRecStage.set(`${r.sr.recordId}::${r.stage}`, r);
  }
  const s1Res: StageResult[] = [];
  const s2Res: StageResult[] = [];
  const s3Res: StageResult[] = [];
  for (const r of latestByRecStage.values()) {
    const mapped = mapStageResultRow(r.sr);
    if (r.stage === 'STAGE_1') s1Res.push(mapped);
    else if (r.stage === 'STAGE_2') s2Res.push(mapped);
    else if (r.stage === 'STAGE_3') s3Res.push(mapped);
  }
  const allHum = db.select().from(humanDecisionsTable).where(and(eq(humanDecisionsTable.projectId, projectId),
    inArray(humanDecisionsTable.stage, ['STAGE_1', 'STAGE_2', 'STAGE_3']), eq(humanDecisionsTable.mode, 'STANDARD')))
    .orderBy(asc(humanDecisionsTable.createdAt), sql`${humanDecisionsTable}.rowid ASC`).all();
  const s1Hum: HumanDecision[] = [];
  const s2Hum: HumanDecision[] = [];
  const s3Hum: HumanDecision[] = [];
  for (const h of allHum) {
    const mapped = mapHumanDecisionRow(h);
    if (h.stage === 'STAGE_1') s1Hum.push(mapped);
    else if (h.stage === 'STAGE_2') s2Hum.push(mapped);
    else if (h.stage === 'STAGE_3') s3Hum.push(mapped);
  }
  const files = (db.select().from(filesTable).where(and(eq(filesTable.projectId, projectId), isNull(filesTable.deletedAt))).orderBy(asc(filesTable.createdAt)).all() as Array<typeof filesTable.$inferSelect>)
    .map((row) => ({ id: row.id, projectId: row.projectId, recordId: row.recordId, relativePath: row.relativePath, fileName: row.fileName, fileSha256: row.fileSha256, sizeBytes: row.sizeBytes, pageCount: row.pageCount, matchedBy: row.matchedBy as FileMatchMethod, createdAt: row.createdAt, deletedAt: row.deletedAt }));
  const events: RetrievalEvent[] = (db.select().from(retrievalEventsTable).where(eq(retrievalEventsTable.projectId, projectId)).orderBy(asc(retrievalEventsTable.createdAt)).all() as Array<typeof retrievalEventsTable.$inferSelect>)
    .map((row) => ({ id: row.id, projectId: row.projectId, recordId: row.recordId, status: row.status as RetrievalStatus, source: row.source as RetrievalSource, notRetrievedReason: (row.notRetrievedReason as NotRetrievedReason | null) ?? null, fileId: row.fileId, detailJson: row.detailJson, createdAt: row.createdAt }));
  const rawCoded = db.select().from(codingRecordsTable).where(and(eq(codingRecordsTable.projectId, projectId), isNull(codingRecordsTable.supersededBy), inArray(codingRecordsTable.status, ['VALID', 'VALID_WITH_FLAGS']), or(isNull(codingRecordsTable.codingRole), ne(codingRecordsTable.codingRole, 'BLIND_CORE_CHECK')))).all();
  const coded = Array.from(selectCodingOfRecordRows(rawCoded, (src.s4 || protocolVersionId) ?? null).values());
  const fileDecisions = db.select().from(fileCheckDecisionsTable).where(eq(fileCheckDecisionsTable.projectId, projectId)).orderBy(asc(fileCheckDecisionsTable.createdAt), asc(fileCheckDecisionsTable.id)).all()
    .map((row) => ({ id: row.id, projectId: row.projectId, fileId: row.fileId, action: row.action as FileCheckDecisionAction, note: row.note, actor: row.actor, createdAt: row.createdAt }));
  return assembleScreeningContext(s1Res, s2Res, s3Res, s1Hum, s2Hum, s3Hum, files, events, coded, fileDecisions);
}

export function queryScreeningContext(
  db: DrizzleDb,
  projectId: string,
  protocolVersionId?: string,
  sqlite?: Database.Database,
  options?: { readonly skipQuoteChecks?: boolean | 'STAGE_2_AND_3' }
) {
  if (sqlite) return queryScreeningContextSqlite(sqlite, db, projectId, protocolVersionId, options);
  return queryScreeningContextDrizzle(db, projectId, protocolVersionId);
}

export type ScreeningContext = ReturnType<typeof queryScreeningContext>;
