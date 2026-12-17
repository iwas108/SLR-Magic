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
  readonly matchBreakdown?: {
    readonly exact: number;
    readonly normalised: number;
    readonly fuzzy: number;
    readonly unverified: number;
    readonly checkInPdf: number;
  };
  readonly failures?: ReadonlyArray<ReverifyFailureItem>;
  readonly verifierVersion?: number;
  readonly fallbackCount?: number;
}
