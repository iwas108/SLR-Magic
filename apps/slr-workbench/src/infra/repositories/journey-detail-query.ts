import type Database from 'better-sqlite3';
import type { JourneyDetailRawData } from '@/application/ports/journey-ports';
import type { StageResult } from '@/domain/screening/types';
import { getStageSources } from './reporting-stage-sources';

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

export function queryRecordJourneyRawDetail(
  sqlite: Database.Database,
  projectId: string,
  recordId: string,
  protocolVersionId?: string
): JourneyDetailRawData | null {
  const rec = sqlite
    .prepare(
      `SELECT id, title, authors, year, venue, doi, canonical_into_id AS canonicalIntoId,
              primary_study_record_id AS primaryStudyRecordId
       FROM records WHERE project_id = ? AND id = ?`
    )
    .get(projectId, recordId) as {
      id: string; title: string; authors: string; year: number | null;
      venue: string; doi: string | null; canonicalIntoId: string | null; primaryStudyRecordId: string | null;
    } | undefined;
  if (!rec) return null;

  const isBenchmark = Boolean(
    sqlite.prepare(`SELECT 1 FROM record_tags WHERE project_id = ? AND record_id = ? AND tag = 'benchmark' LIMIT 1`).get(projectId, recordId)
  );

  const sources = sqlite
    .prepare(
      `SELECT sr.id AS sourceRowId, ib.file_name AS batchFileName, ib.file_sha256 AS batchFileSha256,
              s.source_db AS sourceDb, s.search_arm AS searchArm, s.prisma_column AS prismaColumn,
              s.search_date AS searchDate, sr.row_index AS rowIndex,
              COALESCE(sr.raw_title, '') AS rawTitle, sr.raw_doi AS rawDoi,
              rs.status, rs.matched_by AS matchedBy
       FROM record_sources rs
       JOIN source_rows sr ON sr.id = rs.source_row_id AND sr.project_id = rs.project_id
       JOIN import_batches ib ON ib.id = rs.batch_id AND ib.project_id = rs.project_id
       JOIN searches s ON s.id = ib.search_id AND s.project_id = ib.project_id
       WHERE rs.project_id = ? AND rs.record_id = ?
       ORDER BY ib.created_at ASC, sr.row_index ASC`
    )
    .all(projectId, recordId) as JourneyDetailRawData['sources'][number][];

  const snowballLinks = sqlite
    .prepare(
      `SELECT id, direction, seed_record_id AS seedRecordId, iteration_id AS iterationId, created_at AS createdAt
       FROM snowball_links WHERE project_id = ? AND found_record_id = ? ORDER BY created_at ASC`
    )
    .all(projectId, recordId) as JourneyDetailRawData['snowballLinks'][number][];

  const snowballDescendants = (
    sqlite
      .prepare(
        `SELECT sl.id, sl.direction, sl.found_record_id AS foundRecordId,
                COALESCE(r.title, '') AS foundTitle, sl.iteration_id AS iterationId, sl.created_at AS createdAt
         FROM snowball_links sl
         LEFT JOIN records r ON r.id = sl.found_record_id AND r.project_id = sl.project_id
         WHERE sl.project_id = ? AND sl.seed_record_id = ?
         ORDER BY sl.created_at ASC`
      )
      .all(projectId, recordId) as Array<{
      id: string; direction: string; foundRecordId: string; foundTitle: string; iterationId: string; createdAt: string;
    }>
  ).map((row) => ({ ...row, foundShortId: row.foundRecordId.slice(-8) }));

  const mergedChildren = (
    sqlite
      .prepare(`SELECT id, title FROM records WHERE project_id = ? AND canonical_into_id = ? ORDER BY created_at ASC`)
      .all(projectId, recordId) as Array<{ id: string; title: string }>
  ).map((r) => ({ id: r.id, shortId: r.id.slice(-8), title: r.title }));

  const companionRecords = (
    sqlite
      .prepare(`SELECT id, title FROM records WHERE project_id = ? AND primary_study_record_id = ? ORDER BY created_at ASC`)
      .all(projectId, recordId) as Array<{ id: string; title: string }>
  ).map((r) => ({ id: r.id, shortId: r.id.slice(-8), title: r.title }));

  const dedupeDecisions = sqlite
    .prepare(
      `SELECT id, action, similarity_score AS similarityScore, actor, reason, created_at AS createdAt
       FROM dedupe_decisions WHERE project_id = ? AND (record_a_id = ? OR record_b_id = ?) ORDER BY created_at ASC`
    )
    .all(projectId, recordId, recordId) as JourneyDetailRawData['dedupeDecisions'][number][];

  const stageSrc = protocolVersionId
    ? getStageSources(sqlite, undefined, projectId, protocolVersionId)
    : null;
  const pvClause = stageSrc
    ? ` AND ((sr.stage = 'STAGE_1' AND r.protocol_version_id = ?) OR (sr.stage = 'STAGE_2' AND r.protocol_version_id = ?) OR (sr.stage = 'STAGE_3' AND r.protocol_version_id = ?) OR (sr.stage NOT IN ('STAGE_1', 'STAGE_2', 'STAGE_3') AND r.protocol_version_id = ?))`
    : '';
  const srParams = stageSrc
    ? [
        projectId,
        recordId,
        stageSrc.s1 || protocolVersionId!,
        stageSrc.s2 || protocolVersionId!,
        stageSrc.s3 || protocolVersionId!,
        protocolVersionId!,
      ]
    : [projectId, recordId];
  const srRows = sqlite
    .prepare(
      `SELECT sr.id, sr.project_id AS projectId, sr.run_id AS runId, sr.llm_call_id AS llmCallId, sr.record_id AS recordId,
              sr.stage, sr.payload_json AS payloadJson, sr.derived_json AS derivedJson,
              sr.decision, sr.primary_code AS primaryCode, sr.all_codes_json AS allCodesJson,
              sr.needs_human AS needsHuman, sr.needs_human_reasons_json AS needsHumanReasonsJson,
              sr.quote_checks_json AS quoteChecksJson,
              sr.outcome_status AS outcomeStatus, sr.error_code AS errorCode,
              sr.qa_band AS qaBand, sr.qa_total AS qaTotal, sr.created_at AS createdAt
       FROM stage_results sr
       JOIN runs r ON r.id = sr.run_id AND r.project_id = sr.project_id
       WHERE sr.project_id = ? AND sr.record_id = ? AND COALESCE(r.run_kind, 'PRODUCTION') NOT IN ('REPEAT_SAMPLE', 'REPEAT')${pvClause}
       ORDER BY sr.created_at ASC, sr.rowid ASC`
    )
    .all(...srParams) as Array<Record<string, unknown>>;

  const stageResults: StageResult[] = srRows.map((r) => ({
    id: String(r.id),
    projectId: String(r.projectId),
    runId: String(r.runId),
    llmCallId: String(r.llmCallId ?? ''),
    recordId: String(r.recordId),
    stage: r.stage as StageResult['stage'],
    payload: safeJsonParse(r.payloadJson as string, {}),
    derived: safeJsonParse(r.derivedJson as string, {}),
    decision: (r.decision as StageResult['decision']) ?? null,
    primaryCode: (r.primaryCode as StageResult['primaryCode']) ?? null,
    allCodes: safeJsonParse(r.allCodesJson as string, []),
    needsHuman: Boolean(r.needsHuman),
    needsHumanReasons: safeJsonParse(r.needsHumanReasonsJson as string, []),
    quoteChecks: safeJsonParse(r.quoteChecksJson as string, []),
    outcomeStatus: (r.outcomeStatus as StageResult['outcomeStatus']) ?? 'ASSESSED',
    errorCode: (r.errorCode as string | null) ?? null,
    qaBand: (r.qaBand as StageResult['qaBand']) ?? null,
    qaTotal: typeof r.qaTotal === 'number' ? r.qaTotal : null,
    createdAt: String(r.createdAt),
  }));

  const runRows = sqlite
    .prepare(
      `SELECT r.id, COALESCE(pv.semver, '') AS protocolSemver, r.model_id AS modelId,
              r.thinking_level AS thinkingLevel, r.prompt_sha256 AS promptSha256, r.created_at AS createdAt
       FROM runs r
       LEFT JOIN protocol_versions pv ON pv.id = r.protocol_version_id AND pv.project_id = r.project_id
       WHERE r.project_id = ?`
    )
    .all(projectId) as Array<{ id: string; protocolSemver: string; modelId: string; thinkingLevel: string; promptSha256: string; createdAt: string }>;
  const stageRunsById = new Map(runRows.map((r) => [r.id, r]));

  const humanDecisions = sqlite
    .prepare(
      `SELECT id, stage, decision, primary_code AS primaryReason, all_codes_json AS allCodesJson,
              qa_scores_json AS qaScoresJson, rationale, qa_band AS qaBand, qa_total AS qaTotal,
              created_at AS createdAt
       FROM human_decisions WHERE project_id = ? AND record_id = ? AND mode = 'STANDARD' ORDER BY created_at ASC, rowid ASC`
    )
    .all(projectId, recordId) as JourneyDetailRawData['humanDecisions'][number][];

  const referenceDecisions = sqlite
    .prepare(
      `SELECT stage, decision, exclusion_code AS exclusionCode, notes
       FROM reference_decisions WHERE project_id = ? AND record_id = ? ORDER BY created_at ASC`
    )
    .all(projectId, recordId) as JourneyDetailRawData['referenceDecisions'][number][];

  const rawFiles = sqlite
    .prepare(
      `SELECT id, file_name AS fileName, file_sha256 AS fileSha256, size_bytes AS sizeBytes,
              page_count AS pageCount, matched_by AS matchedBy
       FROM files WHERE project_id = ? AND record_id = ? AND deleted_at IS NULL ORDER BY created_at ASC`
    )
    .all(projectId, recordId) as Array<{ id: string; fileName: string; fileSha256: string; sizeBytes: number; pageCount: number | null; matchedBy: string }>;

  const files = rawFiles.map((f) => {
    const chk = sqlite.prepare(`SELECT status FROM file_checks WHERE project_id = ? AND file_id = ? ORDER BY checked_at DESC LIMIT 1`).get(projectId, f.id) as { status: string } | undefined;
    const dec = sqlite.prepare(`SELECT action, note FROM file_check_decisions WHERE project_id = ? AND file_id = ? ORDER BY created_at DESC LIMIT 1`).get(projectId, f.id) as { action: string; note: string } | undefined;
    return {
      ...f,
      latestCheckStatus: chk?.status ?? null,
      latestDecision: dec?.action ?? null,
      latestDecisionNote: dec?.note || null,
    };
  });

  const derivatives = sqlite
    .prepare(
      `SELECT id, COALESCE(ladder_rung, method) AS ladderRung, original_sha256 AS sourcePdfSha256,
              derived_sha256 AS derivedPdfSha256, status
       FROM file_derivatives WHERE project_id = ? AND record_id = ? ORDER BY created_at ASC`
    )
    .all(projectId, recordId) as JourneyDetailRawData['derivatives'][number][];

  const retrievalEvents = sqlite
    .prepare(
      `SELECT id, status, source, not_retrieved_reason AS notRetrievedReason, created_at AS createdAt
       FROM retrieval_events WHERE project_id = ? AND record_id = ? ORDER BY created_at ASC`
    )
    .all(projectId, recordId) as JourneyDetailRawData['retrievalEvents'][number][];

  const auditEvents = sqlite
    .prepare(
      `SELECT id, event_type AS eventType, created_at AS createdAt, payload_json AS payloadJson
       FROM audit_events
       WHERE project_id = ?
         AND (entity_id = ? OR entity_id IN (SELECT id FROM coding_records WHERE project_id = ? AND record_id = ?))
       ORDER BY created_at DESC, rowid DESC LIMIT 50`
    )
    .all(projectId, recordId, projectId, recordId) as JourneyDetailRawData['auditEvents'][number][];

  return {
    record: { ...rec, isBenchmark },
    sources,
    snowballLinks,
    snowballDescendants,
    mergedChildren,
    companionRecords,
    dedupeDecisions,
    stageRunsById,
    stageResults,
    humanDecisions,
    referenceDecisions,
    files,
    derivatives,
    retrievalEvents,
    auditEvents,
  };
}
