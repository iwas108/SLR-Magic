export const CURRENT_EXTRACTOR_VERSION = 2;
export const CURRENT_VERIFIER_VERSION = 4;

export interface ReverifyQuotesPreviewDto {
  readonly totalStageResults: number;
  readonly totalPdfs: number;
  readonly alreadyReverifiedCount: number;
}

export interface ReverifyFailureItem {
  readonly fileId: string;
  readonly recordId: string;
  readonly filename: string;
  readonly reason: 'missing on disk' | 'no text layer' | 'extraction error';
}

export interface ReverifyMatchBreakdown {
  readonly exact: number;
  readonly normalised: number;
  readonly fuzzy: number;
  readonly unverified: number;
  readonly checkInPdf: number;
}

export interface ReverifyQuotesResultDto {
  readonly mode?: 'DRY_RUN' | 'APPLY';
  readonly totalStageResults: number;
  readonly processedCount?: number;
  readonly totalPdfs: number;
  readonly unverifiedToVerified: number;
  readonly verifiedToUnverified: number;
  readonly unchanged: number;
  readonly recordsNeedingReviewBefore: number;
  readonly recordsNeedingReviewAfter: number;
  readonly unverifiedQuoteRowsBefore?: number;
  readonly unverifiedQuoteRowsVerifiedUnderV4?: number;
  readonly needsHumanTrueToFalseCount?: number;
  readonly soleUnverifiedQuoteCount?: number;
  readonly coOccurringUnverifiedQuoteCount?: number;
  readonly matchBreakdown?: ReverifyMatchBreakdown;
  readonly failures?: ReadonlyArray<ReverifyFailureItem>;
  readonly verifierVersion?: number;
  readonly fallbackCount?: number;
}

export interface RawStageResultRow {
  readonly id: string;
  readonly project_id: string;
  readonly run_id: string;
  readonly record_id: string;
  readonly stage: string;
  readonly payload_json: string;
  readonly needs_human: number;
  readonly needs_human_reasons_json: string;
  readonly quote_checks_json: string;
}
