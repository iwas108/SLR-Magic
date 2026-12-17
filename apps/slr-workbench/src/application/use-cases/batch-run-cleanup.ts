import type { BatchLlmProviderPort } from '@/application/ports';
import type { BatchJobRecord } from '@/domain/screening/types';
import { generateUlid } from '@/domain/shared/ulid';
import type { ScreeningUseCaseDeps } from './screening-dto';

export async function cleanupBatchFiles(params: {
  readonly deps: ScreeningUseCaseDeps;
  readonly batchProvider: BatchLlmProviderPort;
  readonly projectId: string;
  readonly batchJob: BatchJobRecord;
}): Promise<readonly string[]> {
  const { deps, batchProvider, projectId, batchJob } = params;
  if (batchJob.filesDeletedAt) return [];

  const targets = new Set<string>();
  for (const ref of batchJob.uploadedPdfFiles) {
    if (ref.fileName) targets.add(ref.fileName);
  }
  if (batchJob.inputFileName) targets.add(batchJob.inputFileName);
  if (batchJob.outputFileName) targets.add(batchJob.outputFileName);

  const deleted: string[] = [];
  const errors: Array<{ fileName: string; error: string }> = [];
  for (const fileName of targets) {
    try {
      await batchProvider.deleteFile(fileName);
      deleted.push(fileName);
    } catch (err) {
      errors.push({ fileName, error: err instanceof Error ? err.message : String(err) });
    }
  }

  const nowIso = deps.clock.nowIso();
  deps.screening.updateBatchJob?.(projectId, batchJob.id, {
    filesDeletedAt: nowIso,
    updatedAt: nowIso,
  });

  deps.auditEvents.insertProjectScoped(projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'BATCH_FILES_DELETED',
    entityType: 'batch_job',
    entityId: batchJob.id,
    payloadJson: JSON.stringify({
      runId: batchJob.runId,
      batchName: batchJob.batchName,
      deletedFiles: deleted,
      errors,
    }),
    createdAt: nowIso,
  });

  return deleted;
}

export async function cancelAndCleanupBatchJobsForRun(params: {
  readonly deps: ScreeningUseCaseDeps;
  readonly batchProvider: BatchLlmProviderPort;
  readonly projectId: string;
  readonly runId: string;
}): Promise<void> {
  const { deps, batchProvider, projectId, runId } = params;
  const batchJobs = deps.screening.listBatchJobsByRun?.(projectId, runId) ?? [];
  for (const bj of batchJobs) {
    if (bj.state === 'SUBMITTING' || bj.state === 'PENDING' || bj.state === 'RUNNING') {
      if (bj.batchName) {
        try {
          await batchProvider.cancelBatch(bj.batchName);
        } catch {
          // best-effort remote cancel
        }
      }
      const cancelIso = deps.clock.nowIso();
      deps.screening.updateBatchJob?.(projectId, bj.id, {
        state: 'CANCELLED',
        submissionProgress: null,
        completedAt: cancelIso,
        updatedAt: cancelIso,
      });
      await cleanupBatchFiles({ deps, batchProvider, projectId, batchJob: bj });
    } else if (!bj.filesDeletedAt && (bj.state === 'FAILED' || bj.state === 'EXPIRED' || bj.state === 'CANCELLED')) {
      await cleanupBatchFiles({ deps, batchProvider, projectId, batchJob: bj });
    }
  }
}
