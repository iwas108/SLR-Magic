import type { ScreeningUseCaseDeps } from './screening-dto';
import type { RunRecord } from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';

export async function reconcileRun(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  runId: string
): Promise<Result<RunRecord>> {
  const run = deps.screening.findRunById(projectId, runId);
  if (!run) {
    return err('NOT_FOUND', `Run not found (id: ${runId}).`);
  }

  const jobs = deps.screening.listJobsByRun(projectId, runId);
  const completedJobs = jobs.filter((j) => j.status === 'SUCCEEDED').length;
  const failedJobs = jobs.filter((j) => j.status === 'FAILED').length;
  const activeJobs = jobs.filter((j) => j.status === 'QUEUED' || j.status === 'RUNNING').length;
  const spentUsd = deps.screening.sumLlmCallsCostByRun(projectId, runId);

  let newStatus = run.status;
  let newFinishedAt = run.finishedAt;

  if (run.status === 'RUNNING' && activeJobs === 0) {
    newStatus = failedJobs > 0 && completedJobs === 0 ? 'FAILED' : 'COMPLETED';
    newFinishedAt = run.finishedAt ?? deps.clock.nowIso();
  }

  const oldValues = {
    completedJobs: run.completedJobs,
    failedJobs: run.failedJobs,
    spentUsd: run.spentUsd,
    status: run.status,
    finishedAt: run.finishedAt,
  };

  const newValues = {
    completedJobs,
    failedJobs,
    spentUsd,
    status: newStatus,
    finishedAt: newFinishedAt,
  };

  deps.screening.reconcileRunCounters(projectId, runId, newValues);

  const nowIso = deps.clock.nowIso();
  const auditId = generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
  deps.auditEvents.insertProjectScoped(projectId, {
    id: auditId,
    eventType: 'RUN_RECONCILED',
    entityType: 'run',
    entityId: runId,
    payloadJson: JSON.stringify({ oldValues, newValues }),
    createdAt: nowIso,
  });

  const refreshed = deps.screening.findRunById(projectId, runId)!;
  return ok(refreshed);
}
