import type { BatchLlmProviderPort } from '@/application/ports';
import {
  OPTIMIZATION_TARGET_BYTES,
  PRE_SEND_MAX_BYTES,
} from '@/domain/fulltext/pdf-optimization';
import { isFilesApiExpired } from '@/domain/screening/batch-request-builder';
import type {
  BatchJobRecord,
  BatchUploadedFileRef,
  JobRecord,
  RunRecord,
  ScreeningStage,
} from '@/domain/screening/types';
import { generateUlid } from '@/domain/shared/ulid';
import { cleanupBatchFiles } from './batch-run-cleanup';
import { finalizeRunStatusIfFinished } from './run-executor-helpers';
import { buildLatestEligibleFileMap } from './run-stage-helper';
import type { ScreeningUseCaseDeps } from './screening-dto';

export type SubmissionStopReason = 'CANCELLED' | 'PAUSED' | 'VAULT_LOCKED' | 'UPLOAD_ERROR';

export function recoverInterruptedSubmittingBatches(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  existingBatches: readonly BatchJobRecord[],
  nowIso: string
): void {
  for (const b of existingBatches) {
    if (b.state !== 'SUBMITTING') continue;
    deps.screening.updateBatchJob?.(projectId, b.id, {
      state: 'FAILED',
      errorMessage: 'Interrupted during batch submission (worker restarted)',
      submissionProgress: null,
      completedAt: nowIso,
      updatedAt: nowIso,
    });
  }
}

export function buildPreviousFilesMap(
  existingBatches: readonly BatchJobRecord[],
  nowIso: string
): Map<string, BatchUploadedFileRef> {
  const previousFilesByRecord = new Map<string, BatchUploadedFileRef>();
  for (const b of existingBatches) {
    if (b.filesDeletedAt) continue;
    for (const ref of b.uploadedPdfFiles) {
      if (!isFilesApiExpired(ref.uploadedAt, nowIso)) {
        previousFilesByRecord.set(ref.recordId, ref);
      }
    }
  }
  return previousFilesByRecord;
}

export function estimateInitialUploadBytes(params: {
  readonly deps: ScreeningUseCaseDeps;
  readonly projectId: string;
  readonly stage: ScreeningStage;
  readonly queuedJobs: readonly JobRecord[];
  readonly previousFilesByRecord: ReadonlyMap<string, BatchUploadedFileRef>;
  readonly nowIso: string;
}): {
  readonly totalBytes: number;
  readonly plannedBytesByJobId: Map<string, number>;
} {
  const plannedBytesByJobId = new Map<string, number>();
  if (params.stage === 'STAGE_1') {
    return { totalBytes: 0, plannedBytesByJobId };
  }
  const eligibleFiles = buildLatestEligibleFileMap(params.deps, params.projectId);
  let totalBytes = 0;

  for (const job of params.queuedJobs) {
    const existingRef = params.previousFilesByRecord.get(job.recordId);
    if (existingRef && !isFilesApiExpired(existingRef.uploadedAt, params.nowIso)) {
      plannedBytesByJobId.set(job.id, 0);
      continue;
    }
    const file = eligibleFiles.get(job.recordId);
    if (!file) {
      plannedBytesByJobId.set(job.id, 0);
      continue;
    }
    let planned = 0;
    if (file.sizeBytes <= PRE_SEND_MAX_BYTES) {
      planned = file.sizeBytes;
    } else {
      const confirmed = params.deps.fileDerivatives?.findConfirmedDerivativeForFile(
        params.projectId,
        file.id,
        file.fileSha256
      );
      if (
        confirmed &&
        typeof confirmed.derivedSizeBytes === 'number' &&
        confirmed.derivedSizeBytes <= OPTIMIZATION_TARGET_BYTES
      ) {
        planned = confirmed.derivedSizeBytes;
      }
    }
    plannedBytesByJobId.set(job.id, planned);
    totalBytes += planned;
  }

  return { totalBytes, plannedBytesByJobId };
}

export async function finalizeInterruptedSubmission(params: {
  readonly deps: ScreeningUseCaseDeps;
  readonly batchProvider: BatchLlmProviderPort;
  readonly projectId: string;
  readonly run: RunRecord;
  readonly batchRecord: BatchJobRecord;
  readonly uploadedPdfFiles: readonly BatchUploadedFileRef[];
  readonly stopReason: SubmissionStopReason;
  readonly uploadErrorMsg: string | null;
}): Promise<{ readonly action: 'IDLE' | 'CANCELLED' | 'FAILED' }> {
  const { deps, batchProvider, projectId, run, batchRecord, uploadedPdfFiles, stopReason, uploadErrorMsg } = params;
  const nowIso = deps.clock.nowIso();
  const currentBatch: BatchJobRecord = { ...batchRecord, uploadedPdfFiles };

  if (stopReason === 'CANCELLED') {
    deps.screening.updateBatchJob?.(projectId, batchRecord.id, {
      state: 'CANCELLED',
      uploadedPdfFiles,
      submissionProgress: null,
      completedAt: nowIso,
      updatedAt: nowIso,
    });
    await cleanupBatchFiles({ deps, batchProvider, projectId, batchJob: currentBatch });
    return { action: 'CANCELLED' };
  }

  if (stopReason === 'PAUSED') {
    deps.screening.updateBatchJob?.(projectId, batchRecord.id, {
      state: 'CANCELLED',
      errorMessage: 'Paused during batch submission',
      uploadedPdfFiles,
      submissionProgress: null,
      completedAt: nowIso,
      updatedAt: nowIso,
    });
    const latestRun = deps.screening.findRunById(projectId, run.id);
    if (latestRun?.status === 'PAUSING') {
      const runningCount = deps.screening.listJobsByRun(projectId, run.id).filter((j) => j.status === 'RUNNING').length;
      if (runningCount === 0) {
        deps.screening.updateRunStatusAndCounters(projectId, run.id, { status: 'PAUSED' });
      }
    }
    return { action: 'IDLE' };
  }

  if (stopReason === 'VAULT_LOCKED') {
    const msg = uploadErrorMsg ?? 'Worker has no Gemini key (vault locked)';
    deps.screening.updateBatchJob?.(projectId, batchRecord.id, {
      state: 'CANCELLED',
      errorMessage: msg,
      uploadedPdfFiles,
      submissionProgress: null,
      completedAt: nowIso,
      updatedAt: nowIso,
    });
    deps.screening.updateRunStatusAndCounters(projectId, run.id, { status: 'PAUSED' });
    deps.auditEvents.insertProjectScoped(projectId, {
      id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
      eventType: 'RUN_PAUSED_VAULT_LOCKED',
      entityType: 'run',
      entityId: run.id,
      payloadJson: JSON.stringify({ reason: msg, batchJobId: batchRecord.id }),
      createdAt: nowIso,
    });
    return { action: 'FAILED' };
  }

  const errMsg = uploadErrorMsg ?? 'PDF upload failed';
  deps.screening.updateBatchJob?.(projectId, batchRecord.id, {
    state: 'FAILED',
    errorMessage: errMsg,
    uploadedPdfFiles,
    submissionProgress: null,
    completedAt: nowIso,
    updatedAt: nowIso,
  });
  await cleanupBatchFiles({ deps, batchProvider, projectId, batchJob: currentBatch });
  const remainingQueued = deps.screening
    .listJobsByRun(projectId, run.id)
    .filter((j) => j.status === 'QUEUED' && j.fallbackMode !== 'LIVE_STREAMING');
  for (const j of remainingQueued) {
    deps.screening.updateJobStatus(projectId, j.id, {
      status: 'FAILED',
      lastError: errMsg,
      lastErrorCode: 'LLM_HTTP_ERROR',
      updatedAt: nowIso,
    });
    deps.screening.incrementRunCounters(projectId, run.id, { failedJobs: 1 });
  }
  finalizeRunStatusIfFinished(deps, projectId, run.id);
  return { action: 'FAILED' };
}
