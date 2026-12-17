import type Database from 'better-sqlite3';
import type { RunFeedItem } from '@/domain/screening/run-telemetry';
import { buildRunFeedSearchCondition } from './screening-review-search-sql';

export type RunFeedFilter =
  | 'ALL'
  | 'INCLUDE'
  | 'EXCLUDE'
  | 'NOT_ASSESSED'
  | 'NEEDS_HUMAN'
  | 'UNVERIFIED_QUOTE'
  | 'VALID'
  | 'INVALID'
  | 'CUTOFF';

export type RunFeedSort = 'TIME' | 'LATENCY' | 'TOKENS';

export interface RunFeedOptions {
  readonly limit?: number;
  readonly filter?: RunFeedFilter;
  readonly cursor?: string | null;
  readonly query?: string | null;
  readonly sort?: RunFeedSort;
}

interface FeedRow {
  readonly recordId: string;
  readonly llmCallId: string | null;
  readonly title: string;
  readonly year: number | null;
  readonly abstract: string | null;
  readonly decision: 'INCLUDE' | 'EXCLUDE' | null;
  readonly outcomeStatus: 'ASSESSED' | 'NOT_ASSESSED';
  readonly errorCode: string | null;
  readonly codingStatus: 'VALID' | 'INVALID' | 'CUTOFF' | 'NOT_ASSESSED' | null;
  readonly segments: number;
  readonly primaryCode: string | null;
  readonly allCodesJson: string;
  readonly needsHuman: number;
  readonly needsHumanReasonsJson: string;
  readonly quoteChecksJson: string;
  readonly durationMs: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly thinkingTokens: number;
  readonly costUsd: number;
  readonly createdAt: string;
}

export interface ParsedQuoteCheck {
  readonly quote?: string;
  readonly quoteVerified?: boolean;
}

interface DecodedFeedCursor {
  readonly createdAt: string;
  readonly recordId: string;
}

export function parseJsonArray<T>(raw: string): T[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function decodeFeedCursor(raw?: string | null): DecodedFeedCursor | null {
  if (!raw) return null;
  try {
    const text = Buffer.from(raw, 'base64url').toString('utf8');
    const parsed = JSON.parse(text) as DecodedFeedCursor;
    if (parsed && typeof parsed.createdAt === 'string' && typeof parsed.recordId === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function buildFilterClause(filter: RunFeedFilter, whereClauses: string[]): void {
  if (filter === 'INCLUDE') {
    whereClauses.push("cf.decision = 'INCLUDE' AND cf.outcomeStatus != 'NOT_ASSESSED'");
  } else if (filter === 'EXCLUDE') {
    whereClauses.push("cf.decision = 'EXCLUDE' AND cf.outcomeStatus != 'NOT_ASSESSED'");
  } else if (filter === 'NOT_ASSESSED') {
    whereClauses.push("cf.outcomeStatus = 'NOT_ASSESSED'");
  } else if (filter === 'NEEDS_HUMAN') {
    whereClauses.push('cf.needsHuman = 1');
  } else if (filter === 'VALID') {
    whereClauses.push("cf.codingStatus = 'VALID'");
  } else if (filter === 'INVALID') {
    whereClauses.push("cf.codingStatus = 'INVALID'");
  } else if (filter === 'CUTOFF') {
    whereClauses.push("cf.codingStatus = 'CUTOFF'");
  } else if (filter === 'UNVERIFIED_QUOTE') {
    whereClauses.push(
      `EXISTS (
         SELECT 1 FROM json_each(cf.quoteChecksJson) qc
         WHERE json_extract(qc.value, '$.quote') IS NOT NULL
           AND length(trim(json_extract(qc.value, '$.quote'))) > 0
           AND (json_extract(qc.value, '$.quoteVerified') = 0 OR json_extract(qc.value, '$.quoteVerified') IS FALSE)
       )`
    );
  }
}

function buildOrderByClause(sort: RunFeedSort): string {
  if (sort === 'LATENCY') {
    return 'cf.durationMs DESC, cf.createdAt DESC, cf.recordId DESC';
  }
  if (sort === 'TOKENS') {
    return '(cf.inputTokens + cf.outputTokens + cf.thinkingTokens) DESC, cf.createdAt DESC, cf.recordId DESC';
  }
  return 'cf.createdAt DESC, cf.recordId DESC';
}

export function queryRunFeedItems(
  sqlite: Database.Database,
  projectId: string,
  runId: string,
  limitOrOptions: number | RunFeedOptions = 50
): RunFeedItem[] {
  const options: RunFeedOptions =
    typeof limitOrOptions === 'number'
      ? { limit: limitOrOptions }
      : (limitOrOptions ?? {});
  const limit = options.limit ?? 50;
  const filter = options.filter ?? 'ALL';
  const cursor = options.cursor ?? null;
  const sort = options.sort ?? 'TIME';

  const whereClauses: string[] = ['1 = 1'];
  const params: unknown[] = [projectId, runId, projectId, runId];

  buildFilterClause(filter, whereClauses);

  const searchCond = buildRunFeedSearchCondition(options.query ?? '');
  if (searchCond.sql) {
    whereClauses.push(searchCond.sql);
    params.push(...searchCond.params);
  }

  const decodedCursor = decodeFeedCursor(cursor);
  if (decodedCursor) {
    whereClauses.push('(cf.createdAt < ? OR (cf.createdAt = ? AND cf.recordId < ?))');
    params.push(decodedCursor.createdAt, decodedCursor.createdAt, decodedCursor.recordId);
  }

  const sql = `
    WITH latest_sr AS (
      SELECT *,
        ROW_NUMBER() OVER (
          PARTITION BY record_id
          ORDER BY created_at DESC, rowid DESC
        ) AS rn
      FROM stage_results
      WHERE project_id = ? AND run_id = ?
    ),
    combined_feed AS (
      SELECT
        sr.record_id as recordId,
        sr.llm_call_id as llmCallId,
        COALESCE(r.title, sr.record_id) as title,
        r.year as year,
        COALESCE(r.abstract, '') as abstract,
        CASE
          WHEN sr.outcome_status = 'NOT_ASSESSED' THEN NULL
          ELSE COALESCE(sr.decision, 'INCLUDE')
        END as decision,
        COALESCE(sr.outcome_status, 'ASSESSED') as outcomeStatus,
        sr.error_code as errorCode,
        CASE
          WHEN sr.stage = 'STAGE_4' THEN
            CASE
              WHEN sr.outcome_status = 'NOT_ASSESSED' THEN 'NOT_ASSESSED'
              WHEN sr.needs_human_reasons_json LIKE '%OUTPUT_TOKEN_CUTOFF%' OR c.warning = 'OUTPUT_TOKEN_CUTOFF' THEN 'CUTOFF'
              WHEN cr.status = 'INVALID' OR (c.status IS NOT NULL AND c.status != 'completed') THEN 'INVALID'
              ELSE 'VALID'
            END
          ELSE NULL
        END as codingStatus,
        COALESCE(c.segments, 1) as segments,
        sr.primary_code as primaryCode,
        sr.all_codes_json as allCodesJson,
        sr.needs_human as needsHuman,
        sr.needs_human_reasons_json as needsHumanReasonsJson,
        sr.quote_checks_json as quoteChecksJson,
        COALESCE(c.duration_ms, 0) as durationMs,
        COALESCE(c.input_tokens, 0) as inputTokens,
        COALESCE(c.output_tokens, 0) as outputTokens,
        COALESCE(c.thinking_tokens, 0) as thinkingTokens,
        COALESCE(c.cost_usd, 0) as costUsd,
        sr.created_at as createdAt
      FROM latest_sr sr
      LEFT JOIN llm_calls c ON c.id = sr.llm_call_id AND c.project_id = sr.project_id
      LEFT JOIN records r ON r.id = sr.record_id AND r.project_id = sr.project_id
      LEFT JOIN coding_records cr ON cr.project_id = sr.project_id AND cr.llm_audit_log_id = sr.llm_call_id
      WHERE sr.rn = 1

      UNION ALL

      SELECT
        j.record_id as recordId,
        c.id as llmCallId,
        COALESCE(r.title, j.record_id) as title,
        r.year as year,
        COALESCE(r.abstract, '') as abstract,
        NULL as decision,
        'NOT_ASSESSED' as outcomeStatus,
        COALESCE(j.last_error_code, c.error_code, 'SCHEMA_VALIDATION_FAILED') as errorCode,
        'NOT_ASSESSED' as codingStatus,
        COALESCE(c.segments, 1) as segments,
        NULL as primaryCode,
        '[]' as allCodesJson,
        1 as needsHuman,
        CASE
          WHEN COALESCE(j.last_error_code, c.error_code) IS NOT NULL
            THEN json_array(COALESCE(j.last_error_code, c.error_code))
          ELSE '["SCHEMA_VALIDATION_FAILED"]'
        END as needsHumanReasonsJson,
        '[]' as quoteChecksJson,
        COALESCE(c.duration_ms, 0) as durationMs,
        COALESCE(c.input_tokens, 0) as inputTokens,
        COALESCE(c.output_tokens, 0) as outputTokens,
        COALESCE(c.thinking_tokens, 0) as thinkingTokens,
        COALESCE(c.cost_usd, 0) as costUsd,
        COALESCE(c.created_at, j.updated_at) as createdAt
      FROM jobs j
      INNER JOIN runs rn ON rn.id = j.run_id AND rn.project_id = j.project_id
      LEFT JOIN records r ON r.id = j.record_id AND r.project_id = j.project_id
      LEFT JOIN llm_calls c ON c.project_id = j.project_id AND c.id = (
        SELECT c2.id FROM llm_calls c2
        WHERE c2.project_id = j.project_id AND c2.job_id = j.id
        ORDER BY c2.attempt_number DESC, c2.created_at DESC
        LIMIT 1
      )
      WHERE j.project_id = ? AND j.run_id = ?
        AND rn.stage = 'STAGE_4'
        AND j.status = 'FAILED'
        AND NOT EXISTS (
          SELECT 1 FROM stage_results sr2
          WHERE sr2.project_id = j.project_id AND sr2.run_id = j.run_id AND sr2.record_id = j.record_id
        )
    )
    SELECT * FROM combined_feed cf
    WHERE ${whereClauses.join(' AND ')}
    ORDER BY ${buildOrderByClause(sort)}
    LIMIT ?
  `;
  params.push(limit);

  const rows = sqlite.prepare(sql).all(...params) as FeedRow[];

  return rows.map((row) => {
    const allCodes = parseJsonArray<string>(row.allCodesJson);
    const needsHumanReasons = parseJsonArray<string>(row.needsHumanReasonsJson);
    const quotes = parseJsonArray<ParsedQuoteCheck>(row.quoteChecksJson).filter(
      (q) => typeof q.quote === 'string' && q.quote.trim().length > 0
    );
    const verifiedQuotesCount = quotes.filter((q) => Boolean(q.quoteVerified)).length;
    const firstQuote = quotes[0]?.quote?.trim() ?? null;
    const unverifiedQuote = quotes.find((q) => !q.quoteVerified)?.quote?.trim() ?? null;
    const outcomeStatus = row.outcomeStatus ?? 'ASSESSED';

    return {
      recordId: row.recordId,
      llmCallId: row.llmCallId ?? null,
      title: row.title,
      year: row.year,
      abstract: row.abstract || null,
      decision: outcomeStatus === 'NOT_ASSESSED' ? null : (row.decision ?? 'INCLUDE'),
      outcomeStatus,
      errorCode: row.errorCode ?? null,
      codingStatus: row.codingStatus ?? null,
      segments: Number(row.segments ?? 1),
      primaryCode: row.primaryCode,
      allCodes,
      needsHuman: row.needsHuman === 1,
      needsHumanReasons,
      verifiedQuotesCount,
      totalQuotesCount: quotes.length,
      firstQuote,
      unverifiedQuote,
      durationMs: row.durationMs,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      thinkingTokens: row.thinkingTokens,
      costUsd: row.costUsd,
      createdAt: row.createdAt,
    };
  });
}
