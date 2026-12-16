export type TechnicalOutcomeStatus = 'ASSESSED' | 'NOT_ASSESSED';

export const TECHNICAL_OUTCOME_STATUSES: readonly TechnicalOutcomeStatus[] = [
  'ASSESSED',
  'NOT_ASSESSED',
] as const;

export type TechnicalErrorCode =
  | 'PDF_LIMIT_EXCEEDED'
  | 'PDF_MISSING_ON_DISK'
  | 'PDF_EXTRACTION_FAILED'
  | 'PDF_WRONG_FILE'
  | 'OUTPUT_TOKEN_CUTOFF'
  | 'LLM_TIMEOUT'
  | 'LLM_HTTP_ERROR'
  | 'PARSE_FAILED'
  | 'SCHEMA_VALIDATION_FAILED'
  | 'STAGE4_NEEDS_PDF'
  | 'PDF_LIMIT_EXCEEDED_AFTER_OPTIMIZATION'
  | 'DERIVATIVE_VALIDATION_FAILED';

export const TECHNICAL_ERROR_CODES: readonly TechnicalErrorCode[] = [
  'PDF_LIMIT_EXCEEDED',
  'PDF_MISSING_ON_DISK',
  'PDF_EXTRACTION_FAILED',
  'PDF_WRONG_FILE',
  'OUTPUT_TOKEN_CUTOFF',
  'LLM_TIMEOUT',
  'LLM_HTTP_ERROR',
  'PARSE_FAILED',
  'SCHEMA_VALIDATION_FAILED',
  'STAGE4_NEEDS_PDF',
  'PDF_LIMIT_EXCEEDED_AFTER_OPTIMIZATION',
  'DERIVATIVE_VALIDATION_FAILED',
] as const;

export function isTechnicalErrorCode(value: unknown): value is TechnicalErrorCode {
  return typeof value === 'string' && (TECHNICAL_ERROR_CODES as readonly string[]).includes(value);
}

export interface QuoteLengthWarning {
  readonly code: 'QUOTE_OVER_LIMIT';
  readonly itemKey: string;
  readonly quoteIndex: number;
  readonly wordCount: number;
  readonly maxQuoteWords: number;
}
