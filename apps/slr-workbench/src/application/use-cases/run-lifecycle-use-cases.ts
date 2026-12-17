import {
  computeRunTelemetry,
  type RunOutcomeCountsInput,
} from '@/domain/screening/run-telemetry';
import type { RunRecord } from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  ControlRunAction,
  RunsOverviewDto,
  ScreeningUseCaseDeps,
} from './screening-dto';
import {
  redactStage4LlmCallsForBlindLock,
  redactStage4RunFeedItemsForBlindLock,
  resolveStage4BlindLockState,
  type BlindLockDeps,
} from './independent-core-blindness';

function nextId(deps: ScreeningUseCaseDeps): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

const EMPTY_OUTCOMES: RunOutcomeCountsInput = {
  totalResults: 0,
  includeCount: 0,
  excludeCount: 0,
  needsHumanCount: 0,
  codeCounts: {},
  anyCodeCounts: {},
  multiCriterionCount: 0,
  verifiedQuotesCount: 0,
  unverifiedQuotesCount: 0,
  unverifiedQuoteRecordsCount: 0,
};

function extractStopReason(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  run: RunRecord | null
): string | null {
  if (!run) return null;
  const parseReason = (jsonStr: string | undefined): string | null => {
    if (!jsonStr) return null;
    try {
      const parsed = JSON.parse(jsonStr) as { reason?: unknown };
      return typeof parsed?.reason === 'string' ? parsed.reason : null;
    } catch { return null; }
  };
  if (run.status === 'STOPPED_BUDGET') {
    const ev = deps.auditEvents.findLatestByEntityAndType?.(projectId, run.id, 'RUN_STOPPED_BUDGET')
      ?? deps.auditEvents.listByProject(projectId).find((e) => e.entityId === run.id && e.eventType === 'RUN_STOPPED_BUDGET');
    return parseReason(ev?.payloadJson);
  }
  if (run.status === 'PAUSED_CALIBRATION') {
    const ev = deps.auditEvents.findLatestByEntityAndType?.(projectId, run.id, 'RUN_PAUSED_CALIBRATION')
      ?? deps.auditEvents.listByProject(projectId).filter((e) => e.entityId === run.id && e.eventType === 'RUN_PAUSED_CALIBRATION').sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
    if (!ev) return 'Actual token consumption exceeded initial estimates by > 1.5x.';
    try {
      const p = JSON.parse(ev.payloadJson) as { ratio?: number; completedCalls?: number };
      return `Token calibration pause: actual usage was ${typeof p.ratio === 'number' ? p.ratio.toFixed(2) : '>1.5'}x initial estimate across ${typeof p.completedCalls === 'number' ? p.completedCalls : 10} completed calls.`;
    } catch { return 'Actual token consumption exceeded initial estimates by > 1.5x.'; }
  }
  if (run.status === 'FAILED') {
    const failedJob = deps.screening.listJobsByRun(projectId, run.id).find((j) => j.status === 'FAILED' && j.lastError);
    if (failedJob?.lastError) return failedJob.lastError;
    return parseReason(deps.auditEvents.findLatestByEntityAndType?.(projectId, run.id, 'RUN_FAILED')?.payloadJson);
  }
  if (run.status === 'PAUSED') {
    const latest = deps.auditEvents.listByProject(projectId)
      .filter((e) => e.entityId === run.id && (e.eventType === 'RUN_PAUSED_REPAIR_RATE' || e.eventType === 'RUN_PAUSED_MISSING_USAGE' || e.eventType === 'RUN_PAUSED_VAULT_LOCKED' || e.eventType === 'RUN_PAUSED' || e.eventType === 'RUN_RESUMED'))
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))[0];
    if (!latest || (latest.eventType !== 'RUN_PAUSED_REPAIR_RATE' && latest.eventType !== 'RUN_PAUSED_MISSING_USAGE' && latest.eventType !== 'RUN_PAUSED_VAULT_LOCKED')) {
      return null;
    }
    return parseReason(latest.payloadJson);
  }
  return null;
}

export function listProjectRunsOverview(
  deps: ScreeningUseCaseDeps & Partial<BlindLockDeps>,
  projectId: string,
  selectedRunId?: string,
  feedOptions?: import('@/infra/repositories/screening-run-telemetry-repository').RunFeedOptions
): Result<RunsOverviewDto> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const runs = deps.screening.listRuns(projectId);
  const pricing = deps.screening.listPricing();
  const targetRun = selectedRunId
    ? runs.find((r) => r.id === selectedRunId) ?? runs[0] ?? null
    : runs[0] ?? null;
  const targetRunId = targetRun?.id ?? null;
  const jobCounts = targetRunId && deps.screening.getRunJobCounts
    ? deps.screening.getRunJobCounts(projectId, targetRunId)
    : null;
  const activeRunJobs = targetRunId
    ? deps.screening.getRunOverviewJobs
      ? deps.screening.getRunOverviewJobs(projectId, targetRunId, 150)
      : deps.screening.listJobsByRun(projectId, targetRunId)
    : [];
  const activeRunCallsRaw = targetRunId
    ? deps.screening.getRecentLlmCallsPreview
      ? deps.screening.getRecentLlmCallsPreview(projectId, targetRunId, 50)
      : deps.screening.listLlmCallsByRun(projectId, targetRunId)
    : [];
  const lockedRecordIds =
    targetRun?.stage === 'STAGE_4'
      ? resolveStage4BlindLockState(deps, projectId).lockedRecordIds
      : new Set<string>();
  const activeRunCalls =
    lockedRecordIds.size > 0
      ? redactStage4LlmCallsForBlindLock(activeRunCallsRaw, lockedRecordIds)
      : activeRunCallsRaw;
  const telemetryCalls = targetRunId && deps.screening.getRunTelemetryCalls
    ? deps.screening.getRunTelemetryCalls(projectId, targetRunId)
    : activeRunCallsRaw;
  const adaptiveState = targetRunId
    ? deps.appSettings.get<{ effectiveConcurrency?: number; effectiveLimit?: number }>(
        `screening.adaptive_concurrency.${targetRunId}`
      )
    : null;
  const adaptiveConcurrency =
    adaptiveState?.effectiveConcurrency ?? adaptiveState?.effectiveLimit ?? null;

  const outcomes =
    targetRunId && deps.screening.getRunOutcomeCounts
      ? deps.screening.getRunOutcomeCounts(projectId, targetRunId)
      : EMPTY_OUTCOMES;
  const feedLimit = feedOptions?.limit ?? 50;
  const activeRunFeedRaw =
    targetRunId && deps.screening.listRecentRunFeedItems
      ? deps.screening.listRecentRunFeedItems(projectId, targetRunId, {
          limit: feedLimit,
          filter: feedOptions?.filter ?? 'ALL',
          cursor: feedOptions?.cursor ?? null,
          query: feedOptions?.query ?? null,
          sort: feedOptions?.sort ?? 'TIME',
        })
      : [];
  const activeRunFeed =
    lockedRecordIds.size > 0
      ? redactStage4RunFeedItemsForBlindLock(activeRunFeedRaw, lockedRecordIds)
      : activeRunFeedRaw;
  const lastFeedItem = activeRunFeed[activeRunFeed.length - 1];
  const activeRunFeedNextCursor =
    activeRunFeed.length >= feedLimit && lastFeedItem
      ? Buffer.from(
          JSON.stringify({
            createdAt: lastFeedItem.createdAt,
            recordId: lastFeedItem.recordId,
          })
        ).toString('base64url')
      : null;

  const runningJobsCount = jobCounts
    ? jobCounts.running
    : activeRunJobs.filter((j) => j.status === 'RUNNING').length;
  const queuedJobsCount = jobCounts
    ? jobCounts.queued
    : activeRunJobs.filter((j) => j.status === 'QUEUED').length;

  const activeRunTelemetry = targetRun
    ? computeRunTelemetry({
        run: targetRun,
        calls: telemetryCalls,
        outcomes,
        runningJobsCount,
        queuedJobsCount,
        nowMs: deps.clock.nowMs(),
      })
    : null;

  const activeRunBatchJobs =
    targetRunId && deps.screening.listBatchJobsByRun
      ? deps.screening.listBatchJobsByRun(projectId, targetRunId)
      : [];

  const activeRunStopReason = extractStopReason(deps, projectId, targetRun);

  return ok({
    runs,
    pricing,
    activeRunJobs,
    activeRunCalls,
    adaptiveConcurrency,
    activeRunTelemetry,
    activeRunFeed,
    activeRunFeedNextCursor,
    activeRunBatchJobs,
    activeRunStopReason,
  });
}

export function controlStage1Run(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  runId: string,
  action: ControlRunAction
): Result<RunRecord> {
  const run = deps.screening.findRunById(projectId, runId);
  if (!run) return err('NOT_FOUND', `Run not found (id: ${runId}).`);
  const nowIso = deps.clock.nowIso();

  if (action === 'PAUSE') {
    if (run.status !== 'RUNNING') {
      return err('CONFLICT', `Cannot pause run in ${run.status} status.`);
    }
    const runningJobsCount = deps.screening.listJobsByRun(projectId, runId).filter((j) => j.status === 'RUNNING').length;
    const nextStatus = runningJobsCount > 0 ? 'PAUSING' : 'PAUSED';
    deps.screening.updateRunStatusAndCounters(projectId, runId, { status: nextStatus });
  } else if (action === 'RESUME') {
    if (run.status !== 'PAUSED' && run.status !== 'PAUSING' && run.status !== 'PAUSED_CALIBRATION') {
      return err('CONFLICT', `Cannot resume run in ${run.status} status.`);
    }
    if (run.status === 'PAUSED_CALIBRATION') {
      deps.appSettings.set(
        `screening.calibration_acked.${run.id}`,
        { ackedCompletedJobs: run.completedJobs, ackedAt: nowIso },
        nowIso
      );
    }
    deps.screening.updateRunStatusAndCounters(projectId, runId, { status: 'RUNNING', finishedAt: null });
  } else {
    if (run.status === 'COMPLETED' || run.status === 'FAILED' || run.status === 'CANCELLED') {
      return err('CONFLICT', `Cannot cancel run in ${run.status} status.`);
    }
    deps.screening.cancelQueuedJobsForRun(projectId, runId, nowIso);
    if (run.serviceTier === 'batch') {
      const jobs = deps.screening.listJobsByRun(projectId, runId);
      for (const j of jobs) {
        if (j.status === 'RUNNING' && j.claimedBy?.startsWith('batch:')) {
          deps.screening.updateJobStatus(projectId, j.id, {
            status: 'CANCELLED',
            updatedAt: nowIso,
          });
        }
      }
    }
    deps.screening.updateRunStatusAndCounters(projectId, runId, { status: 'CANCELLED', finishedAt: nowIso });
  }

  const updated = deps.screening.findRunById(projectId, runId)!;
  const eventType = action === 'CANCEL' ? 'RUN_CANCELLED' : action === 'PAUSE' ? 'RUN_PAUSED' : 'RUN_RESUMED';
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps),
    eventType,
    entityType: 'run',
    entityId: runId,
    payloadJson: JSON.stringify({ previousStatus: run.status, status: updated.status }),
    createdAt: nowIso,
  });
  return ok(updated);
}

export function raiseRunBudgetCapAndResume(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  runId: string,
  newBudgetCapUsd: number
): Result<RunRecord> {
  const run = deps.screening.findRunById(projectId, runId);
  if (!run) return err('NOT_FOUND', `Run not found (id: ${runId}).`);
  if (run.status !== 'STOPPED_BUDGET') {
    return err('CONFLICT', `Cannot raise budget cap for run in ${run.status} status.`);
  }
  const minCap = Math.max(run.spentUsd, run.budgetCapUsd);
  if (!Number.isFinite(newBudgetCapUsd) || newBudgetCapUsd <= minCap) {
    return err('VALIDATION_ERROR', `New budget cap must be greater than $${minCap.toFixed(2)}.`);
  }
  const nowIso = deps.clock.nowIso();
  deps.screening.updateRunStatusAndCounters(projectId, runId, {
    budgetCapUsd: newBudgetCapUsd,
    status: 'RUNNING',
    finishedAt: null,
  });
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps),
    eventType: 'RUN_BUDGET_RAISED_AND_RESUMED',
    entityType: 'run',
    entityId: runId,
    payloadJson: JSON.stringify({
      previousBudgetCapUsd: run.budgetCapUsd,
      newBudgetCapUsd,
      spentUsd: run.spentUsd,
    }),
    createdAt: nowIso,
  });
  return ok(deps.screening.findRunById(projectId, runId)!);
}
