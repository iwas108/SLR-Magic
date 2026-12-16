import type {
  AbsentPayload,
  RunRecord,
  ScreeningStage,
  Stage3ItemKey,
  TechnicalErrorCode,
} from '@/domain/screening/types';
import { generateUlid } from '@/domain/shared/ulid';
import type { ScreeningUseCaseDeps } from './screening-dto';

function nextId(deps: ScreeningUseCaseDeps): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export function insertTechnicalNotAssessedResult(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  run: RunRecord,
  llmCallId: string,
  recordId: string,
  stage: ScreeningStage,
  errorCode: TechnicalErrorCode,
  detail: string,
  nowIso: string
): void {
  const payload: AbsentPayload = {
    absent: true,
    outcome: 'NOT_ASSESSED',
    reason: errorCode,
    errorCode,
    detail,
  };
  const derived =
    stage === 'STAGE_3'
      ? {
          qaTotal: null,
          qaBand: null,
          numericScores: {} as unknown as Readonly<Record<Stage3ItemKey, number>>,
          thresholdsUsed: { highMin: 6, moderateMin: 4 },
          needsHuman: true,
          needsHumanReasons: [errorCode] as const,
          quoteChecks: [],
        }
      : {
          decision: null,
          primaryCode: null,
          allCodes: [],
          needsHuman: true,
          needsHumanReasons: [errorCode] as const,
          quoteChecks: [],
        };
  deps.screening.insertStageResult(projectId, {
    id: nextId(deps),
    projectId,
    runId: run.id,
    llmCallId,
    recordId,
    stage,
    payload,
    derived,
    decision: null,
    primaryCode: null,
    allCodes: [],
    qaTotal: null,
    qaBand: null,
    quoteChecks: [],
    needsHuman: true,
    needsHumanReasons: [errorCode],
    outcomeStatus: 'NOT_ASSESSED',
    errorCode,
    createdAt: nowIso,
  });
}

export function failRemainingBatchJobs(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  run: RunRecord,
  batchJobId: string,
  reason: string
): void {
  const nowIso = deps.clock.nowIso();
  const jobs = deps.screening.listJobsByRun(projectId, run.id);
  for (const job of jobs) {
    if (job.status === 'RUNNING' && job.claimedBy === `batch:${batchJobId}`) {
      deps.screening.updateJobStatus(projectId, job.id, {
        status: 'FAILED',
        lastError: reason,
        lastErrorCode: 'LLM_HTTP_ERROR',
        updatedAt: nowIso,
      });
      deps.screening.incrementRunCounters(projectId, run.id, { failedJobs: 1 });
    }
  }
}
