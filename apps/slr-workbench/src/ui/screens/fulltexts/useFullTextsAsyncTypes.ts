export interface ReextractProgressUi {
  readonly running: boolean;
  readonly done: number;
  readonly total: number;
  readonly reextractedCount: number;
  readonly skippedCount: number;
  readonly failedCount: number;
  readonly failures: ReadonlyArray<{
    readonly fileId: string;
    readonly recordId: string;
    readonly fileName: string;
    readonly reason: string;
  }>;
}

export interface BatchUnpaywallSummaryState {
  readonly totalSoughtWithDoi?: number;
  readonly alreadyRetrieved?: number;
  readonly alreadyCached?: number;
  readonly processed: number;
  readonly success: number;
  readonly paywalled: number;
  readonly notFound: number;
  readonly error: number;
}

export interface BatchProgressUi {
  readonly running: boolean;
  readonly cancelling?: boolean;
  readonly done: number;
  readonly total: number;
  readonly summary?: BatchUnpaywallSummaryState | null;
}
