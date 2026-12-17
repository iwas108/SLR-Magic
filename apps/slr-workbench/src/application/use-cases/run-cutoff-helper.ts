import type { ScreeningUseCaseDeps } from './screening-dto';
import type {
  AbsentPayload,
  JobRecord,
  RunRecord,
  Stage3ItemKey,
  StageResult,
} from '@/domain/screening/types';
import { generateUlid } from '@/domain/shared/ulid';

function nextId(deps: ScreeningUseCaseDeps): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export function isOutputTokenCutoff(params: {
  readonly status: string;
  readonly finishReason?: string | null;
  readonly outputTokens?: number | null;
  readonly thinkingTokens?: number | null;
  readonly lastSegmentOutputTokens?: number | null;
  readonly lastSegmentThinkingTokens?: number | null;
  readonly lastSegmentFinishReason?: string | null;
  readonly maxOutputTokens?: number | null;
}): boolean {
  if (params.status === 'error') {
    return false;
  }

  const effectiveFinishReason = params.lastSegmentFinishReason ?? params.finishReason;
  const isTokenReason =
    typeof effectiveFinishReason === 'string' &&
    /^(?:MAX_TOKENS|MAX_OUTPUT_TOKENS|length)$/i.test(effectiveFinishReason.trim());

  if (params.status === 'incomplete') {
    const evalOutput = params.lastSegmentOutputTokens !== undefined && params.lastSegmentOutputTokens !== null
      ? params.lastSegmentOutputTokens
      : params.outputTokens;
    const evalThinking = params.lastSegmentThinkingTokens !== undefined && params.lastSegmentThinkingTokens !== null
      ? params.lastSegmentThinkingTokens
      : params.thinkingTokens;
    const outputPlusThinking =
      (evalOutput ?? 0) + (evalThinking ?? 0); // invariant-ok: fallback to 0 when token usage not recorded
    const isTokenLimitExhausted =
      typeof params.maxOutputTokens === 'number' &&
      params.maxOutputTokens > 0 &&
      outputPlusThinking >= Math.floor(params.maxOutputTokens * 0.99);
    return isTokenReason || isTokenLimitExhausted;
  }

  return isTokenReason;
}

export function handleOutputTokenCutoff(params: {
  readonly deps: ScreeningUseCaseDeps;
  readonly projectId: string;
  readonly run: RunRecord;
  readonly job: JobRecord;
  readonly recordId: string;
  readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4';
  readonly llmCallId: string;
  readonly attempts?: number;
}): StageResult {
  const nowIso = params.deps.clock.nowIso();
  const isStage3 = params.stage === 'STAGE_3';

  const payload: AbsentPayload = {
    absent: true,
    outcome: 'NOT_ASSESSED',
    reason: 'OUTPUT_TOKEN_CUTOFF',
    errorCode: 'OUTPUT_TOKEN_CUTOFF',
  };

  const derived = isStage3
    ? {
        qaTotal: null,
        qaBand: null,
        numericScores: {} as unknown as Readonly<Record<Stage3ItemKey, number>>,
        thresholdsUsed: { highMin: 6, moderateMin: 4 },
        needsHuman: true,
        needsHumanReasons: ['OUTPUT_TOKEN_CUTOFF'] as const,
        quoteChecks: [],
      }
    : {
        decision: null,
        primaryCode: null,
        allCodes: [],
        needsHuman: true,
        needsHumanReasons: ['OUTPUT_TOKEN_CUTOFF'] as const,
        quoteChecks: [],
      };

  const stageResult: StageResult = {
    id: nextId(params.deps),
    projectId: params.projectId,
    runId: params.run.id,
    llmCallId: params.llmCallId,
    recordId: params.recordId,
    stage: params.stage,
    payload,
    derived,
    decision: null,
    primaryCode: null,
    allCodes: [],
    qaTotal: null,
    qaBand: null,
    needsHuman: true,
    needsHumanReasons: ['OUTPUT_TOKEN_CUTOFF'],
    quoteChecks: [],
    outcomeStatus: 'NOT_ASSESSED',
    errorCode: 'OUTPUT_TOKEN_CUTOFF',
    createdAt: nowIso,
  };

  params.deps.screening.insertStageResult(params.projectId, stageResult);
  params.deps.screening.updateJobStatus(params.projectId, params.job.id, {
    status: 'SUCCEEDED',
    attempts: params.attempts ?? 1,
    lastError: null,
    lastErrorCode: 'OUTPUT_TOKEN_CUTOFF',
    updatedAt: nowIso,
  });
  params.deps.screening.incrementRunCounters(params.projectId, params.run.id, {
    completedJobs: 1,
  });

  return stageResult;
}
