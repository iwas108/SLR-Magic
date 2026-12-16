import type { QuoteLengthWarning, ScreeningDecision, ScreeningStage, ServiceTier } from './types';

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

export interface LlmCallAttemptDto {
  readonly id: string;
  readonly attemptNumber: number;
  readonly status: string;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly warning: string | null;
  readonly durationMs: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly thinkingTokens: number;
  readonly cachedTokens: number;
  readonly costUsd: number;
  readonly streamed: boolean;
  readonly segments: number;
  readonly createdAt: string;
}

export interface RunCallDetailQuoteDto {
  readonly id?: string;
  readonly criterionCode?: string;
  readonly quote: string;
  readonly location?: string | null;
  readonly page?: number | null;
  readonly verified: boolean;
  readonly matchType?: string;
}

export interface RunCallDetailRecord {
  readonly callId: string;
  readonly runId: string;
  readonly projectId: string;
  readonly jobId: string;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly recordYear: number | null;
  readonly stage: ScreeningStage;
  readonly attemptNumber: number;
  readonly status: string;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly warning: string | null;
  readonly modelId: string;
  readonly serviceTier: ServiceTier | null;
  readonly thinkingLevel: string;
  readonly maxOutputTokens: number | null;
  readonly streamed: boolean;
  readonly segments: number;
  readonly protocolVersionId: string;
  readonly protocolSemver: string;
  readonly protocolHash: string;
  readonly protocolHashShort: string;
  readonly requestHash: string;
  readonly promptHash: string | null;
  readonly inputMethod: string | null;
  readonly pdfSha256: string | null;
  readonly derivativeId?: string | null;
  readonly originalFileSha256?: string | null;
  readonly uploadedFileSha256?: string | null;
  readonly durationMs: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly thinkingTokens: number;
  readonly cachedTokens: number;
  readonly costUsd: number;
  readonly rawResponseText: string;
  readonly isValidJson: boolean;
  readonly parsedPayload: Record<string, unknown> | null;
  readonly decision: ScreeningDecision | null;
  readonly primaryCode: string | null;
  readonly allCodes: readonly string[];
  readonly qaTotal: number | null;
  readonly qaBand: string | null;
  readonly needsHuman: boolean;
  readonly needsHumanReasons: readonly string[];
  readonly outcomeStatus?: 'ASSESSED' | 'NOT_ASSESSED';
  readonly codingStatus: 'VALID' | 'INVALID' | 'CUTOFF' | 'NOT_ASSESSED' | null;
  readonly codingValidationFlags: ReadonlyArray<{
    readonly fieldId?: string;
    readonly rule: string;
    readonly message: string;
    readonly severity: string;
  }>;
  readonly quotes: readonly RunCallDetailQuoteDto[];
  readonly quoteLengthWarnings?: readonly QuoteLengthWarning[];
  readonly verifiedQuotesCount: number;
  readonly totalQuotesCount: number;
  readonly createdAt: string;
  readonly blindLocked?: boolean;
}

export interface RunCallDetailDto extends RunCallDetailRecord {
  readonly attempts: readonly LlmCallAttemptDto[];
}

const VALID_RUN_FEED_FILTERS: ReadonlySet<string> = new Set<RunFeedFilter>([
  'ALL',
  'INCLUDE',
  'EXCLUDE',
  'NOT_ASSESSED',
  'NEEDS_HUMAN',
  'UNVERIFIED_QUOTE',
  'VALID',
  'INVALID',
  'CUTOFF',
]);

const VALID_RUN_FEED_SORTS: ReadonlySet<string> = new Set<RunFeedSort>([
  'TIME',
  'LATENCY',
  'TOKENS',
]);

export function isRunFeedFilter(val: unknown): val is RunFeedFilter {
  return typeof val === 'string' && VALID_RUN_FEED_FILTERS.has(val);
}

export function isRunFeedSort(val: unknown): val is RunFeedSort {
  return typeof val === 'string' && VALID_RUN_FEED_SORTS.has(val);
}

