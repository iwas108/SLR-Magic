import type Database from 'better-sqlite3';
import type { JourneyDetailRawData } from '@/application/ports/journey-ports';
import type { StageResult } from '@/domain/screening/types';
import { getStageSources } from './reporting-stage-sources';

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

function pushTo<T>(map: Map<string, T[]>, key: string, val: T): void {
  const arr = map.get(key);
  if (arr) arr.push(val);
  else map.set(key, [val]);
}

export function queryRecordJourneyRawDetailsBulk(
  sqlite: Database.Database,
  projectId: string,
  recordIds: readonly string[],
  protocolVersionId?: string
): ReadonlyMap<string, JourneyDetailRawData> {
  const result = new Map<string, JourneyDetailRawData>();
  if (recordIds.length === 0) return result;
  const targetSet = new Set(recordIds);

  const recs = sqlite
    .prepare(
      `SELECT id, title, authors, year, venue, doi, canonical_into_id AS canonicalIntoId,
              primary_study_record_id AS primaryStudyRecordId
       FROM records WHERE project_id = ? ORDER BY created_at ASC`
    )
    .all(projectId) as Array<{
    id: string; title: string; authors: string; year: number | null;
    venue: string; doi: string | null; canonicalIntoId: string | null; primaryStudyRecordId: string | null;
  }>;

  const mergedByParent = new Map<string, Array<{ id: string; shortId: string; title: string }>>();
  const compByPrimary = new Map<string, Array<{ id: string; shortId: string; title: string }>>();
  for (const r of recs) {
    if (r.canonicalIntoId) {
      pushTo(mergedByParent, r.canonicalIntoId, { id: r.id, shortId: r.id.slice(-8), title: r.title });
    }
    if (r.primaryStudyRecordId) {
      pushTo(compByPrimary, r.primaryStudyRecordId, { id: r.id, shortId: r.id.slice(-8), title: r.title });
    }
  }

  const benchmarkSet = new Set(
    (sqlite
      .prepare(`SELECT record_id AS recordId FROM record_tags WHERE project_id = ? AND tag = 'benchmark'`)
      .all(projectId) as Array<{ recordId: string }>).map((r) => r.recordId)
  );

  const srcByRec = new Map<string, JourneyDetailRawData['sources'][number][]>();
  const srcRows = sqlite
    .prepare(
      `SELECT rs.record_id AS recordId, sr.id AS sourceRowId, ib.file_name AS batchFileName, ib.file_sha256 AS batchFileSha256,
              s.source_db AS sourceDb, s.search_arm AS searchArm, s.prisma_column AS prismaColumn,
              s.search_date AS searchDate, sr.row_index AS rowIndex,
              COALESCE(sr.raw_title, '') AS rawTitle, sr.raw_doi AS rawDoi,
              rs.status, rs.matched_by AS matchedBy
       FROM record_sources rs
       JOIN source_rows sr ON sr.id = rs.source_row_id AND sr.project_id = rs.project_id
       JOIN import_batches ib ON ib.id = rs.batch_id AND ib.project_id = rs.project_id
       JOIN searches s ON s.id = ib.search_id AND s.project_id = rs.project_id
       WHERE rs.project_id = ?
       ORDER BY ib.created_at ASC, sr.row_index ASC`
    )
    .all(projectId) as Array<JourneyDetailRawData['sources'][number] & { recordId: string }>;
  for (const row of srcRows) {
    if (!targetSet.has(row.recordId)) continue;
    const { recordId: rid, ...rest } = row;
    pushTo(srcByRec, rid, rest);
  }

  const recTitleById = new Map(recs.map((r) => [r.id, r.title]));
  const snowByRec = new Map<string, JourneyDetailRawData['snowballLinks'][number][]>();
  const snowDescByRec = new Map<string, NonNullable<JourneyDetailRawData['snowballDescendants']>[number][]>();
  const snowRows = sqlite
    .prepare(
      `SELECT found_record_id AS foundRecordId, id, direction, seed_record_id AS seedRecordId,
              iteration_id AS iterationId, created_at AS createdAt
       FROM snowball_links WHERE project_id = ? ORDER BY created_at ASC`
    )
    .all(projectId) as Array<JourneyDetailRawData['snowballLinks'][number] & { foundRecordId: string }>;
  for (const row of snowRows) {
    if (targetSet.has(row.foundRecordId)) {
      const { foundRecordId, ...rest } = row;
      pushTo(snowByRec, foundRecordId, rest);
    }
    if (targetSet.has(row.seedRecordId)) {
      pushTo(snowDescByRec, row.seedRecordId, {
        id: row.id,
        direction: row.direction,
        foundRecordId: row.foundRecordId,
        foundShortId: row.foundRecordId.slice(-8),
        foundTitle: recTitleById.get(row.foundRecordId) ?? '',
        iterationId: row.iterationId,
        createdAt: row.createdAt,
      });
    }
  }

  const dedupeByRec = new Map<string, JourneyDetailRawData['dedupeDecisions'][number][]>();
  const dedupeRows = sqlite
    .prepare(
      `SELECT id, record_a_id AS recordAId, record_b_id AS recordBId, action,
              similarity_score AS similarityScore, actor, reason, created_at AS createdAt
       FROM dedupe_decisions WHERE project_id = ? ORDER BY created_at ASC`
    )
    .all(projectId) as Array<JourneyDetailRawData['dedupeDecisions'][number] & { recordAId: string; recordBId: string }>;
  for (const row of dedupeRows) {
    const item = {
      id: row.id, action: row.action, similarityScore: row.similarityScore,
      actor: row.actor, reason: row.reason, createdAt: row.createdAt,
    };
    if (targetSet.has(row.recordAId)) pushTo(dedupeByRec, row.recordAId, item);
    if (row.recordBId !== row.recordAId && targetSet.has(row.recordBId)) pushTo(dedupeByRec, row.recordBId, item);
  }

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

  const stageSrc = protocolVersionId ? getStageSources(sqlite, undefined, projectId, protocolVersionId) : null;
  const pvClause = stageSrc
    ? ` AND ((sr.stage = 'STAGE_1' AND r.protocol_version_id = ?) OR (sr.stage = 'STAGE_2' AND r.protocol_version_id = ?) OR (sr.stage = 'STAGE_3' AND r.protocol_version_id = ?) OR (sr.stage NOT IN ('STAGE_1', 'STAGE_2', 'STAGE_3') AND r.protocol_version_id = ?))`
    : '';
  const srParams = stageSrc
    ? [projectId, stageSrc.s1 || protocolVersionId!, stageSrc.s2 || protocolVersionId!, stageSrc.s3 || protocolVersionId!, protocolVersionId!]
    : [projectId];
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
       WHERE sr.project_id = ? AND COALESCE(r.run_kind, 'PRODUCTION') NOT IN ('REPEAT_SAMPLE', 'REPEAT')${pvClause}
       ORDER BY sr.created_at ASC, sr.rowid ASC`
    )
    .all(...srParams) as Array<Record<string, unknown>>;
  const srByRec = new Map<string, StageResult[]>();
  for (const r of srRows) {
    const rid = String(r.recordId);
    if (!targetSet.has(rid)) continue;
    pushTo(srByRec, rid, {
      id: String(r.id), projectId: String(r.projectId), runId: String(r.runId), llmCallId: String(r.llmCallId ?? ''),
      recordId: rid, stage: r.stage as StageResult['stage'],
      payload: safeJsonParse(r.payloadJson as string, {}), derived: safeJsonParse(r.derivedJson as string, {}),
      decision: (r.decision as StageResult['decision']) ?? null, primaryCode: (r.primaryCode as StageResult['primaryCode']) ?? null,
      allCodes: safeJsonParse(r.allCodesJson as string, []), needsHuman: Boolean(r.needsHuman),
      needsHumanReasons: safeJsonParse(r.needsHumanReasonsJson as string, []), quoteChecks: safeJsonParse(r.quoteChecksJson as string, []),
      outcomeStatus: (r.outcomeStatus as StageResult['outcomeStatus']) ?? 'ASSESSED',
      errorCode: (r.errorCode as string | null) ?? null, qaBand: (r.qaBand as StageResult['qaBand']) ?? null,
      qaTotal: typeof r.qaTotal === 'number' ? r.qaTotal : null, createdAt: String(r.createdAt),
    });
  }

  const humByRec = new Map<string, JourneyDetailRawData['humanDecisions'][number][]>();
  const humRows = sqlite
    .prepare(
      `SELECT record_id AS recordId, id, stage, decision, primary_code AS primaryReason, all_codes_json AS allCodesJson,
              qa_scores_json AS qaScoresJson, rationale, qa_band AS qaBand, qa_total AS qaTotal, created_at AS createdAt
       FROM human_decisions WHERE project_id = ? AND mode = 'STANDARD' ORDER BY created_at ASC, rowid ASC`
    )
    .all(projectId) as Array<JourneyDetailRawData['humanDecisions'][number] & { recordId: string }>;
  for (const h of humRows) {
    if (!targetSet.has(h.recordId)) continue;
    const { recordId: rid, ...rest } = h;
    pushTo(humByRec, rid, rest);
  }

  const refByRec = new Map<string, JourneyDetailRawData['referenceDecisions'][number][]>();
  const refRows = sqlite
    .prepare(`SELECT record_id AS recordId, stage, decision, exclusion_code AS exclusionCode, notes FROM reference_decisions WHERE project_id = ? ORDER BY created_at ASC`)
    .all(projectId) as Array<JourneyDetailRawData['referenceDecisions'][number] & { recordId: string }>;
  for (const r of refRows) {
    if (!targetSet.has(r.recordId)) continue;
    const { recordId: rid, ...rest } = r;
    pushTo(refByRec, rid, rest);
  }

  const chkByFile = new Map<string, string>();
  const chkRows = sqlite.prepare(`SELECT file_id AS fileId, status FROM file_checks WHERE project_id = ? ORDER BY checked_at ASC`).all(projectId) as Array<{ fileId: string; status: string }>;
  for (const c of chkRows) chkByFile.set(c.fileId, c.status);

  const decByFile = new Map<string, { action: string; note: string }>();
  const decRows = sqlite.prepare(`SELECT file_id AS fileId, action, note FROM file_check_decisions WHERE project_id = ? ORDER BY created_at ASC`).all(projectId) as Array<{ fileId: string; action: string; note: string }>;
  for (const d of decRows) decByFile.set(d.fileId, { action: d.action, note: d.note });

  const filesByRec = new Map<string, JourneyDetailRawData['files'][number][]>();
  const rawFiles = sqlite
    .prepare(`SELECT record_id AS recordId, id, file_name AS fileName, file_sha256 AS fileSha256, size_bytes AS sizeBytes, page_count AS pageCount, matched_by AS matchedBy FROM files WHERE project_id = ? AND deleted_at IS NULL ORDER BY created_at ASC`)
    .all(projectId) as Array<{ recordId: string; id: string; fileName: string; fileSha256: string; sizeBytes: number; pageCount: number | null; matchedBy: string }>;
  for (const f of rawFiles) {
    if (!targetSet.has(f.recordId)) continue;
    const dec = decByFile.get(f.id);
    pushTo(filesByRec, f.recordId, {
      id: f.id, fileName: f.fileName, fileSha256: f.fileSha256, sizeBytes: f.sizeBytes,
      pageCount: f.pageCount, matchedBy: f.matchedBy,
      latestCheckStatus: chkByFile.get(f.id) ?? null,
      latestDecision: dec?.action ?? null,
      latestDecisionNote: dec?.note || null,
    });
  }

  const derivByRec = new Map<string, JourneyDetailRawData['derivatives'][number][]>();
  const derivRows = sqlite
    .prepare(`SELECT record_id AS recordId, id, COALESCE(ladder_rung, method) AS ladderRung, original_sha256 AS sourcePdfSha256, derived_sha256 AS derivedPdfSha256, status FROM file_derivatives WHERE project_id = ? ORDER BY created_at ASC`)
    .all(projectId) as Array<JourneyDetailRawData['derivatives'][number] & { recordId: string }>;
  for (const d of derivRows) {
    if (!targetSet.has(d.recordId)) continue;
    const { recordId: rid, ...rest } = d;
    pushTo(derivByRec, rid, rest);
  }

  const retByRec = new Map<string, JourneyDetailRawData['retrievalEvents'][number][]>();
  const retRows = sqlite
    .prepare(`SELECT record_id AS recordId, id, status, source, not_retrieved_reason AS notRetrievedReason, created_at AS createdAt FROM retrieval_events WHERE project_id = ? ORDER BY created_at ASC`)
    .all(projectId) as Array<JourneyDetailRawData['retrievalEvents'][number] & { recordId: string }>;
  for (const e of retRows) {
    if (!targetSet.has(e.recordId)) continue;
    const { recordId: rid, ...rest } = e;
    pushTo(retByRec, rid, rest);
  }

  const codingIdToRecId = new Map<string, string>();
  const codingRecRows = sqlite
    .prepare(`SELECT id, record_id AS recordId FROM coding_records WHERE project_id = ?`)
    .all(projectId) as Array<{ id: string; recordId: string }>;
  for (const cr of codingRecRows) codingIdToRecId.set(cr.id, cr.recordId);

  const auditByRec = new Map<string, JourneyDetailRawData['auditEvents'][number][]>();
  const auditRows = sqlite
    .prepare(`SELECT entity_id AS entityId, id, event_type AS eventType, created_at AS createdAt, payload_json AS payloadJson FROM audit_events WHERE project_id = ? ORDER BY created_at DESC, rowid DESC`)
    .all(projectId) as Array<JourneyDetailRawData['auditEvents'][number] & { entityId: string }>;
  for (const a of auditRows) {
    const recId = targetSet.has(a.entityId) ? a.entityId : codingIdToRecId.get(a.entityId);
    if (!recId || !targetSet.has(recId)) continue;
    const existing = auditByRec.get(recId);
    if (existing && existing.length >= 50) continue;
    const { entityId: _ignored, ...rest } = a;
    pushTo(auditByRec, recId, rest);
  }

  for (const rec of recs) {
    if (!targetSet.has(rec.id)) continue;
    result.set(rec.id, {
      record: { ...rec, isBenchmark: benchmarkSet.has(rec.id) },
      sources: srcByRec.get(rec.id) ?? [],
      snowballLinks: snowByRec.get(rec.id) ?? [],
      snowballDescendants: snowDescByRec.get(rec.id) ?? [],
      mergedChildren: mergedByParent.get(rec.id) ?? [],
      companionRecords: compByPrimary.get(rec.id) ?? [],
      dedupeDecisions: dedupeByRec.get(rec.id) ?? [],
      stageRunsById,
      stageResults: srByRec.get(rec.id) ?? [],
      humanDecisions: humByRec.get(rec.id) ?? [],
      referenceDecisions: refByRec.get(rec.id) ?? [],
      files: filesByRec.get(rec.id) ?? [],
      derivatives: derivByRec.get(rec.id) ?? [],
      retrievalEvents: retByRec.get(rec.id) ?? [],
      auditEvents: auditByRec.get(rec.id) ?? [],
    });
  }

  return result;
}
