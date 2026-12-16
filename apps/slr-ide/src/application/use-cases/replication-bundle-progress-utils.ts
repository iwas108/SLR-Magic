import {
  computeWeightedBundlePercent,
  getBundleProgressSteps,
  type BundleOperationKind,
  type BundleProgressEvent,
  type BundleStepKey,
} from '@/domain/reporting/bundle-progress';
import type { ReportingUseCaseDeps } from './reporting-use-cases';
import type { ScreeningUseCaseDeps } from './screening-dto';
import { formatStageDecisionRow, getStageDecisionsCsvHeaders } from './stage-decisions-export-use-cases';

const ZIP_STAGE_CHUNK_ROWS = 500;

export class BundleAbortedError extends Error {
  constructor(message = 'Replication bundle operation cancelled.') {
    super(message);
    this.name = 'BundleAbortedError';
  }
}

export function yieldToEventLoop(): Promise<void> {
  return new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new BundleAbortedError('Replication bundle operation cancelled.');
  }
}

export interface BundleProgressReporter {
  enterStep(
    key: BundleStepKey,
    currentFile?: string | null,
    detail?: string | null,
    signal?: AbortSignal
  ): Promise<void>;
  updateSubProgress(
    subFraction: number,
    currentFile?: string | null,
    detail?: string | null,
    signal?: AbortSignal
  ): Promise<void>;
  incrementFilesCompleted(count?: number): void;
  setBytesCompressed(bytes: number): void;
  markDone(currentFile?: string | null): void;
  markCancelled(): void;
  markError(message: string): void;
}

export function createBundleProgressReporter(
  kind: BundleOperationKind,
  onProgress?: (event: BundleProgressEvent) => void
): BundleProgressReporter {
  const steps = getBundleProgressSteps(kind);
  let currentStepIdx = 0;
  let filesCompleted = 0;
  let bytesCompressed = 0;
  let currentFile: string | null = null;
  let detail: string | null = null;
  let stepLabel = steps[0]?.label ?? '';
  let phase: BundleProgressEvent['phase'] = 'STARTING';

  const emit = (percent: number, error: string | null = null): void => {
    if (!onProgress) return;
    onProgress({
      phase,
      stepIndex: phase === 'STARTING' ? 0 : currentStepIdx + 1,
      totalSteps: steps.length,
      percent,
      stepLabel,
      currentFile,
      detail,
      filesCompleted,
      bytesCompressed,
      error,
    });
  };

  return {
    async enterStep(key, file = null, nextDetail = null, signal) {
      throwIfAborted(signal);
      const foundIdx = steps.findIndex((s) => s.key === key);
      currentStepIdx = foundIdx >= 0 ? foundIdx : currentStepIdx;
      stepLabel = steps[currentStepIdx]?.label ?? stepLabel;
      currentFile = file;
      detail = nextDetail;
      phase = key === 'finalize_archive' ? 'FINALIZING' : 'BUILDING';
      emit(computeWeightedBundlePercent(steps, currentStepIdx, 0));
      await yieldToEventLoop();
      throwIfAborted(signal);
    },

    async updateSubProgress(subFraction, file, nextDetail, signal) {
      throwIfAborted(signal);
      if (file !== undefined) currentFile = file;
      if (nextDetail !== undefined) detail = nextDetail;
      emit(computeWeightedBundlePercent(steps, currentStepIdx, subFraction));
      await yieldToEventLoop();
      throwIfAborted(signal);
    },

    incrementFilesCompleted(count = 1) {
      filesCompleted += count;
    },

    setBytesCompressed(bytes: number) {
      bytesCompressed = bytes;
    },

    markDone(file = null) {
      phase = 'DONE';
      currentStepIdx = Math.max(0, steps.length - 1);
      stepLabel = steps[currentStepIdx]?.label ?? stepLabel;
      currentFile = file;
      detail = null;
      emit(100);
    },

    markCancelled() {
      phase = 'CANCELLED';
      detail = null;
      emit(computeWeightedBundlePercent(steps, currentStepIdx, 0));
    },

    markError(message: string) {
      phase = 'ERROR';
      emit(computeWeightedBundlePercent(steps, currentStepIdx, 0), message);
    },
  };
}

export async function streamStageCsvIntoZipAsync(params: {
  readonly deps: ReportingUseCaseDeps;
  readonly projectId: string;
  readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
  readonly pvId: string;
  readonly sSources: { readonly s1: string; readonly s2: string; readonly s3: string };
  readonly pushChunk: (text: string) => void;
  readonly signal?: AbortSignal;
  readonly onBatchProgress?: (rowsWritten: number) => Promise<void>;
}): Promise<number> {
  const { deps, projectId, stage, pvId, sSources, pushChunk, signal, onBatchProgress } = params;
  const scrDeps = deps as unknown as ScreeningUseCaseDeps;
  if (!scrDeps.screening?.queryStageDecisionsExportBatch && !scrDeps.screening?.iterateStageDecisionsExport) return 0;

  let rowCount = 0;
  pushChunk(`${getStageDecisionsCsvHeaders(stage).join(',')}\r\n`);

  if (scrDeps.screening.iterateStageDecisionsExport) {
    const iter = scrDeps.screening.iterateStageDecisionsExport(projectId, stage, pvId, {
      filter: 'ALL_SCREENED',
      s1SourcePvId: sSources.s1,
      s2SourcePvId: sSources.s2,
      s3SourcePvId: sSources.s3,
    });
    const buf: string[] = [];
    for (const row of iter) {
      throwIfAborted(signal);
      buf.push(formatStageDecisionRow(row, stage));
      rowCount += 1;
      if (buf.length >= ZIP_STAGE_CHUNK_ROWS) {
        pushChunk(buf.join(''));
        buf.length = 0;
        if (onBatchProgress) await onBatchProgress(rowCount);
      }
    }
    if (buf.length > 0) {
      throwIfAborted(signal);
      pushChunk(buf.join(''));
      if (onBatchProgress) await onBatchProgress(rowCount);
    }
    return rowCount;
  }

  let afterRecordId: string | undefined;
  while (true) {
    throwIfAborted(signal);
    const batch = scrDeps.screening.queryStageDecisionsExportBatch(projectId, stage, pvId, {
      filter: 'ALL_SCREENED',
      afterRecordId,
      limit: ZIP_STAGE_CHUNK_ROWS,
      s1SourcePvId: sSources.s1,
      s2SourcePvId: sSources.s2,
      s3SourcePvId: sSources.s3,
    });
    if (batch.length === 0) break;
    rowCount += batch.length;
    pushChunk(batch.map((r) => formatStageDecisionRow(r, stage)).join(''));
    if (onBatchProgress) await onBatchProgress(rowCount);
    if (batch.length < ZIP_STAGE_CHUNK_ROWS) break;
    afterRecordId = String(batch[batch.length - 1]?.record_id ?? '');
    if (!afterRecordId) break;
  }
  return rowCount;
}
