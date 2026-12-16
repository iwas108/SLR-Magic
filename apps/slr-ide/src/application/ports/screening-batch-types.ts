import type { BuiltBatchJsonlEntry } from '@/domain/screening/batch-request-builder';
import type { BatchJobRecord } from '@/domain/screening/types';

export interface ScreeningBatchJobsPort {
  claimJobsForBatch?(projectId: string, jobIds: readonly string[], batchJobId: string, nowIso: string): void;
  requeueJobForLiveFallback?(projectId: string, jobId: string, nowIso: string): void;
  insertBatchJob?(projectId: string, batchJob: BatchJobRecord): void;
  updateBatchJob?(
    projectId: string,
    batchJobId: string,
    patch: Partial<
      Pick<
        BatchJobRecord,
        | 'batchName' | 'state' | 'inputFileName' | 'outputFileName' | 'uploadedPdfFiles'
        | 'requestCount' | 'succeededCount' | 'failedCount' | 'submittedAt' | 'completedAt'
        | 'lastPolledAt' | 'errorMessage' | 'filesDeletedAt' | 'submissionProgress' | 'updatedAt'
      >
    >
  ): void;
  findBatchJobById?(projectId: string, batchJobId: string): BatchJobRecord | null;
  listBatchJobsByRun?(projectId: string, runId: string): BatchJobRecord[];
}

export type RemoteBatchState =
  | 'JOB_STATE_PENDING'
  | 'JOB_STATE_RUNNING'
  | 'JOB_STATE_SUCCEEDED'
  | 'JOB_STATE_FAILED'
  | 'JOB_STATE_CANCELLED'
  | 'JOB_STATE_EXPIRED';

export interface BatchSubmitParams {
  readonly modelId: string;
  readonly displayName: string;
  readonly requests: readonly BuiltBatchJsonlEntry[];
  readonly onPhaseChange?: (phase: 'UPLOADING_JSONL' | 'CREATING_BATCH') => void;
}

export interface BatchSubmitResult {
  readonly batchName: string;
  readonly inputFileName: string;
  readonly state: RemoteBatchState;
}

export interface BatchStatusResult {
  readonly state: RemoteBatchState;
  readonly outputFileName?: string | null;
  readonly requestCount?: number;
  readonly succeededCount?: number;
  readonly failedCount?: number;
  readonly errorMessage?: string | null;
}

export interface BatchResultLine {
  readonly key: string;
  readonly response?: {
    readonly rawResponseText: string;
    readonly finishReason: string | null;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly thinkingTokens: number;
    readonly cachedTokens: number;
    readonly usageJson: string | null;
  } | null;
  readonly error?: {
    readonly code: number | string;
    readonly message: string;
  } | null;
}

export interface BatchLlmProviderPort {
  uploadPdfFile(input: {
    readonly filePath?: string;
    readonly base64Data?: string;
    readonly mimeType: 'application/pdf';
  }): Promise<{ readonly fileName: string; readonly fileUri: string }>;

  submitBatch(params: BatchSubmitParams): Promise<BatchSubmitResult>;

  getBatchStatus(batchName: string): Promise<BatchStatusResult>;

  downloadBatchResults(outputFileName: string): Promise<readonly BatchResultLine[]>;

  cancelBatch(batchName: string): Promise<void>;

  deleteFile(fileName: string): Promise<void>;
}
