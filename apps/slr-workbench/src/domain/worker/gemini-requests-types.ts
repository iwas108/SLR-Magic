export type GeminiRequestKind =
  | 'CONNECTION_TEST'
  | 'REFRESH_MODELS'
  | 'RETRIEVAL_TEST_PDFISH'
  | 'RETRIEVAL_PREVIEW_PDFISH'
  | 'RETRIEVAL_IMPORT_PDFISH'
  | 'RETRIEVAL_LOOKUP_PDFISH'
  | 'RETRIEVAL_PUSH_PDFISH_QUEUE'
  | 'RETRIEVAL_BATCH_UNPAYWALL'
  | 'RETRIEVAL_LOOKUP_UNPAYWALL'
  | 'RETRIEVAL_SCAN_FOLDER'
  | 'RETRIEVAL_ACCEPT_PROPOSALS'
  | 'RETRIEVAL_RESCAN_RECORD'
  | 'RETRIEVAL_ATTACH_MANUAL'
  | 'RETRIEVAL_RUN_CHECKS'
  | 'RETRIEVAL_RERUN_ALL_CHECKS'
  | 'RETRIEVAL_REEXTRACT_V2'
  | 'RETRIEVAL_REEXTRACT_V3'
  | 'IDENTIFICATION_DEDUPE_CHECK'
  | 'SCREENING_REVERIFY_QUOTES'
  | 'SNOWBALL_FETCH_SECOND_SOURCE';

export const GEMINI_REQUEST_KINDS: readonly GeminiRequestKind[] = [
  'CONNECTION_TEST',
  'REFRESH_MODELS',
  'RETRIEVAL_TEST_PDFISH',
  'RETRIEVAL_PREVIEW_PDFISH',
  'RETRIEVAL_IMPORT_PDFISH',
  'RETRIEVAL_LOOKUP_PDFISH',
  'RETRIEVAL_PUSH_PDFISH_QUEUE',
  'RETRIEVAL_BATCH_UNPAYWALL',
  'RETRIEVAL_LOOKUP_UNPAYWALL',
  'RETRIEVAL_SCAN_FOLDER',
  'RETRIEVAL_ACCEPT_PROPOSALS',
  'RETRIEVAL_RESCAN_RECORD',
  'RETRIEVAL_ATTACH_MANUAL',
  'RETRIEVAL_RUN_CHECKS',
  'RETRIEVAL_RERUN_ALL_CHECKS',
  'RETRIEVAL_REEXTRACT_V2',
  'RETRIEVAL_REEXTRACT_V3',
  'IDENTIFICATION_DEDUPE_CHECK',
  'SCREENING_REVERIFY_QUOTES',
  'SNOWBALL_FETCH_SECOND_SOURCE',
] as const;

export type GeminiRequestStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'DONE'
  | 'FAILED'
  | 'CANCELLED';

export const GEMINI_REQUEST_STATUSES: readonly GeminiRequestStatus[] = [
  'QUEUED',
  'RUNNING',
  'DONE',
  'FAILED',
  'CANCELLED',
] as const;

export interface GeminiRequestRecord {
  readonly id: string;
  readonly projectId: string | null;
  readonly kind: GeminiRequestKind;
  readonly payloadJson: string;
  readonly status: GeminiRequestStatus;
  readonly resultJson: string | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly createdAt: string;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  readonly claimedBy: string | null;
  readonly claimedAt: string | null;
}

export interface ConnectionTestRequestPayload {
  readonly modelId: string;
  readonly serviceTier: 'standard' | 'flex';
  readonly thinkingLevel: 'OFF' | 'LOW' | 'MEDIUM' | 'HIGH';
}

export interface RefreshModelsRequestPayload {
  readonly force?: boolean;
}

export interface DedupeCheckRequestPayload {
  readonly threshold?: number;
  readonly batchSize?: number;
}

export interface ReverifyQuotesRequestPayload {
  readonly runId: string;
  readonly mode: 'DRY_RUN' | 'APPLY';
  readonly offset?: number;
  readonly limit?: number;
}
