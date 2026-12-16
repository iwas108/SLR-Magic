import { evaluateRepairRateGuard } from '@/domain/screening/repair-guard';
import { isSchemaRepairRequestJson } from '@/domain/screening/prompt-renderer';
import { generateUlid } from '@/domain/shared/ulid';
import type { ScreeningUseCaseDeps } from './screening-dto';

/** Pause an active run if >5% of calls since start or last resume required schema repair. */
export function checkRepairRatePause(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  runId: string
): boolean {
  const calls = deps.screening.listLlmCallsByRun(projectId, runId);
  const runEvents = deps.auditEvents
    .listByProject(projectId)
    .filter((e) => e.entityId === runId);

  let latestRepairPauseAt = '';
  let latestResumeAt = '';
  for (const e of runEvents) {
    if (e.eventType === 'RUN_PAUSED_REPAIR_RATE' && e.createdAt > latestRepairPauseAt) {
      latestRepairPauseAt = e.createdAt;
    } else if (e.eventType === 'RUN_RESUMED' && e.createdAt > latestResumeAt) {
      latestResumeAt = e.createdAt;
    }
  }

  const windowStart =
    latestResumeAt && latestResumeAt >= latestRepairPauseAt ? latestResumeAt : '';
  const relevantCalls = windowStart
    ? calls.filter((c) => c.createdAt > windowStart)
    : calls;

  const totalCalls = relevantCalls.length;
  const repairCalls = relevantCalls.filter((c) =>
    isSchemaRepairRequestJson(c.rawRequestJson)
  ).length;
  const evalRes = evaluateRepairRateGuard({ totalCalls, repairCalls });

  if (!evalRes.shouldPause) {
    return false;
  }

  const pauseIso = deps.clock.nowIso();
  deps.screening.updateRunStatusAndCounters(projectId, runId, { status: 'PAUSED' });
  deps.auditEvents.insertProjectScoped(projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'RUN_PAUSED_REPAIR_RATE',
    entityType: 'run',
    entityId: runId,
    payloadJson: JSON.stringify({
      reason: evalRes.reason,
      totalCalls: evalRes.totalCalls,
      repairCalls: evalRes.repairCalls,
      repairRate: evalRes.repairRate,
      repairPercent: evalRes.repairPercent,
    }),
    createdAt: pauseIso,
  });
  return true;
}
