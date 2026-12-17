import type { ScreeningStage } from './types';

export type BatchFallbackTier = 'flex' | 'standard';

export type BatchJobState =
  | 'SUBMITTING'
  | 'PENDING'
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'INGESTED';

export type BatchSubmissionPhase =
  | 'PREPARING'
  | 'UPLOADING_PDFS'
  | 'UPLOADING_JSONL'
  | 'CREATING_BATCH';

export interface BatchSubmissionProgress {
  readonly phase: BatchSubmissionPhase;
  readonly totalRecords: number;
  readonly processedRecords: number;
  readonly uploadedPdfCount: number;
  readonly reusedPdfCount: number;
  readonly skippedCount: number;
  readonly uploadedBytes: number;
  readonly totalBytes: number;
  readonly concurrency?: number;
  readonly startedAt: string;
  readonly updatedAt: string;
}

export interface BatchUploadedFileRef {
  readonly recordId: string;
  readonly fileName: string;
  readonly fileUri: string;
  readonly uploadedAt: string;
  readonly originalFileSha256: string | null;
  readonly uploadedFileSha256: string | null;
  readonly derivativeId: string | null;
}

export interface BatchJobRecord {
  readonly id: string;
  readonly projectId: string;
  readonly runId: string;
  readonly batchName: string | null;
  readonly stage: ScreeningStage;
  readonly state: BatchJobState;
  readonly inputFileName: string | null;
  readonly outputFileName: string | null;
  readonly uploadedPdfFiles: readonly BatchUploadedFileRef[];
  readonly requestCount: number;
  readonly succeededCount: number;
  readonly failedCount: number;
  readonly submittedAt: string | null;
  readonly completedAt: string | null;
  readonly lastPolledAt: string | null;
  readonly errorMessage: string | null;
  readonly filesDeletedAt: string | null;
  readonly submissionProgress?: BatchSubmissionProgress | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
