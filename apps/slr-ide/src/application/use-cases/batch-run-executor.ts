import type { BatchLlmProviderPort } from '@/application/ports';
import { BATCH_POLL_INTERVAL_MS } from '@/domain/screening/retry-policy';
import type { BatchJobRecord, RunRecord } from '@/domain/screening/types';
import { cleanupBatchFiles } from './batch-run-cleanup';
import { ingestSucceededBatchJob } from './batch-run-ingest';
import { failRemainingBatchJobs } from './batch-run-ingest-helpers';
import { submitNewBatchJob } from './batch-run-submit';
import { finalizeRunStatusIfFinished } from './run-executor-helpers';
import type { ScreeningUseCaseDeps } from './screening-dto';

export async function processBatchRunStep(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  runId: string,
  options?: { readonly pollIntervalMs?: number; readonly uploadConcurrency?: number }
): Promise<{ readonly action: 'SUBMITTED' | 'POLLED' | 'INGESTED' | 'IDLE' | 'CANCELLED' | 'FAILED' }> {
  const batchProvider = deps.batchLlmProvider;
  if (!batchProvider) {
    throw new Error('batchLlmProvider is not configured.');
  }

  const run = deps.screening.findRunById(projectId, runId);
  if (!run || run.status !== 'RUNNING' || run.serviceTier !== 'batch') {
    return { action: 'IDLE' };
  }

  const existingBatches = deps.screening.listBatchJobsByRun?.(projectId, runId) ?? [];
  const activeBatch = existingBatches.find(
    (b) => b.state === 'PENDING' || b.state === 'RUNNING' || b.state === 'SUCCEEDED'
  );

  if (activeBatch) {
    return pollOrIngestActiveBatch(deps, batchProvider, projectId, run, activeBatch, options);
  }

  const allJobs = deps.screening.listJobsByRun(projectId, runId);
  const queuedBatchJobs = allJobs.filter(
    (j) => j.status === 'QUEUED' && j.fallbackMode !== 'LIVE_STREAMING'
  );
  if (queuedBatchJobs.length === 0) {
    finalizeRunStatusIfFinished(deps, projectId, runId);
    return { action: 'IDLE' };
  }

  return submitNewBatchJob(deps, batchProvider, projectId, run, queuedBatchJobs, existingBatches, {
    uploadConcurrency: options?.uploadConcurrency,
  });
}

async function pollOrIngestActiveBatch(
  deps: ScreeningUseCaseDeps,
  batchProvider: BatchLlmProviderPort,
  projectId: string,
  run: RunRecord,
  activeBatch: BatchJobRecord,
  options?: { readonly pollIntervalMs?: number }
): Promise<{ readonly action: 'POLLED' | 'INGESTED' | 'IDLE' | 'CANCELLED' | 'FAILED' }> {
  if (activeBatch.state === 'SUCCEEDED') {
    await ingestSucceededBatchJob(deps, batchProvider, projectId, run, activeBatch);
    return { action: 'INGESTED' };
  }

  const pollInterval = options?.pollIntervalMs ?? BATCH_POLL_INTERVAL_MS;
  if (activeBatch.lastPolledAt && pollInterval > 0) {
    const elapsed = deps.clock.nowMs() - Date.parse(activeBatch.lastPolledAt);
    if (!Number.isNaN(elapsed) && elapsed < pollInterval) {
      return { action: 'IDLE' };
    }
  }
  if (!activeBatch.batchName) {
    return { action: 'IDLE' };
  }

  const status = await batchProvider.getBatchStatus(activeBatch.batchName);
  const nowIso = deps.clock.nowIso();
  if (status.state === 'JOB_STATE_SUCCEEDED') {
    const updated: BatchJobRecord = {
      ...activeBatch,
      state: 'SUCCEEDED',
      outputFileName: status.outputFileName ?? activeBatch.outputFileName,
      succeededCount: status.succeededCount ?? activeBatch.succeededCount,
      failedCount: status.failedCount ?? activeBatch.failedCount,
      lastPolledAt: nowIso,
      updatedAt: nowIso,
    };
    deps.screening.updateBatchJob?.(projectId, activeBatch.id, {
      state: 'SUCCEEDED',
      outputFileName: updated.outputFileName,
      succeededCount: updated.succeededCount,
      failedCount: updated.failedCount,
      lastPolledAt: nowIso,
      updatedAt: nowIso,
    });
    await ingestSucceededBatchJob(deps, batchProvider, projectId, run, updated);
    return { action: 'INGESTED' };
  }

  if (status.state === 'JOB_STATE_FAILED' || status.state === 'JOB_STATE_EXPIRED') {
    const targetState = status.state === 'JOB_STATE_EXPIRED' ? 'EXPIRED' : 'FAILED';
    deps.screening.updateBatchJob?.(projectId, activeBatch.id, {
      state: targetState,
      errorMessage: status.errorMessage ?? `Remote batch ${targetState.toLowerCase()}`,
      lastPolledAt: nowIso,
      completedAt: nowIso,
      updatedAt: nowIso,
    });
    failRemainingBatchJobs(deps, projectId, run, activeBatch.id, status.errorMessage ?? targetState);
    await cleanupBatchFiles({ deps, batchProvider, projectId, batchJob: activeBatch });
    finalizeRunStatusIfFinished(deps, projectId, run.id);
    return { action: 'FAILED' };
  }

  if (status.state === 'JOB_STATE_CANCELLED') {
    deps.screening.updateBatchJob?.(projectId, activeBatch.id, {
      state: 'CANCELLED',
      lastPolledAt: nowIso,
      completedAt: nowIso,
      updatedAt: nowIso,
    });
    await cleanupBatchFiles({ deps, batchProvider, projectId, batchJob: activeBatch });
    finalizeRunStatusIfFinished(deps, projectId, run.id);
    return { action: 'CANCELLED' };
  }

  deps.screening.updateBatchJob?.(projectId, activeBatch.id, {
    state: status.state === 'JOB_STATE_RUNNING' ? 'RUNNING' : 'PENDING',
    succeededCount: status.succeededCount ?? activeBatch.succeededCount,
    failedCount: status.failedCount ?? activeBatch.failedCount,
    lastPolledAt: nowIso,
    updatedAt: nowIso,
  });
  return { action: 'POLLED' };
}
