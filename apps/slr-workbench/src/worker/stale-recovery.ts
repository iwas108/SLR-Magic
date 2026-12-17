import type { AppContainer } from '@/infra/container';
import { generateUlid } from '@/domain/shared/ulid';
import {
  STALE_TIMEOUT_STANDARD_MS,
  STALE_TIMEOUT_FLEX_MS,
} from '@/domain/screening/retry-policy';

export {
  STALE_TIMEOUT_STANDARD_MS,
  STALE_TIMEOUT_FLEX_MS,
} from '@/domain/screening/retry-policy';

export function recoverAbandonedJobsAndRequests(
  container: AppContainer,
  currentPid: number
): {
  readonly resetJobs: number;
  readonly resetRequests: number;
} {
  const nowIso = container.clock.nowIso();
  const resetRequests = container.geminiRequests.resetAbandonedRequests(currentPid);

  let resetJobs = 0;
  for (const project of container.projects.listAll()) {
    const res = container.screening.resetAbandonedRunningJobs(
      project.id,
      currentPid,
      nowIso
    );
    resetJobs += res.resetCount;
    if (res.jobIds.length > 0) {
      const eventId = generateUlid(
        container.clock.nowMs(),
        container.clock.randomBytes(10)
      );
      container.auditEvents.insertProjectScoped(project.id, {
        id: eventId,
        eventType: 'WORKER_ABANDONED_JOBS_RESET',
        entityType: 'worker',
        entityId: String(currentPid),
        payloadJson: JSON.stringify({
          pid: currentPid,
          count: res.jobIds.length,
          jobIds: res.jobIds,
        }),
        createdAt: nowIso,
      });
    }
  }

  return { resetJobs, resetRequests };
}

export function recoverStaleJobsAndRequests(container: AppContainer): {
  readonly resetJobs: number;
  readonly resetRequests: number;
} {
  const nowMs = Date.now();
  const nowIso = container.clock.nowIso();

  // 1. Recover stale requests (>6 min)
  const requestStaleIso = new Date(nowMs - STALE_TIMEOUT_STANDARD_MS).toISOString();
  const resetRequests = container.geminiRequests.resetStaleRequests(requestStaleIso);

  // 2. Recover stale jobs (>31 min for Flex, >6 min for others)
  let resetJobs = 0;
  for (const project of container.projects.listAll()) {
    const runs = container.screening.listRuns(project.id);
    for (const run of runs) {
      if (run.status === 'RUNNING' || run.status === 'PAUSING') {
        const timeoutMs =
          run.serviceTier === 'flex'
            ? STALE_TIMEOUT_FLEX_MS
            : STALE_TIMEOUT_STANDARD_MS;
        const jobStaleIso = new Date(nowMs - timeoutMs).toISOString();
        resetJobs += container.screening.resetStaleRunningJobs(
          project.id,
          jobStaleIso,
          nowIso,
          run.id
        );
      }
    }
  }

  return { resetJobs, resetRequests };
}
