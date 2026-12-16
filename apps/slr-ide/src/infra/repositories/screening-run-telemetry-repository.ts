import type Database from 'better-sqlite3';
import type { JobRecord, LlmCallRecord, LlmProviderName, RunThinkingLevel, ServiceTier } from '@/domain/screening/types';
import type { RunFeedItem, RunOutcomeCountsInput, RunTelemetryCallInput } from '@/domain/screening/run-telemetry';
import type { LlmCallAttemptDto, RunCallDetailRecord } from '@/application/use-cases/run-call-detail-dto';
import { formatProviderLabel, mapJobRow } from './screening-mappers';
import {
  queryRunFeedItems,
  parseJsonArray,
  type ParsedQuoteCheck,
  type RunFeedFilter,
  type RunFeedOptions,
  type RunFeedSort,
} from './screening-run-feed-queries';
import {
  queryLatestRunCallDetailByRecord,
  queryRunCallAttemptsForRecord,
  queryRunCallDetailById,
} from './screening-run-call-detail-queries';

export type { RunFeedFilter, RunFeedOptions, RunFeedSort };

export class ScreeningRunTelemetryRepository {
  constructor(private readonly sqlite: Database.Database) {}

  getRunOutcomeCounts(projectId: string, runId: string): RunOutcomeCountsInput {
    const latestSrCte = `WITH latest_sr AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY record_id ORDER BY created_at DESC, rowid DESC) AS rn FROM stage_results WHERE project_id = ? AND run_id = ?)`;

    const summaryRow = this.sqlite
      .prepare(
        `${latestSrCte}
         SELECT
           COUNT(*) as totalResults,
           SUM(CASE WHEN COALESCE(sr.outcome_status, 'ASSESSED') = 'NOT_ASSESSED' THEN 1 ELSE 0 END) as notAssessedCount,
           SUM(CASE WHEN COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' AND sr.decision = 'INCLUDE' THEN 1 ELSE 0 END) as includeCount,
           SUM(CASE WHEN COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' AND sr.decision = 'EXCLUDE' THEN 1 ELSE 0 END) as excludeCount,
           SUM(CASE WHEN sr.needs_human = 1 OR COALESCE(sr.outcome_status, 'ASSESSED') = 'NOT_ASSESSED' THEN 1 ELSE 0 END) as needsHumanCount,
           SUM(CASE WHEN COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' AND sr.stage = 'STAGE_4' AND (sr.needs_human_reasons_json LIKE '%OUTPUT_TOKEN_CUTOFF%' OR c.warning = 'OUTPUT_TOKEN_CUTOFF') THEN 1 ELSE 0 END) as cutoffCount,
           SUM(CASE WHEN COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' AND sr.stage = 'STAGE_4' AND NOT (sr.needs_human_reasons_json LIKE '%OUTPUT_TOKEN_CUTOFF%' OR COALESCE(c.warning, '') = 'OUTPUT_TOKEN_CUTOFF') AND (cr.status = 'INVALID' OR (c.status IS NOT NULL AND c.status != 'completed')) THEN 1 ELSE 0 END) as invalidSrCount,
           SUM(CASE WHEN COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' AND sr.stage = 'STAGE_4' AND NOT (sr.needs_human_reasons_json LIKE '%OUTPUT_TOKEN_CUTOFF%' OR COALESCE(c.warning, '') = 'OUTPUT_TOKEN_CUTOFF') AND NOT (COALESCE(cr.status, '') = 'INVALID' OR (c.status IS NOT NULL AND c.status != 'completed')) THEN 1 ELSE 0 END) as validCount
         FROM latest_sr sr
         LEFT JOIN llm_calls c ON c.id = sr.llm_call_id AND c.project_id = sr.project_id
         LEFT JOIN coding_records cr ON cr.project_id = sr.project_id AND cr.llm_audit_log_id = sr.llm_call_id
         WHERE sr.rn = 1`
      )
      .get(projectId, runId) as {
        totalResults: number;
        notAssessedCount: number | null;
        includeCount: number | null;
        excludeCount: number | null;
        needsHumanCount: number | null;
        cutoffCount: number | null;
        invalidSrCount: number | null;
        validCount: number | null;
      } | undefined;

    const failedStage4Row = this.sqlite
      .prepare(
        `SELECT COUNT(*) as count
         FROM jobs j
         INNER JOIN runs rn ON rn.id = j.run_id AND rn.project_id = j.project_id
         WHERE j.project_id = ? AND j.run_id = ? AND rn.stage = 'STAGE_4' AND j.status = 'FAILED'
           AND NOT EXISTS (
             SELECT 1 FROM stage_results sr2
             WHERE sr2.project_id = j.project_id AND sr2.run_id = j.run_id AND sr2.record_id = j.record_id
           )`
      )
      .get(projectId, runId) as { count: number } | undefined;

    const failedStage4Count = Number(failedStage4Row?.count ?? 0);
    const totalResults = Number(summaryRow?.totalResults ?? 0) + failedStage4Count;
    const includeCount = Number(summaryRow?.includeCount ?? 0);
    const excludeCount = Number(summaryRow?.excludeCount ?? 0);
    const needsHumanCount = Number(summaryRow?.needsHumanCount ?? 0) + failedStage4Count;
    const validCount = Number(summaryRow?.validCount ?? 0);
    const invalidCount = Number(summaryRow?.invalidSrCount ?? 0);
    const cutoffCount = Number(summaryRow?.cutoffCount ?? 0);
    const notAssessedCount = Number(summaryRow?.notAssessedCount ?? 0) + failedStage4Count;

    const primaryRows = this.sqlite
      .prepare(
        `${latestSrCte}
         SELECT COALESCE(primary_code, json_extract(all_codes_json, '$[0]')) as code, COUNT(*) as count
         FROM latest_sr
         WHERE rn = 1 AND decision = 'EXCLUDE'
           AND COALESCE(outcome_status, 'ASSESSED') != 'NOT_ASSESSED'
           AND COALESCE(primary_code, json_extract(all_codes_json, '$[0]')) IS NOT NULL
           AND COALESCE(primary_code, json_extract(all_codes_json, '$[0]')) != ''
         GROUP BY code`
      )
      .all(projectId, runId) as Array<{ code: string; count: number }>;

    const codeCounts: Record<string, number> = {};
    for (const r of primaryRows) {
      if (r.code) codeCounts[r.code] = Number(r.count);
    }

    const anyRows = this.sqlite
      .prepare(
        `${latestSrCte}
         SELECT j.value as code, COUNT(DISTINCT sr.record_id) as count
         FROM latest_sr sr, json_each(sr.all_codes_json) j
         WHERE sr.rn = 1 AND sr.decision = 'EXCLUDE'
           AND COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED'
           AND j.value IS NOT NULL AND j.value != ''
         GROUP BY j.value`
      )
      .all(projectId, runId) as Array<{ code: string; count: number }>;

    const anyCodeCounts: Record<string, number> = {};
    for (const r of anyRows) {
      if (r.code) anyCodeCounts[r.code] = Number(r.count);
    }

    const multiRow = this.sqlite
      .prepare(
        `${latestSrCte}
         SELECT COUNT(*) as count FROM latest_sr
         WHERE rn = 1 AND decision = 'EXCLUDE'
           AND COALESCE(outcome_status, 'ASSESSED') != 'NOT_ASSESSED'
           AND json_array_length(all_codes_json) > 1`
      )
      .get(projectId, runId) as { count: number } | undefined;
    const multiCriterionCount = Number(multiRow?.count ?? 0);

    const quoteRows = this.sqlite
      .prepare(
        `${latestSrCte}
         SELECT quote_checks_json as quoteChecksJson FROM latest_sr
         WHERE rn = 1 AND COALESCE(outcome_status, 'ASSESSED') != 'NOT_ASSESSED'`
      )
      .all(projectId, runId) as Array<{ quoteChecksJson: string }>;

    let verifiedQuotesCount = 0;
    let unverifiedQuotesCount = 0;
    let unverifiedQuoteRecordsCount = 0;

    for (const row of quoteRows) {
      const quotes = parseJsonArray<ParsedQuoteCheck>(row.quoteChecksJson);
      let recordHasUnverified = false;
      for (const q of quotes) {
        if (typeof q.quote === 'string' && q.quote.trim().length > 0) {
          if (q.quoteVerified) {
            verifiedQuotesCount += 1;
          } else {
            unverifiedQuotesCount += 1;
            recordHasUnverified = true;
          }
        }
      }
      if (recordHasUnverified) unverifiedQuoteRecordsCount += 1;
    }

    return {
      totalResults,
      includeCount,
      excludeCount,
      needsHumanCount,
      codeCounts,
      anyCodeCounts,
      multiCriterionCount,
      verifiedQuotesCount,
      unverifiedQuotesCount,
      unverifiedQuoteRecordsCount,
      validCount,
      invalidCount,
      cutoffCount,
      notAssessedCount,
    };
  }

  listRecentRunFeedItems(
    projectId: string,
    runId: string,
    limitOrOptions: number | RunFeedOptions = 50
  ): RunFeedItem[] {
    return queryRunFeedItems(this.sqlite, projectId, runId, limitOrOptions);
  }

  getRunCallDetailById(projectId: string, runId: string, callId: string): RunCallDetailRecord | null {
    return queryRunCallDetailById(this.sqlite, projectId, runId, callId);
  }

  getLatestRunCallDetailByRecord(projectId: string, runId: string, recordId: string): RunCallDetailRecord | null {
    return queryLatestRunCallDetailByRecord(this.sqlite, projectId, runId, recordId);
  }

  listRunCallAttemptsForRecord(projectId: string, runId: string, recordId: string): LlmCallAttemptDto[] {
    return queryRunCallAttemptsForRecord(this.sqlite, projectId, runId, recordId);
  }

  getRunTelemetryCalls(projectId: string, runId: string): RunTelemetryCallInput[] {
    const rows = this.sqlite
      .prepare(
        `SELECT status, duration_ms as durationMs, input_tokens as inputTokens,
                output_tokens as outputTokens, thinking_tokens as thinkingTokens,
                cached_tokens as cachedTokens, cost_usd as costUsd,
                warning, error_code as errorCode,
                CASE WHEN raw_request_json LIKE '%[VALIDATOR REPAIR NOTICE]%' THEN 1 ELSE 0 END as isRepairCall
         FROM llm_calls
         WHERE project_id = ? AND run_id = ?
         ORDER BY created_at ASC`
      )
      .all(projectId, runId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      status: (r.status as string) ?? undefined,
      durationMs: Number(r.durationMs ?? 0),
      inputTokens: Number(r.inputTokens ?? 0),
      outputTokens: Number(r.outputTokens ?? 0),
      thinkingTokens: Number(r.thinkingTokens ?? 0),
      cachedTokens: typeof r.cachedTokens === 'number' ? r.cachedTokens : undefined,
      costUsd: Number(r.costUsd ?? 0),
      warning: (r.warning ?? null) as string | null,
      errorCode: (r.errorCode ?? null) as string | null,
      isRepairCall: Boolean(r.isRepairCall),
    }));
  }

  getRunJobCounts(projectId: string, runId: string): {
    readonly running: number; readonly queued: number; readonly failed: number;
    readonly completed: number; readonly total: number;
  } {
    const rows = this.sqlite
      .prepare(`SELECT status, COUNT(*) as count FROM jobs WHERE project_id = ? AND run_id = ? GROUP BY status`)
      .all(projectId, runId) as Array<{ status: string; count: number }>;
    let running = 0, queued = 0, failed = 0, completed = 0, total = 0;
    for (const r of rows) {
      total += r.count;
      if (r.status === 'RUNNING') running = r.count;
      else if (r.status === 'QUEUED') queued = r.count;
      else if (r.status === 'FAILED') failed = r.count;
      else if (r.status === 'SUCCEEDED' || r.status === 'COMPLETED') completed += r.count;
    }
    return { running, queued, failed, completed, total };
  }

  getRunOverviewJobs(projectId: string, runId: string, previewLimit = 150): JobRecord[] {
    const rows = this.sqlite
      .prepare(
        `SELECT * FROM (
           SELECT * FROM jobs WHERE project_id = ? AND run_id = ? AND status IN ('RUNNING', 'FAILED')
           UNION ALL
           SELECT * FROM (
             SELECT * FROM jobs WHERE project_id = ? AND run_id = ? AND status NOT IN ('RUNNING', 'FAILED')
             ORDER BY created_at DESC LIMIT ?
           )
         ) LIMIT ?`
      )
      .all(projectId, runId, projectId, runId, previewLimit, previewLimit) as Array<Record<string, unknown>>;
    return rows.map(mapJobRow);
  }

  getRecentLlmCallsPreview(projectId: string, runId: string, limit = 50): LlmCallRecord[] {
    const rows = this.sqlite.prepare(
      `SELECT id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id,
              thinking_level, status, error_code, error_message, interaction_id, service_tier,
              temperature, max_output_tokens, input_method, pdf_sha256, file_uri, request_hash,
              SUBSTR(raw_response_text, 1, 80) as raw_response_text, input_tokens, output_tokens,
              thinking_tokens, cached_tokens, cost_usd, duration_ms, warning, streamed, segments, created_at
       FROM llm_calls WHERE project_id = ? AND run_id = ? ORDER BY created_at DESC LIMIT ?`
    ).all(projectId, runId, limit) as Array<Record<string, unknown>>;
    return rows.map(mapRecentLlmCallPreview);
  }
}

function mapRecentLlmCallPreview(row: Record<string, unknown>): LlmCallRecord {
  return {
    id: String(row.id), projectId: String(row.project_id ?? row.projectId),
    runId: String(row.run_id ?? row.runId), jobId: String(row.job_id ?? row.jobId),
    recordId: String(row.record_id ?? row.recordId), attemptNumber: Number(row.attempt_number ?? row.attemptNumber ?? 1),
    provider: (row.provider as LlmProviderName) ?? 'GEMINI',
    providerLabel: formatProviderLabel(String(row.provider ?? 'GEMINI')),
    modelId: String(row.model_id ?? row.modelId), thinkingLevel: (row.thinking_level ?? row.thinkingLevel ?? 'LOW') as RunThinkingLevel,
    status: (row.status as 'completed' | 'incomplete' | 'error') ?? 'completed',
    errorCode: (row.error_code ?? row.errorCode ?? null) as string | null,
    errorMessage: (row.error_message ?? row.errorMessage ?? null) as string | null,
    interactionId: (row.interaction_id ?? row.interactionId ?? null) as string | null,
    serviceTier: (row.service_tier ?? row.serviceTier ?? null) as ServiceTier | null,
    temperature: typeof row.temperature === 'number' ? row.temperature : null,
    maxOutputTokens: typeof row.max_output_tokens === 'number' ? row.max_output_tokens : null,
    inputMethod: (row.input_method ?? row.inputMethod ?? null) as 'inline' | 'files' | 'text_only' | null,
    pdfSha256: (row.pdf_sha256 ?? row.pdfSha256 ?? null) as string | null, fileUri: (row.file_uri ?? row.fileUri ?? null) as string | null,
    requestHash: String(row.request_hash ?? row.requestHash ?? ''),
    rawResponseText: String(row.raw_response_text ?? row.rawResponseText ?? ''), rawRequestJson: null,
    inputTokens: Number(row.input_tokens ?? row.inputTokens ?? 0), outputTokens: Number(row.output_tokens ?? row.outputTokens ?? 0),
    thinkingTokens: Number(row.thinking_tokens ?? row.thinkingTokens ?? 0), cachedTokens: Number(row.cached_tokens ?? row.cachedTokens ?? 0),
    usageJson: (row.usage_json ?? row.usageJson ?? null) as string | null,
    costUsd: Number(row.cost_usd ?? row.costUsd ?? 0), durationMs: Number(row.duration_ms ?? row.durationMs ?? 0),
    warning: (row.warning ?? null) as string | null, streamed: Boolean(row.streamed ?? false),
    segments: Number(row.segments ?? 1), sdkVersion: (row.sdk_version ?? row.sdkVersion ?? null) as string | null,
    createdAt: String(row.created_at ?? row.createdAt),
  };
}
