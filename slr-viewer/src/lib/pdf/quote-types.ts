export type ExclusionCode =
  | 'NONE'
  | 'EC-1'
  | 'EC-2'
  | 'EC-3'
  | 'EC-4'
  | 'EC-5'
  | 'EC-6'
  | 'EC-7'
  | 'EC-8'
  | 'EC-9';

export type QaItemCode =
  | 'QA-1'
  | 'QA-2'
  | 'QA-3'
  | 'QA-4'
  | 'QA-5'
  | 'QA-6'
  | 'QA-7'
  | 'QA-8';

export type QuoteCriterionCode = ExclusionCode | QaItemCode;

export type CriterionViolationStatus = 'VIOLATED' | 'NOT_VIOLATED';

export type QuoteMatchType =
  | 'EXACT'
  | 'FUZZY'
  | 'ELLIPSIS'
  | 'NORMALISED'
  | 'UNVERIFIED'
  | 'NOT_REQUIRED'
  | 'CHECK_IN_PDF_VISUAL'
  | 'TABLE_CELLS';

export interface QuoteCheckResult {
  readonly criterionCode: QuoteCriterionCode;
  readonly quote: string;
  readonly location?: string;
  readonly quoteVerified: boolean;
  readonly matchType: QuoteMatchType;
  readonly similarityScore: number;
  readonly page: number | null;
  readonly matchStart?: number | null;
  readonly matchEnd?: number | null;
}
