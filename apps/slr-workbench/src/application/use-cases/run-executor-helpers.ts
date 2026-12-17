import { isLocalLlmProvider } from '@/domain/llm/model-profile-policy';
import { computeCallCostUsd, estimateStageRunCost } from '@/domain/screening/prompt-and-cost';
import { VALIDATOR_REPAIR_MARKER } from '@/domain/screening/prompt-renderer';
import type {
  AbsentPayload, LlmCallRecord, ModelPrice, ModelSpec, NeedsHumanReason, RunRecord, ScreeningStage, ServiceTier,
  Stage3ItemKey, StageResult, TechnicalErrorCode,
} from '@/domain/screening/types';
import { canonicalJsonStringify, sha256Hex } from '@/domain/shared/sha256';
import { generateUlid } from '@/domain/shared/ulid';
import type { InteractionsPdfInput } from '@/domain/screening/interactions-request-builder';
import type { LlmGenerateResponse } from '@/application/ports/screening-ports';
import type { ScreeningUseCaseDeps } from './screening-dto';

function nextId(deps: ScreeningUseCaseDeps): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export function estimateSingleRecordCall(params: {
  readonly deps: ScreeningUseCaseDeps;
  readonly projectId: string;
  readonly run: RunRecord;
  readonly stage: ScreeningStage;
  readonly systemPrompt: string;
  readonly renderedUserPrompt?: string;
  readonly pageCount?: number;
  readonly spec: ModelSpec | null;
  readonly activePrice: ModelPrice | null;
}) {
  const pastUsage = params.deps.screening.getPastUsageStats(params.projectId, {
    stage: params.stage,
    modelId: params.run.modelId,
    serviceTier: params.run.serviceTier ?? 'standard',
    thinkingLevel: params.run.thinkingLevel,
  });
  const stage2PastUsage =
    params.stage === 'STAGE_3'
      ? params.deps.screening.getPastUsageStats(params.projectId, {
          stage: 'STAGE_2',
          modelId: params.run.modelId,
          serviceTier: params.run.serviceTier ?? 'standard',
          thinkingLevel: params.run.thinkingLevel,
        })
      : null;
  return estimateStageRunCost({
    stage: params.stage,
    recordCount: 1,
    systemPrompt: params.systemPrompt,
    totalRenderedPromptChars: params.renderedUserPrompt !== undefined ? params.systemPrompt.length + params.renderedUserPrompt.length : undefined,
    totalPdfPages: params.pageCount ?? 0, // invariant-ok: default pageCount to 0 when text-only
    modelSpec: params.spec,
    activePrice: params.activePrice,
    thinkingLevel: params.run.thinkingLevel,
    serviceTier: params.run.serviceTier ?? 'standard',
    pastUsage,
    stage2PastUsage,
  });
}

export function checkCalibrationPause(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  run: RunRecord,
  stage: ScreeningStage,
  stageCfg: { readonly systemPrompt: string },
  spec: ModelSpec | null,
  activePrice: ModelPrice | null
): boolean {
  const acked = deps.appSettings.get<{ ackedCompletedJobs?: number }>(
    `screening.calibration_acked.${run.id}`
  );
  if (acked && typeof acked.ackedCompletedJobs === 'number' && acked.ackedCompletedJobs >= run.completedJobs) {
    return false;
  }
  if (run.completedJobs < 10 || run.completedJobs % 10 !== 0) return false;
  const completedCalls = deps.screening.listLlmCallsByRun(projectId, run.id).filter((c) => c.status === 'completed');
  if (completedCalls.length < 10) return false;
  const actualTokens = completedCalls.reduce((sum, c) => sum + c.outputTokens + c.thinkingTokens, 0);
  const estPerRecord = estimateSingleRecordCall({ deps, projectId, run, stage, systemPrompt: stageCfg.systemPrompt, spec, activePrice });
  const estTokens = completedCalls.length * estPerRecord.estimatedOutputTokens;
  if (estTokens > 0 && actualTokens / estTokens > 1.5) {
    const pauseIso = deps.clock.nowIso();
    deps.screening.updateRunStatusAndCounters(projectId, run.id, { status: 'PAUSED_CALIBRATION' });
    deps.auditEvents.insertProjectScoped(projectId, {
      id: nextId(deps), eventType: 'RUN_PAUSED_CALIBRATION', entityType: 'run', entityId: run.id,
      payloadJson: JSON.stringify({ actualTokens, estimatedTokens: estTokens, ratio: actualTokens / estTokens, completedCalls: completedCalls.length }),
      createdAt: pauseIso,
    });
    return true;
  }
  return false;
}

export function buildPdfLimitExceededResult(params: {
  readonly deps: ScreeningUseCaseDeps;
  readonly projectId: string;
  readonly run: RunRecord;
  readonly jobId: string;
  readonly recordId: string;
  readonly stage: ScreeningStage;
  readonly limitIso: string;
  readonly limitReason?: string | null;
  readonly errorCode?: TechnicalErrorCode;
}): StageResult {
  const code: TechnicalErrorCode = params.errorCode ?? 'PDF_LIMIT_EXCEEDED';
  const detail = params.limitReason ?? 'PDF exceeded limits (>50MB or >1000 pages)';
  const callId = nextId(params.deps);
  const callRecord: LlmCallRecord = {
    id: callId, projectId: params.projectId, runId: params.run.id, jobId: params.jobId,
    recordId: params.recordId, attemptNumber: 1, provider: params.run.provider,
    modelId: params.run.modelId, thinkingLevel: params.run.thinkingLevel, status: 'error',
    errorCode: code, errorMessage: detail, interactionId: null,
    serviceTier: params.run.serviceTier ?? 'standard', temperature: params.run.temperature ?? null,
    maxOutputTokens: params.run.maxOutputTokens ?? null, streamed: false, segments: 1,
    inputMethod: null, pdfSha256: null, fileUri: null, requestHash: code.toLowerCase(),
    rawResponseText: JSON.stringify({ error: code }), rawRequestJson: null,
    inputTokens: 0, outputTokens: 0, thinkingTokens: 0, cachedTokens: 0,
    usageJson: null, costUsd: 0, durationMs: 0, sdkVersion: '2.30.0', createdAt: params.limitIso,
  };
  params.deps.screening.insertLlmCall(params.projectId, callRecord);

  const payload: AbsentPayload = {
    absent: true, outcome: 'NOT_ASSESSED', reason: code,
    errorCode: code, detail,
  };
  const derived = params.stage === 'STAGE_3'
    ? {
        qaTotal: null, qaBand: null,
        numericScores: {} as unknown as Readonly<Record<Stage3ItemKey, number>>,
        thresholdsUsed: { highMin: 6, moderateMin: 4 },
        needsHuman: true, needsHumanReasons: [code as NeedsHumanReason] as const, quoteChecks: [],
      }
    : {
        decision: null, primaryCode: null, allCodes: [],
        needsHuman: true, needsHumanReasons: [code as NeedsHumanReason] as const, quoteChecks: [],
      };

  return {
    id: nextId(params.deps), projectId: params.projectId, runId: params.run.id,
    llmCallId: callId, recordId: params.recordId, stage: params.stage,
    payload, derived, decision: null, primaryCode: null, allCodes: [],
    qaTotal: null, qaBand: null, needsHuman: true,
    needsHumanReasons: [code as NeedsHumanReason], quoteChecks: [],
    outcomeStatus: 'NOT_ASSESSED', errorCode: code, createdAt: params.limitIso,
  };
}

export function buildAndRecordLlmCall(params: {
  readonly deps: ScreeningUseCaseDeps; readonly projectId: string; readonly run: RunRecord;
  readonly jobId: string; readonly recordId: string; readonly attemptNumber: number;
  readonly serviceTier: ServiceTier; readonly pdfDocument: InteractionsPdfInput | null;
  readonly req: Record<string, unknown>; readonly callRes: LlmGenerateResponse;
  readonly activePrice: ModelPrice | null; readonly currentSpentUsd: number;
  readonly estimatedCallCostUsd?: number;
  readonly isSchemaRepairAttempt?: boolean;
}): { readonly callCost: number; readonly newSpentUsd: number; readonly callRecordId: string; readonly isUsageMissing: boolean } {
  const isLocal = isLocalLlmProvider(params.run.provider);
  const isCompleted = params.callRes.status === 'completed';
  const rawIn = params.callRes.inputTokens;
  const rawOut = params.callRes.outputTokens;
  const rawThink = params.callRes.thinkingTokens;
  const hasUsage = Boolean(params.callRes.usageJson) && rawIn !== null && rawOut !== null && (rawIn > 0 || rawOut > 0);
  const isUsageMissing = !isLocal && isCompleted && !hasUsage;

  const inputTokens = isUsageMissing ? 0 : (rawIn ?? 0); // invariant-ok: missing/error token counts stored as 0 with usageJson null and warning
  const outputTokens = isUsageMissing ? 0 : (rawOut ?? 0); // invariant-ok: missing/error token counts stored as 0 with usageJson null and warning
  const thinkingTokens = isUsageMissing ? 0 : (rawThink ?? 0); // invariant-ok: missing/error token counts stored as 0 with usageJson null and warning
  const warning: string | null = isUsageMissing ? 'USAGE_MISSING' : null;
  const usageJson: string | null = isUsageMissing ? null : (params.callRes.usageJson ?? null);

  let callCost: number;
  if (isLocal) {
    callCost = 0;
  } else if (
    typeof params.callRes.costUsd === 'number' &&
    Number.isFinite(params.callRes.costUsd) &&
    params.callRes.costUsd > 0
  ) {
    callCost = Math.round(params.callRes.costUsd * 1_000_000) / 1_000_000;
  } else if (isUsageMissing) {
    if (params.estimatedCallCostUsd !== undefined && params.estimatedCallCostUsd > 0) {
      callCost = params.estimatedCallCostUsd;
    } else {
      const spec = params.deps.screening.findModelSpec(params.run.modelId);
      callCost = estimateSingleRecordCall({
        deps: params.deps, projectId: params.projectId, run: params.run, stage: params.run.stage,
        systemPrompt: String(params.req.systemPrompt ?? ''), renderedUserPrompt: String(params.req.userPrompt ?? ''),
        spec, activePrice: params.activePrice,
      }).estimatedCostUsd;
    }
  } else {
    callCost = computeCallCostUsd({
      inputTokens, outputTokens, thinkingTokens,
      cachedTokens: params.callRes.cachedTokens ?? 0, // invariant-ok: cachedTokens defaults to 0 when unprovided
      price: params.activePrice,
    });
  }
  const newSpentUsd = Math.round((params.currentSpentUsd + callCost) * 1_000_000) / 1_000_000;

  const callRecord: LlmCallRecord = {
    id: nextId(params.deps), projectId: params.projectId, runId: params.run.id, jobId: params.jobId,
    recordId: params.recordId, attemptNumber: params.attemptNumber, provider: params.run.provider,
    modelId: params.run.modelId, thinkingLevel: params.run.thinkingLevel, status: params.callRes.status,
    errorCode: params.callRes.errorCode ?? null, errorMessage: params.callRes.errorMessage ?? null,
    interactionId: params.callRes.interactionId ?? null, serviceTier: params.serviceTier,
    temperature: params.run.temperature ?? null, maxOutputTokens: params.run.maxOutputTokens ?? null,
    streamed: params.callRes.streamed ?? Boolean(params.req.stream),
    segments: params.callRes.segments ?? ((params.callRes.streamed ?? params.req.stream) ? 1 : undefined),
    inputMethod: params.callRes.inputMethod ?? (params.pdfDocument ? params.pdfDocument.mode : 'text_only'),
    pdfSha256: params.callRes.pdfSha256 ?? (params.pdfDocument ? params.pdfDocument.sha256Hex : null),
    derivativeId: params.pdfDocument?.derivativeId ?? null,
    originalFileSha256: params.pdfDocument?.originalFileSha256 ?? null,
    uploadedFileSha256: params.pdfDocument?.uploadedFileSha256 ?? (params.pdfDocument ? params.pdfDocument.sha256Hex : null),
    fileUri: params.callRes.fileUri ?? null, requestHash: sha256Hex(canonicalJsonStringify(params.req)),
    rawResponseText: params.callRes.rawResponseText,
    rawRequestJson:
      params.callRes.rawRequestJson ??
      (params.isSchemaRepairAttempt
        ? JSON.stringify({ repairAttempt: true, notice: VALIDATOR_REPAIR_MARKER })
        : null),
    inputTokens, outputTokens, thinkingTokens,
    cachedTokens: params.callRes.cachedTokens ?? 0, // invariant-ok: cachedTokens defaults to 0 when unprovided
    usageJson, warning, costUsd: callCost, durationMs: params.callRes.durationMs,
    sdkVersion: params.callRes.sdkVersion ?? '2.30.0', createdAt: params.deps.clock.nowIso(),
  };

  params.deps.screening.insertLlmCall(params.projectId, callRecord);
  params.deps.screening.incrementRunCounters(params.projectId, params.run.id, { spentUsd: callCost });

  return { callCost, newSpentUsd, callRecordId: callRecord.id, isUsageMissing };
}

export function checkMissingUsageStreakPause(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  runId: string
): boolean {
  const completedCalls = deps.screening.listLlmCallsByRun(projectId, runId).filter((c) => c.status === 'completed');
  if (completedCalls.length <= 5) return false;
  let consecutiveMissing = 0;
  for (let i = completedCalls.length - 1; i >= 0; i -= 1) {
    if (completedCalls[i]!.warning === 'USAGE_MISSING') consecutiveMissing += 1;
    else break;
  }
  if (consecutiveMissing > 5) {
    const pauseIso = deps.clock.nowIso();
    deps.screening.updateRunStatusAndCounters(projectId, runId, { status: 'PAUSED' });
    deps.auditEvents.insertProjectScoped(projectId, {
      id: nextId(deps), eventType: 'RUN_PAUSED_MISSING_USAGE', entityType: 'run', entityId: runId,
      payloadJson: JSON.stringify({
        reason: `Paused after ${consecutiveMissing} consecutive completed calls without usage data`,
        consecutiveMissingCalls: consecutiveMissing,
      }),
      createdAt: pauseIso,
    });
    return true;
  }
  return false;
}

export function checkBudgetCap(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  run: RunRecord,
  nextCost: number,
  reservedCostUsd = 0
): boolean {
  const spentUsd = Math.max(deps.screening.sumLlmCallsCostByRun(projectId, run.id), run.spentUsd);
  const isFreeZeroCost = run.budgetCapUsd === 0 && spentUsd === 0 && reservedCostUsd === 0 && nextCost === 0;
  const noCap = run.provider === 'GEMINI' && !isFreeZeroCost && (!run.budgetCapUsd || run.budgetCapUsd <= 0);
  const exceeded = run.budgetCapUsd > 0 && (spentUsd + reservedCostUsd + nextCost > run.budgetCapUsd || spentUsd + reservedCostUsd >= run.budgetCapUsd);
  if (noCap || exceeded) {
    const nowIso = deps.clock.nowIso();
    deps.screening.updateRunStatusAndCounters(projectId, run.id, { status: 'STOPPED_BUDGET', finishedAt: nowIso });
    deps.auditEvents.insertProjectScoped(projectId, {
      id: nextId(deps), eventType: 'RUN_STOPPED_BUDGET', entityType: 'run', entityId: run.id,
      payloadJson: JSON.stringify({
        reason: noCap
          ? 'Budget cap > 0 USD is required for Gemini runs'
          : `Budget cap reached: spent $${spentUsd.toFixed(4)} + reserved $${reservedCostUsd.toFixed(4)} + next call estimated $${nextCost.toFixed(4)} > cap $${run.budgetCapUsd.toFixed(2)}`,
        spentUsd, reservedCostUsd, budgetCapUsd: run.budgetCapUsd,
      }),
      createdAt: nowIso,
    });
    return true;
  }
  return false;
}

export function finalizeRunStatusIfFinished(deps: ScreeningUseCaseDeps, projectId: string, runId: string): RunRecord {
  const finalCheck = deps.screening.findRunById(projectId, runId)!;
  if (finalCheck.status === 'RUNNING' && deps.screening.countActiveJobs(projectId, runId) === 0) {
    const finalStatus = finalCheck.failedJobs > 0 && finalCheck.completedJobs === 0 ? 'FAILED' : 'COMPLETED';
    deps.screening.updateRunStatusAndCounters(projectId, runId, { status: finalStatus, finishedAt: deps.clock.nowIso() });
    return deps.screening.findRunById(projectId, runId)!;
  }
  return finalCheck;
}
