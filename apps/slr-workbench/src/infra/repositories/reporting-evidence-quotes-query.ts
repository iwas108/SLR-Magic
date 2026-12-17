import type Database from 'better-sqlite3';
import { and, asc, eq, inArray, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { selectCodingOfRecordRows } from '@/domain/coding/queue-filters';
import type { EvidenceQuoteRow } from '@/domain/reporting/replication-bundle';
import type { DrizzleDb } from '../db/connection';
import { codingRecordsTable, runsTable, stageResultsTable } from '../db/schema';
import { getStageSources } from './reporting-stage-sources';

export interface ActiveEvidenceStageSql {
  readonly cteSql: string;
  readonly params: readonly unknown[];
}

export function buildActiveEvidenceStageResultsSql(
  projectId: string,
  src: { readonly s1: string; readonly s2: string; readonly s3: string } | null
): ActiveEvidenceStageSql {
  const stageFilter = src
    ? `AND (
        sr.stage NOT IN ('STAGE_1', 'STAGE_2', 'STAGE_3')
        OR r.protocol_version_id = CASE sr.stage
          WHEN 'STAGE_1' THEN ?
          WHEN 'STAGE_2' THEN ?
          WHEN 'STAGE_3' THEN ?
          ELSE r.protocol_version_id
        END
      )`
    : '';
  const cteSql = `
    WITH ranked_stage AS (
      SELECT
        sr.record_id,
        sr.stage,
        sr.decision,
        sr.primary_code,
        sr.outcome_status,
        sr.quote_checks_json,
        sr.payload_json,
        ROW_NUMBER() OVER (
          PARTITION BY sr.record_id, sr.stage
          ORDER BY sr.created_at DESC, sr.rowid DESC
        ) AS rn
      FROM stage_results sr
      INNER JOIN runs r ON sr.run_id = r.id AND r.project_id = sr.project_id
      WHERE sr.project_id = ?
        AND r.run_kind NOT IN ('REPEAT_SAMPLE', 'REPEAT')
        ${stageFilter}
    ),
    latest_stage AS (
      SELECT * FROM ranked_stage
      WHERE rn = 1 AND COALESCE(outcome_status, 'ASSESSED') != 'NOT_ASSESSED'
    )
  `;
  const params: unknown[] = src ? [projectId, src.s1, src.s2, src.s3] : [projectId];
  return { cteSql, params };
}

export function selectStage4CodingRowsForEvidence(
  db: DrizzleDb,
  projectId: string,
  stage4ProtoId: string | null
) {
  const codingRecords = db
    .select()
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
  return selectCodingOfRecordRows(codingRecords, stage4ProtoId);
}

function appendStageQuotesFromRow(
  quotes: EvidenceQuoteRow[],
  sr: {
    recordId: string;
    stage: string;
    decision: string | null;
    primaryCode: string | null;
    quoteChecksJson: string;
    payloadJson: string;
  }
): void {
  let addedFromChecks = false;
  try {
    const checks = JSON.parse(sr.quoteChecksJson) as Array<{ criterionCode?: string; quote?: string; page?: number | null }>;
    if (Array.isArray(checks)) {
      for (const qc of checks) {
        if (qc && typeof qc.quote === 'string' && qc.quote.trim().length > 0) {
          quotes.push({
            recordId: sr.recordId,
            stage: sr.stage,
            criterionOrField: String(qc.criterionCode ?? 'Screening'),
            codeOrDecision: sr.decision ?? sr.primaryCode ?? 'UNKNOWN',
            quote: qc.quote.trim(),
            pageNumber: typeof qc.page === 'number' ? qc.page : null,
          });
          addedFromChecks = true;
        }
      }
    }
  } catch { /* Ignore malformed quote_checks_json */ }
  if (!addedFromChecks) {
    try {
      const payload = JSON.parse(sr.payloadJson) as Record<string, unknown>;
      if (Array.isArray(payload.evidence)) {
        for (const ev of payload.evidence as Array<Record<string, unknown>>) {
          if (ev && typeof ev.quote === 'string' && ev.quote.trim().length > 0) {
            quotes.push({
              recordId: sr.recordId,
              stage: sr.stage,
              criterionOrField: String(ev.criterion ?? ev.code ?? 'Screening'),
              codeOrDecision: sr.decision ?? sr.primaryCode ?? 'UNKNOWN',
              quote: ev.quote.trim(),
            });
          }
        }
      }
    } catch { /* Ignore malformed JSON payloads */ }
  }
}

export function queryEvidenceQuotes(
  db: DrizzleDb,
  projectId: string,
  excludeStage4RecordIds?: ReadonlySet<string>,
  activeProtocolVersionId?: string | null,
  sqlite?: Database.Database
): EvidenceQuoteRow[] {
  const quotes: EvidenceQuoteRow[] = [];
  const src = activeProtocolVersionId
    ? getStageSources(sqlite, db, projectId, activeProtocolVersionId)
    : null;

  if (sqlite) {
    const { cteSql, params } = buildActiveEvidenceStageResultsSql(projectId, src);
    const rows = sqlite
      .prepare(
        `${cteSql}
         SELECT record_id AS recordId, stage, decision, primary_code AS primaryCode,
                quote_checks_json AS quoteChecksJson, payload_json AS payloadJson
         FROM latest_stage`
      )
      .all(...params) as Array<{
        recordId: string;
        stage: string;
        decision: string | null;
        primaryCode: string | null;
        quoteChecksJson: string;
        payloadJson: string;
      }>;
    for (const sr of rows) {
      if (sr.stage === 'STAGE_4' && excludeStage4RecordIds?.has(sr.recordId)) continue;
      appendStageQuotesFromRow(quotes, sr);
    }
  } else {
    const rawJoined = db
      .select({ sr: stageResultsTable, pvId: runsTable.protocolVersionId })
      .from(stageResultsTable)
      .innerJoin(runsTable, and(eq(stageResultsTable.runId, runsTable.id), eq(runsTable.projectId, projectId)))
      .where(and(eq(stageResultsTable.projectId, projectId), notInArray(runsTable.runKind, ['REPEAT_SAMPLE', 'REPEAT'])))
      .orderBy(asc(stageResultsTable.createdAt), sql`${stageResultsTable}.rowid ASC`)
      .all();

    const latestByRecordStage = new Map<string, (typeof rawJoined)[number]['sr']>();
    for (const row of rawJoined) {
      const sr = row.sr;
      if (src) {
        if (sr.stage === 'STAGE_1' && row.pvId !== src.s1) continue;
        if (sr.stage === 'STAGE_2' && row.pvId !== src.s2) continue;
        if (sr.stage === 'STAGE_3' && row.pvId !== src.s3) continue;
      }
      latestByRecordStage.set(`${sr.recordId}::${sr.stage}`, sr);
    }
    for (const sr of latestByRecordStage.values()) {
      if (sr.outcomeStatus === 'NOT_ASSESSED') continue;
      if (sr.stage === 'STAGE_4' && excludeStage4RecordIds?.has(sr.recordId)) continue;
      appendStageQuotesFromRow(quotes, sr);
    }
  }

  const stage4ProtoId = (src?.s4 || activeProtocolVersionId) ?? null;
  const selectedCodingByRecord = selectStage4CodingRowsForEvidence(db, projectId, stage4ProtoId);
  for (const cr of selectedCodingByRecord.values()) {
    if (excludeStage4RecordIds?.has(cr.recordId)) continue;
    try {
      const payload = JSON.parse(cr.payloadJson) as { evidence?: Array<{ id: string; quote: string; location?: string }> };
      if (Array.isArray(payload.evidence)) {
        for (const ev of payload.evidence) {
          if (ev && typeof ev.quote === 'string' && ev.quote.trim().length > 0) {
            quotes.push({
              recordId: cr.recordId,
              stage: 'STAGE_4',
              criterionOrField: ev.location ?? 'Coding',
              codeOrDecision: 'CODED',
              quote: ev.quote.trim(),
            });
          }
        }
      }
    } catch { /* Ignore malformed JSON payloads */ }
  }
  return quotes;
}

export function countEvidenceQuotes(
  db: DrizzleDb,
  projectId: string,
  excludeStage4RecordIds?: ReadonlySet<string>,
  activeProtocolVersionId?: string | null,
  sqlite?: Database.Database
): number {
  if (!sqlite) {
    return queryEvidenceQuotes(db, projectId, excludeStage4RecordIds, activeProtocolVersionId).length;
  }
  const src = activeProtocolVersionId
    ? getStageSources(sqlite, db, projectId, activeProtocolVersionId)
    : null;
  const { cteSql, params } = buildActiveEvidenceStageResultsSql(projectId, src);
  const ws = `char(9)||char(10)||char(13)||' '`;
  const stageCounts = sqlite
    .prepare(
      `${cteSql},
       per_row AS (
         SELECT
           record_id,
           stage,
           CASE
             WHEN json_valid(quote_checks_json) AND json_type(quote_checks_json) = 'array' THEN (
               SELECT COUNT(*) FROM json_each(quote_checks_json) je
               WHERE json_type(je.value) = 'object'
                 AND json_type(je.value, '$.quote') = 'text'
                 AND length(trim(json_extract(je.value, '$.quote'), ${ws})) > 0
             )
             ELSE 0
           END AS qc_count
         FROM latest_stage
       ),
       resolved AS (
         SELECT
           ls.record_id,
           ls.stage,
           CASE
             WHEN pr.qc_count > 0 THEN pr.qc_count
             WHEN json_valid(ls.payload_json) AND json_type(ls.payload_json, '$.evidence') = 'array' THEN (
               SELECT COUNT(*) FROM json_each(ls.payload_json, '$.evidence') je
               WHERE json_type(je.value) = 'object'
                 AND json_type(je.value, '$.quote') = 'text'
                 AND length(trim(json_extract(je.value, '$.quote'), ${ws})) > 0
             )
             ELSE 0
           END AS qCount
         FROM latest_stage ls
         INNER JOIN per_row pr ON pr.record_id = ls.record_id AND pr.stage = ls.stage
       )
       SELECT record_id AS recordId, stage, qCount FROM resolved`
    )
    .all(...params) as Array<{ recordId: string; stage: string; qCount: number }>;

  let total = 0;
  for (const row of stageCounts) {
    if (row.stage === 'STAGE_4' && excludeStage4RecordIds?.has(row.recordId)) continue;
    total += row.qCount;
  }

  const stage4ProtoId = (src?.s4 || activeProtocolVersionId) ?? null;
  const selectedCodingByRecord = selectStage4CodingRowsForEvidence(db, projectId, stage4ProtoId);
  for (const cr of selectedCodingByRecord.values()) {
    if (excludeStage4RecordIds?.has(cr.recordId)) continue;
    try {
      const payload = JSON.parse(cr.payloadJson) as { evidence?: Array<{ quote?: unknown }> };
      if (Array.isArray(payload.evidence)) {
        for (const ev of payload.evidence) {
          if (ev && typeof ev.quote === 'string' && ev.quote.trim().length > 0) total += 1;
        }
      }
    } catch { /* Ignore malformed JSON payloads */ }
  }
  return total;
}
