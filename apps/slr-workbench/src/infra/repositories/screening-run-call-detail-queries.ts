import type Database from 'better-sqlite3';
import type { QuoteLengthWarning, ScreeningDecision, ScreeningStage, ServiceTier } from '@/domain/screening/types';
import type {
  LlmCallAttemptDto,
  RunCallDetailQuoteDto,
  RunCallDetailRecord,
} from '@/application/use-cases/run-call-detail-dto';
import { parseJsonArray, type ParsedQuoteCheck } from './screening-run-feed-queries';

interface RawCallDetailRow {
  readonly callId: string; readonly runId: string; readonly projectId: string;
  readonly jobId: string; readonly recordId: string; readonly recordTitle: string;
  readonly recordYear: number | null; readonly stage: ScreeningStage;
  readonly attemptNumber: number; readonly status: string;
  readonly errorCode: string | null; readonly errorMessage: string | null;
  readonly warning: string | null; readonly modelId: string;
  readonly serviceTier: string | null; readonly runServiceTier: string | null;
  readonly thinkingLevel: string; readonly maxOutputTokens: number | null;
  readonly runMaxOutputTokens: number | null; readonly streamed: number | boolean;
  readonly runStream: number | boolean; readonly segments: number | null;
  readonly protocolVersionId: string; readonly protocolSemver: string | null;
  readonly protocolHash: string | null; readonly stageFingerprintsJson: string | null;
  readonly requestHash: string; readonly codingPromptHash: string | null;
  readonly inputMethod: string | null; readonly pdfSha256: string | null;
  readonly derivativeId: string | null; readonly originalFileSha256: string | null;
  readonly uploadedFileSha256: string | null;
  readonly durationMs: number; readonly inputTokens: number;
  readonly outputTokens: number; readonly thinkingTokens: number;
  readonly cachedTokens: number; readonly costUsd: number;
  readonly rawResponseText: string; readonly createdAt: string;
  readonly srDecision: ScreeningDecision | null; readonly srPrimaryCode: string | null;
  readonly srAllCodesJson: string | null; readonly srQaTotal: number | null;
  readonly srQaBand: string | null; readonly srNeedsHuman: number | null;
  readonly srNeedsHumanReasonsJson: string | null; readonly srQuoteChecksJson: string | null;
  readonly srOutcomeStatus: string | null; readonly srErrorCode: string | null;
  readonly srPayloadJson: string | null; readonly srDerivedJson: string | null; readonly crStatus: string | null;
  readonly crValidationJson: string | null; readonly crPayloadJson: string | null;
  readonly jobStatus: string | null; readonly jobErrorCode: string | null; readonly jobLastError: string | null;
}

const CALL_DETAIL_SELECT_SQL = `
  SELECT
    c.id as callId, c.run_id as runId, c.project_id as projectId, c.job_id as jobId,
    c.record_id as recordId, COALESCE(r.title, c.record_id) as recordTitle, r.year as recordYear,
    rn.stage as stage, c.attempt_number as attemptNumber, c.status as status,
    c.error_code as errorCode, c.error_message as errorMessage, c.warning as warning,
    c.model_id as modelId, c.service_tier as serviceTier, rn.service_tier as runServiceTier,
    c.thinking_level as thinkingLevel, c.max_output_tokens as maxOutputTokens,
    rn.max_output_tokens as runMaxOutputTokens, c.streamed as streamed, rn.stream as runStream,
    c.segments as segments, rn.protocol_version_id as protocolVersionId,
    pv.semver as protocolSemver, pv.content_sha256 as protocolHash,
    pv.stage_fingerprints_json as stageFingerprintsJson, c.request_hash as requestHash,
    cr.prompt_hash as codingPromptHash, c.input_method as inputMethod, c.pdf_sha256 as pdfSha256,
    c.derivative_id as derivativeId, c.original_file_sha256 as originalFileSha256,
    c.uploaded_file_sha256 as uploadedFileSha256,
    c.duration_ms as durationMs, c.input_tokens as inputTokens, c.output_tokens as outputTokens,
    c.thinking_tokens as thinkingTokens, c.cached_tokens as cachedTokens, c.cost_usd as costUsd,
    c.raw_response_text as rawResponseText, c.created_at as createdAt,
    sr.decision as srDecision, sr.primary_code as srPrimaryCode, sr.all_codes_json as srAllCodesJson,
    sr.qa_total as srQaTotal, sr.qa_band as srQaBand, sr.needs_human as srNeedsHuman,
    sr.needs_human_reasons_json as srNeedsHumanReasonsJson, sr.quote_checks_json as srQuoteChecksJson,
    sr.outcome_status as srOutcomeStatus, sr.error_code as srErrorCode,
    sr.payload_json as srPayloadJson, sr.derived_json as srDerivedJson, cr.status as crStatus,
    cr.validation_json as crValidationJson, cr.payload_json as crPayloadJson,
    j.status as jobStatus, j.last_error_code as jobErrorCode, j.last_error as jobLastError
  FROM llm_calls c
  INNER JOIN runs rn ON rn.id = c.run_id AND rn.project_id = c.project_id
  LEFT JOIN protocol_versions pv ON pv.id = rn.protocol_version_id AND pv.project_id = c.project_id
  LEFT JOIN records r ON r.id = c.record_id AND r.project_id = c.project_id
  LEFT JOIN jobs j ON j.id = c.job_id AND j.project_id = c.project_id
  LEFT JOIN stage_results sr ON sr.id = (
    SELECT sr2.id FROM stage_results sr2
    WHERE sr2.project_id = c.project_id AND sr2.run_id = c.run_id AND sr2.record_id = c.record_id
    ORDER BY sr2.created_at DESC, sr2.rowid DESC
    LIMIT 1
  )
  LEFT JOIN coding_records cr ON cr.project_id = c.project_id AND cr.llm_audit_log_id = c.id
`;

function tryParseJsonObject(raw: string | null | undefined): {
  readonly valid: boolean;
  readonly value: Record<string, unknown> | null;
} {
  if (!raw || raw.trim().length === 0) return { valid: false, value: null };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { valid: true, value: parsed as Record<string, unknown> };
    }
    return { valid: true, value: { value: parsed } };
  } catch {
    return { valid: false, value: null };
  }
}

function deriveCodingStatus(
  row: RawCallDetailRow,
  isCutoff: boolean,
  validJson: boolean
): 'VALID' | 'INVALID' | 'CUTOFF' | 'NOT_ASSESSED' | null {
  if (row.stage !== 'STAGE_4') return null;
  if (isCutoff) return 'CUTOFF';
  if (row.srOutcomeStatus === 'NOT_ASSESSED') return 'NOT_ASSESSED';
  if (
    row.crStatus === null &&
    (row.status !== 'completed' ||
      row.jobStatus === 'FAILED' ||
      row.jobStatus === 'CANCELLED' ||
      !validJson ||
      Boolean(row.errorCode) ||
      Boolean(row.jobErrorCode))
  ) {
    return 'NOT_ASSESSED';
  }
  if (row.crStatus === 'INVALID' || row.status !== 'completed' || row.jobStatus === 'FAILED' || !validJson) {
    return 'INVALID';
  }
  return 'VALID';
}

function mapRawCallDetailRow(row: RawCallDetailRow): RunCallDetailRecord {
  const rawJsonCheck = tryParseJsonObject(row.rawResponseText);
  const stagePayloadCheck = tryParseJsonObject(row.crPayloadJson ?? row.srPayloadJson);
  const srPayloadObj = tryParseJsonObject(row.srPayloadJson).value;
  const srDetail =
    srPayloadObj && typeof srPayloadObj.detail === 'string' && srPayloadObj.detail.trim().length > 0
      ? srPayloadObj.detail.trim()
      : null;
  const parsedPayload =
    srPayloadObj?.absent === true
      ? (rawJsonCheck.value ?? stagePayloadCheck.value)
      : (stagePayloadCheck.value ?? rawJsonCheck.value);
  const srDerivedObj = tryParseJsonObject(row.srDerivedJson).value;
  const quoteLengthWarnings = Array.isArray(srDerivedObj?.quoteLengthWarnings)
    ? (srDerivedObj.quoteLengthWarnings as QuoteLengthWarning[])
    : undefined;
  const allCodes = row.srAllCodesJson ? parseJsonArray<string>(row.srAllCodesJson) : [];
  const needsHumanReasons = row.srNeedsHumanReasonsJson
    ? parseJsonArray<string>(row.srNeedsHumanReasonsJson)
    : [];
  const isCutoff =
    needsHumanReasons.includes('OUTPUT_TOKEN_CUTOFF') || row.warning === 'OUTPUT_TOKEN_CUTOFF';
  const codingStatus = deriveCodingStatus(row, isCutoff, rawJsonCheck.valid);

  const validationObj = tryParseJsonObject(row.crValidationJson).value;
  const codingValidationFlags = Array.isArray(validationObj?.flags)
    ? (validationObj.flags as Array<{ fieldId?: string; rule: string; message: string; severity: string }>)
    : [];

  const rawQuotes = row.srQuoteChecksJson
    ? parseJsonArray<ParsedQuoteCheck & { criterionCode?: string; location?: string; page?: number | null; matchType?: string }>(row.srQuoteChecksJson)
    : [];
  const quotes: RunCallDetailQuoteDto[] = rawQuotes
    .filter((q) => typeof q.quote === 'string' && q.quote.trim().length > 0)
    .map((q, idx) => ({
      id: `E${idx + 1}`,
      criterionCode: q.criterionCode,
      quote: q.quote!.trim(),
      location: q.location ?? null,
      page: q.page ?? null,
      verified: Boolean(q.quoteVerified),
      matchType: q.matchType,
    }));

  const verifiedQuotesCount = quotes.filter((q) => q.verified).length;
  const fullProtocolHash = row.protocolHash ?? '';
  const stageFpObj = tryParseJsonObject(row.stageFingerprintsJson).value;
  const stageFpHash =
    stageFpObj && typeof stageFpObj[row.stage] === 'string' ? (stageFpObj[row.stage] as string) : null;

  const isTechFailure =
    row.srOutcomeStatus === 'NOT_ASSESSED' ||
    codingStatus === 'NOT_ASSESSED' ||
    codingStatus === 'CUTOFF' ||
    (!row.srOutcomeStatus &&
      !row.crStatus &&
      (row.status !== 'completed' ||
        row.jobStatus === 'FAILED' ||
        row.jobStatus === 'CANCELLED' ||
        Boolean(row.errorCode) ||
        Boolean(row.jobErrorCode)));
  const outcomeStatus: 'ASSESSED' | 'NOT_ASSESSED' = isTechFailure ? 'NOT_ASSESSED' : 'ASSESSED';

  return {
    callId: row.callId, runId: row.runId, projectId: row.projectId, jobId: row.jobId,
    recordId: row.recordId, recordTitle: row.recordTitle, recordYear: row.recordYear,
    stage: row.stage, attemptNumber: Number(row.attemptNumber ?? 1), status: row.status,
    errorCode: row.errorCode ?? row.srErrorCode ?? row.jobErrorCode ?? null,
    errorMessage: row.errorMessage ?? srDetail ?? row.jobLastError ?? null,
    warning: row.warning ?? null, modelId: row.modelId,
    serviceTier: (row.serviceTier ?? row.runServiceTier ?? 'standard') as ServiceTier,
    thinkingLevel: row.thinkingLevel,
    maxOutputTokens: row.maxOutputTokens ?? row.runMaxOutputTokens ?? null,
    streamed: Boolean(row.streamed) || Boolean(row.runStream),
    segments: Number(row.segments ?? 1),
    protocolVersionId: row.protocolVersionId, protocolSemver: row.protocolSemver ?? '1.0.0',
    protocolHash: fullProtocolHash, protocolHashShort: fullProtocolHash ? fullProtocolHash.slice(0, 8) : '',
    requestHash: row.requestHash, promptHash: row.codingPromptHash || stageFpHash || null,
    inputMethod: row.inputMethod ?? null, pdfSha256: row.pdfSha256 ?? null,
    derivativeId: row.derivativeId ?? null,
    originalFileSha256: row.originalFileSha256 ?? null,
    uploadedFileSha256: row.uploadedFileSha256 ?? null,
    durationMs: Number(row.durationMs ?? 0), inputTokens: Number(row.inputTokens ?? 0),
    outputTokens: Number(row.outputTokens ?? 0), thinkingTokens: Number(row.thinkingTokens ?? 0),
    cachedTokens: Number(row.cachedTokens ?? 0), costUsd: Number(row.costUsd ?? 0),
    rawResponseText: row.rawResponseText ?? '', isValidJson: rawJsonCheck.valid,
    parsedPayload, decision: outcomeStatus === 'NOT_ASSESSED' ? null : (row.srDecision ?? null),
    primaryCode: outcomeStatus === 'NOT_ASSESSED' ? null : (row.srPrimaryCode ?? null),
    allCodes: outcomeStatus === 'NOT_ASSESSED' ? [] : allCodes,
    qaTotal: outcomeStatus === 'NOT_ASSESSED' ? null : (typeof row.srQaTotal === 'number' ? row.srQaTotal : null),
    qaBand: outcomeStatus === 'NOT_ASSESSED' ? null : (row.srQaBand ?? null),
    needsHuman: row.srNeedsHuman === 1 || isCutoff,
    needsHumanReasons, outcomeStatus, codingStatus, codingValidationFlags, quotes,
    ...(quoteLengthWarnings && quoteLengthWarnings.length > 0 ? { quoteLengthWarnings } : {}),
    verifiedQuotesCount, totalQuotesCount: quotes.length, createdAt: row.createdAt,
  };
}

export function queryRunCallDetailById(
  sqlite: Database.Database,
  projectId: string,
  runId: string,
  callId: string
): RunCallDetailRecord | null {
  const row = sqlite
    .prepare(`${CALL_DETAIL_SELECT_SQL} WHERE c.project_id = ? AND c.run_id = ? AND c.id = ? LIMIT 1`)
    .get(projectId, runId, callId) as RawCallDetailRow | undefined;
  return row ? mapRawCallDetailRow(row) : null;
}

export function queryLatestRunCallDetailByRecord(
  sqlite: Database.Database,
  projectId: string,
  runId: string,
  recordId: string
): RunCallDetailRecord | null {
  const row = sqlite
    .prepare(
      `${CALL_DETAIL_SELECT_SQL} WHERE c.project_id = ? AND c.run_id = ? AND c.record_id = ? ORDER BY c.attempt_number DESC, c.created_at DESC LIMIT 1`
    )
    .get(projectId, runId, recordId) as RawCallDetailRow | undefined;
  return row ? mapRawCallDetailRow(row) : null;
}

export function queryRunCallAttemptsForRecord(
  sqlite: Database.Database,
  projectId: string,
  runId: string,
  recordId: string
): LlmCallAttemptDto[] {
  const rows = sqlite
    .prepare(
      `SELECT id, attempt_number as attemptNumber, status, error_code as errorCode,
              error_message as errorMessage, warning, duration_ms as durationMs,
              input_tokens as inputTokens, output_tokens as outputTokens,
              thinking_tokens as thinkingTokens, cached_tokens as cachedTokens,
              cost_usd as costUsd, streamed, segments, created_at as createdAt
       FROM llm_calls
       WHERE project_id = ? AND run_id = ? AND record_id = ?
       ORDER BY attempt_number ASC, created_at ASC`
    )
    .all(projectId, runId, recordId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    attemptNumber: Number(r.attemptNumber ?? 1),
    status: String(r.status ?? 'completed'),
    errorCode: (r.errorCode ?? null) as string | null,
    errorMessage: (r.errorMessage ?? null) as string | null,
    warning: (r.warning ?? null) as string | null,
    durationMs: Number(r.durationMs ?? 0),
    inputTokens: Number(r.inputTokens ?? 0),
    outputTokens: Number(r.outputTokens ?? 0),
    thinkingTokens: Number(r.thinkingTokens ?? 0),
    cachedTokens: Number(r.cachedTokens ?? 0),
    costUsd: Number(r.costUsd ?? 0),
    streamed: Boolean(r.streamed),
    segments: Number(r.segments ?? 1),
    createdAt: String(r.createdAt ?? ''),
  }));
}
