export interface RetryCandidateJob {
  readonly jobId: string;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly previousStatus: string;
  readonly isRetryable: boolean;
  readonly skipReason?: 'HUMAN_DECISION_EXISTS' | 'VALID_RESULT_EXISTS' | 'PDF_LIMIT_EXCEEDED_NO_DERIVATIVE' | null;
}

export interface RunRetryCandidatesReport {
  readonly runId: string;
  readonly retryableJobs: readonly RetryCandidateJob[];
  readonly skippedJobs: readonly RetryCandidateJob[];
  readonly totalRetryable: number;
}
