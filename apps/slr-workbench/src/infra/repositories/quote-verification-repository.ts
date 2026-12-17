import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  QuoteVerificationRecord,
  QuoteVerificationRepositoryPort,
  RawStageResultForReverify,
} from '@/application/ports/quote-verification-ports';
import type { QuoteCheckResult } from '@/domain/screening/types';
import type { DrizzleDb } from '../db/connection';
import {
  COUNT_REVERIFIED_SIMPLE_SQL,
  FIND_LATEST_FOR_RUN_SQL,
  FIND_SUPERSEDED_RECORD_IDS_IN_RUN_SQL,
  INSERT_APPENDED_STAGE_RESULT_SQL,
  LATEST_STAGE2_RESULTS_FOR_RUN_SQL,
  LIST_REVERIFIED_CANDIDATES_WITH_FILE_SQL,
} from './quote-verification-sql';

interface QuoteVerificationRow {
  readonly id: string;
  readonly project_id: string;
  readonly stage_result_id: string;
  readonly criterion_code: string;
  readonly quote_index: number;
  readonly verifier_version: number;
  readonly extractor_version: number;
  readonly match_type: string;
  readonly quote_verified: number;
  readonly similarity_score: number;
  readonly page: number | null;
  readonly match_start: number | null;
  readonly match_end: number | null;
  readonly created_at: string;
}

function mapRow(r: QuoteVerificationRow): QuoteVerificationRecord {
  return {
    id: r.id,
    projectId: r.project_id,
    stageResultId: r.stage_result_id,
    criterionCode: r.criterion_code,
    quoteIndex: r.quote_index,
    verifierVersion: r.verifier_version,
    extractorVersion: r.extractor_version,
    matchType: r.match_type,
    quoteVerified: Boolean(r.quote_verified),
    similarityScore: r.similarity_score,
    page: r.page,
    matchStart: r.match_start,
    matchEnd: r.match_end,
    createdAt: r.created_at,
  };
}

export class SqliteQuoteVerificationRepository
  implements QuoteVerificationRepositoryPort
{
  constructor(
    private readonly db: DrizzleDb,
    private readonly sqlite: Database.Database
  ) {}

  saveVerifications(
    projectId: string,
    verifications: readonly Omit<QuoteVerificationRecord, 'id' | 'createdAt'>[]
  ): void {
    if (verifications.length === 0) return;
    const now = new Date().toISOString();
    const stmt = this.sqlite.prepare(`
      INSERT INTO quote_verifications (
        id, project_id, stage_result_id, criterion_code, quote_index,
        verifier_version, extractor_version, match_type, quote_verified,
        similarity_score, page, match_start, match_end, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const tx = this.sqlite.transaction(() => {
      for (const v of verifications) {
        stmt.run(
          randomUUID(),
          projectId,
          v.stageResultId,
          v.criterionCode,
          v.quoteIndex,
          v.verifierVersion,
          v.extractorVersion,
          v.matchType,
          v.quoteVerified ? 1 : 0,
          v.similarityScore,
          v.page,
          v.matchStart,
          v.matchEnd,
          now
        );
      }
    });
    tx();
  }

  findLatestForStageResult(
    projectId: string,
    stageResultId: string
  ): readonly QuoteVerificationRecord[] {
    const stmt = this.sqlite.prepare(`
      WITH ranked AS (
        SELECT
          id, project_id, stage_result_id, criterion_code, quote_index,
          verifier_version, extractor_version, match_type, quote_verified,
          similarity_score, page, match_start, match_end, created_at,
          ROW_NUMBER() OVER (
            PARTITION BY stage_result_id, criterion_code, quote_index
            ORDER BY verifier_version DESC, created_at DESC, rowid DESC
          ) AS rn
        FROM quote_verifications
        WHERE project_id = ? AND stage_result_id = ?
      )
      SELECT * FROM ranked WHERE rn = 1
      ORDER BY criterion_code ASC, quote_index ASC
    `);
    const rows = stmt.all(projectId, stageResultId) as QuoteVerificationRow[];
    return rows.map(mapRow);
  }

  findVerificationsForStageResult(
    projectId: string,
    stageResultId: string,
    verifierVersion?: number
  ): readonly QuoteVerificationRecord[] {
    if (typeof verifierVersion !== 'number') {
      return this.findLatestForStageResult(projectId, stageResultId);
    }
    const stmt = this.sqlite.prepare(`
      SELECT * FROM quote_verifications
      WHERE project_id = ? AND stage_result_id = ? AND verifier_version = ?
      ORDER BY criterion_code ASC, quote_index ASC
    `);
    const rows = stmt.all(projectId, stageResultId, verifierVersion) as QuoteVerificationRow[];
    return rows.map(mapRow);
  }

  findLatestForRun(
    projectId: string,
    runId: string
  ): readonly QuoteVerificationRecord[] {
    const rows = this.sqlite
      .prepare(FIND_LATEST_FOR_RUN_SQL)
      .all(projectId, runId, projectId) as QuoteVerificationRow[];
    return rows.map(mapRow);
  }

  findVerificationsForRun(
    projectId: string,
    runId: string,
    verifierVersion?: number
  ): readonly QuoteVerificationRecord[] {
    if (typeof verifierVersion !== 'number') {
      return this.findLatestForRun(projectId, runId);
    }
    const stmt = this.sqlite.prepare(`
      SELECT qv.* FROM quote_verifications qv
      INNER JOIN stage_results sr ON sr.id = qv.stage_result_id AND sr.project_id = qv.project_id
      WHERE qv.project_id = ? AND sr.run_id = ? AND qv.verifier_version = ?
      ORDER BY qv.stage_result_id ASC, qv.criterion_code ASC, qv.quote_index ASC
    `);
    const rows = stmt.all(projectId, runId, verifierVersion) as QuoteVerificationRow[];
    return rows.map(mapRow);
  }

  appendStageResultForReverification(
    projectId: string,
    params: {
      readonly newId: string;
      readonly previousRow: RawStageResultForReverify;
      readonly needsHuman: boolean;
      readonly needsHumanReasons: readonly string[];
      readonly quoteChecks: readonly QuoteCheckResult[];
      readonly derivedJson: string;
      readonly createdAt: string;
    }
  ): void {
    const prev = params.previousRow;
    this.sqlite
      .prepare(INSERT_APPENDED_STAGE_RESULT_SQL)
      .run(
        params.newId,
        projectId,
        prev.runId,
        prev.llmCallId,
        prev.recordId,
        prev.stage,
        prev.payloadJson,
        params.derivedJson,
        prev.decision,
        prev.primaryCode,
        prev.allCodesJson,
        prev.qaTotal,
        prev.qaBand,
        params.needsHuman ? 1 : 0,
        JSON.stringify(params.needsHumanReasons),
        JSON.stringify(params.quoteChecks),
        prev.outcomeStatus ?? 'ASSESSED',
        prev.errorCode,
        params.createdAt
      );
  }

  listStage2ResultsForRun(
    projectId: string,
    runId: string
  ): readonly RawStageResultForReverify[] {
    const rows = this.sqlite
      .prepare(LATEST_STAGE2_RESULTS_FOR_RUN_SQL)
      .all(projectId, runId) as ReadonlyArray<{
      id: string;
      project_id: string;
      run_id: string;
      llm_call_id: string;
      record_id: string;
      stage: string;
      payload_json: string;
      derived_json: string;
      decision: string | null;
      primary_code: string | null;
      all_codes_json: string;
      qa_total: number | null;
      qa_band: string | null;
      needs_human: number;
      needs_human_reasons_json: string;
      quote_checks_json: string;
      outcome_status: string | null;
      error_code: string | null;
      created_at: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      runId: r.run_id,
      llmCallId: r.llm_call_id,
      recordId: r.record_id,
      stage: r.stage,
      payloadJson: r.payload_json,
      derivedJson: r.derived_json,
      decision: r.decision,
      primaryCode: r.primary_code,
      allCodesJson: r.all_codes_json,
      qaTotal: r.qa_total,
      qaBand: r.qa_band,
      needsHuman: r.needs_human,
      needsHumanReasonsJson: r.needs_human_reasons_json,
      quoteChecksJson: r.quote_checks_json,
      outcomeStatus: r.outcome_status,
      errorCode: r.error_code,
      createdAt: r.created_at,
    }));
  }

  countAlreadyReverifiedStageResults(
    projectId: string,
    runId: string,
    verifierVersion: number,
    currentExtractorVersion?: number,
    v2FileIds?: ReadonlySet<string>
  ): number {
    if (typeof currentExtractorVersion === 'number' && currentExtractorVersion > 1 && v2FileIds) {
      const rows = this.sqlite
        .prepare(LIST_REVERIFIED_CANDIDATES_WITH_FILE_SQL)
        .all(projectId, runId, projectId, projectId, verifierVersion) as ReadonlyArray<{
        minLatestEv: number;
        latestFileId: string | null;
      }>;
      let count = 0;
      for (const row of rows) {
        const needsReextractCheck =
          row.minLatestEv < currentExtractorVersion &&
          row.latestFileId !== null &&
          v2FileIds.has(row.latestFileId);
        if (!needsReextractCheck) count += 1;
      }
      return count;
    }

    const row = this.sqlite
      .prepare(COUNT_REVERIFIED_SIMPLE_SQL)
      .get(projectId, runId, projectId, verifierVersion) as { cnt: number } | undefined;
    return row?.cnt ?? 0;
  }

  findSupersededRecordIdsInRun(projectId: string, runId: string): ReadonlySet<string> {
    const rows = this.sqlite
      .prepare(FIND_SUPERSEDED_RECORD_IDS_IN_RUN_SQL)
      .all(projectId, runId, projectId, runId) as ReadonlyArray<{ recordId: string }>;
    return new Set(rows.map((r) => r.recordId));
  }
}
