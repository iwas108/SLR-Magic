import type Database from 'better-sqlite3';
import type { TechnicalErrorCode } from '@/domain/screening/types';

export interface TechnicalRemediationCandidateRow {
  readonly stageResultId: string;
  readonly runId: string;
  readonly llmCallId: string;
  readonly recordId: string;
  readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
  readonly title: string;
  readonly outcomeStatus: string | null;
  readonly errorCode: string | null;
  readonly decision: string | null;
  readonly primaryCode: string | null;
  readonly qaTotal: number | null;
  readonly needsHumanReasonsJson: string;
  readonly payloadJson: string;
  readonly callWarning: string | null;
  readonly callErrorCode: string | null;
  readonly createdAt: string;
}

export interface InvalidCodingRecordRow {
  readonly codingRecordId: string;
  readonly recordId: string;
  readonly title: string;
  readonly status: string;
}

export interface AppliedRemediationInsertItem {
  readonly newStageResultId: string;
  readonly auditEventId: string;
  readonly previousStageResultId: string;
  readonly runId: string;
  readonly llmCallId: string;
  readonly recordId: string;
  readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
  readonly targetErrorCode: TechnicalErrorCode;
  readonly payloadJson: string;
  readonly derivedJson: string;
  readonly needsHumanReasonsJson: string;
  readonly auditPayloadJson: string;
  readonly createdAt: string;
}

const CANDIDATES_SQL = `
WITH latest_sr AS (
  SELECT
    sr.id, sr.run_id, sr.llm_call_id, sr.record_id, sr.stage,
    sr.outcome_status, sr.error_code, sr.decision, sr.primary_code,
    sr.qa_total, sr.needs_human_reasons_json, sr.payload_json, sr.created_at,
    c.warning AS call_warning, c.error_code AS call_error_code,
    rec.title AS record_title,
    ROW_NUMBER() OVER (
      PARTITION BY sr.stage, sr.record_id
      ORDER BY sr.created_at DESC, sr.rowid DESC
    ) AS rn
  FROM stage_results sr
  INNER JOIN runs r ON r.id = sr.run_id AND r.project_id = sr.project_id
  INNER JOIN records rec ON rec.id = sr.record_id AND rec.project_id = sr.project_id
  LEFT JOIN llm_calls c ON c.id = sr.llm_call_id AND c.project_id = sr.project_id
  WHERE sr.project_id = ?
    AND sr.stage IN ('STAGE_1', 'STAGE_2', 'STAGE_3')
    AND rec.canonical_into_id IS NULL
    AND (r.run_kind IS NULL OR r.run_kind NOT IN ('CONNECTION_TEST', 'REPEAT', 'REPEAT_SAMPLE'))
)
SELECT
  sr.id AS stageResultId,
  sr.run_id AS runId,
  sr.llm_call_id AS llmCallId,
  sr.record_id AS recordId,
  sr.stage AS stage,
  sr.record_title AS title,
  sr.outcome_status AS outcomeStatus,
  sr.error_code AS errorCode,
  sr.decision AS decision,
  sr.primary_code AS primaryCode,
  sr.qa_total AS qaTotal,
  sr.needs_human_reasons_json AS needsHumanReasonsJson,
  sr.payload_json AS payloadJson,
  sr.call_warning AS callWarning,
  sr.call_error_code AS callErrorCode,
  sr.created_at AS createdAt
FROM latest_sr sr
WHERE sr.rn = 1
  AND NOT EXISTS (
    SELECT 1 FROM human_decisions hd
    WHERE hd.project_id = ?
      AND hd.stage = sr.stage
      AND hd.record_id = sr.record_id
      AND hd.mode = 'STANDARD'
      AND (hd.decision IS NOT NULL OR hd.qa_total IS NOT NULL)
  )
  AND (
    COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED'
    OR sr.decision IS NOT NULL
    OR sr.qa_total IS NOT NULL
  )
  AND (
    sr.needs_human_reasons_json LIKE '%PDF_LIMIT_EXCEEDED%'
    OR sr.needs_human_reasons_json LIKE '%OUTPUT_TOKEN_CUTOFF%'
    OR sr.needs_human_reasons_json LIKE '%PDF_EXTRACTION_FAILED%'
    OR sr.needs_human_reasons_json LIKE '%PDF_MISSING_ON_DISK%'
    OR sr.needs_human_reasons_json LIKE '%LLM_TIMEOUT%'
    OR sr.needs_human_reasons_json LIKE '%LLM_HTTP_ERROR%'
    OR sr.needs_human_reasons_json LIKE '%PARSE_FAILED%'
    OR sr.needs_human_reasons_json LIKE '%SCHEMA_VALIDATION_FAILED%'
    OR json_extract(sr.payload_json, '$.absent') = 1
    OR json_extract(sr.payload_json, '$.outcome') = 'NOT_ASSESSED'
    OR sr.payload_json LIKE '%PDF limit exceeded%'
    OR sr.call_warning = 'OUTPUT_TOKEN_CUTOFF'
  )
ORDER BY sr.stage ASC, sr.run_id ASC, sr.record_id ASC
`;

export class SqliteTechnicalRemediationRepository {
  constructor(private readonly sqlite: Database.Database) {}

  listRemediationCandidates(projectId: string): TechnicalRemediationCandidateRow[] {
    return this.sqlite
      .prepare(CANDIDATES_SQL)
      .all(projectId, projectId) as TechnicalRemediationCandidateRow[];
  }

  listInvalidCodingRecords(projectId: string): InvalidCodingRecordRow[] {
    return this.sqlite
      .prepare(
        `SELECT cr.id AS codingRecordId, cr.record_id AS recordId,
                COALESCE(r.title, cr.record_id) AS title, cr.status AS status
         FROM coding_records cr
         LEFT JOIN records r ON r.id = cr.record_id AND r.project_id = cr.project_id
         WHERE cr.project_id = ? AND cr.superseded_by IS NULL AND cr.status = 'INVALID'
         ORDER BY cr.record_id ASC`
      )
      .all(projectId) as InvalidCodingRecordRow[];
  }

  countRemediatedEventsByDryRunHash(projectId: string, dryRunHash: string): number {
    const row = this.sqlite
      .prepare(
        `SELECT COUNT(*) AS cnt FROM audit_events
         WHERE project_id = ?
           AND event_type = 'TECHNICAL_RESULT_REMEDIATED'
           AND json_extract(payload_json, '$.dryRunHash') = ?`
      )
      .get(projectId, dryRunHash) as { cnt: number } | undefined;
    return Number(row?.cnt ?? 0);
  }

  countTotalRemediatedEvents(projectId: string): number {
    const row = this.sqlite
      .prepare(
        `SELECT COUNT(*) AS cnt FROM audit_events
         WHERE project_id = ? AND event_type = 'TECHNICAL_RESULT_REMEDIATED'`
      )
      .get(projectId) as { cnt: number } | undefined;
    return Number(row?.cnt ?? 0);
  }

  applyRemediationBatch(
    projectId: string,
    items: readonly AppliedRemediationInsertItem[]
  ): number {
    const checkPrevStmt = this.sqlite.prepare(
      `SELECT id FROM stage_results sr
       WHERE sr.project_id = ? AND sr.id = ?
         AND (COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' OR sr.decision IS NOT NULL OR sr.qa_total IS NOT NULL)
         AND NOT EXISTS (
           SELECT 1 FROM stage_results newer
           WHERE newer.project_id = sr.project_id AND newer.stage = sr.stage AND newer.record_id = sr.record_id
             AND newer.outcome_status = 'NOT_ASSESSED' AND newer.decision IS NULL AND newer.qa_total IS NULL
             AND (newer.created_at > sr.created_at OR (newer.created_at = sr.created_at AND newer.rowid > sr.rowid))
         )`
    );
    const insertSrStmt = this.sqlite.prepare(
      `INSERT INTO stage_results (
         id, project_id, run_id, llm_call_id, record_id, stage,
         payload_json, derived_json, decision, primary_code, all_codes_json,
         qa_total, qa_band, needs_human, needs_human_reasons_json, quote_checks_json,
         outcome_status, error_code, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, '[]', NULL, NULL, 1, ?, '[]', 'NOT_ASSESSED', ?, ?)`
    );
    const insertAuditStmt = this.sqlite.prepare(
      `INSERT INTO audit_events (id, project_id, event_type, entity_type, entity_id, payload_json, created_at)
       VALUES (?, ?, 'TECHNICAL_RESULT_REMEDIATED', 'stage_result', ?, ?, ?)`
    );

    const tx = this.sqlite.transaction(() => {
      let inserted = 0;
      for (const item of items) {
        const stillOpen = checkPrevStmt.get(projectId, item.previousStageResultId);
        if (!stillOpen) continue;
        insertSrStmt.run(
          item.newStageResultId,
          projectId,
          item.runId,
          item.llmCallId,
          item.recordId,
          item.stage,
          item.payloadJson,
          item.derivedJson,
          item.needsHumanReasonsJson,
          item.targetErrorCode,
          item.createdAt
        );
        insertAuditStmt.run(
          item.auditEventId,
          projectId,
          item.newStageResultId,
          item.auditPayloadJson,
          item.createdAt
        );
        inserted += 1;
      }
      return inserted;
    });
    return tx();
  }
}
