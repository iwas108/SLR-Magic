import type { RederiveRunSummaryDto, ScreeningUseCaseDeps } from './screening-dto';
import type { AbsentPayload, LlmCallRecord, ScreeningStage, Stage3ItemKey, StageResult, TechnicalErrorCode } from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import { isOutputTokenCutoff } from './run-cutoff-helper';
import { getStagePromptAndSchemaConfig, validateAndBuildStageResult } from './run-stage-helper';
import { saveStage4CodingEntityIfApplicable } from './run-stage4-executor-helper';

function nextId(deps: ScreeningUseCaseDeps): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export function resolveCallTechnicalError(call: LlmCallRecord, runMaxOutputTokens: number | null): TechnicalErrorCode | null {
  if (call.errorCode === 'PDF_LIMIT_EXCEEDED') return 'PDF_LIMIT_EXCEEDED';
  let finishReason: string | null = call.errorCode === 'MAX_TOKENS' ? 'MAX_TOKENS' : null;
  if (!finishReason && call.usageJson) {
    try {
      const parsed = JSON.parse(call.usageJson) as Record<string, unknown>;
      if (typeof parsed.finishReason === 'string') finishReason = parsed.finishReason;
    } catch { /* ignore malformed usage JSON */ }
  }
  if (isOutputTokenCutoff({
    status: call.status, finishReason, outputTokens: call.outputTokens,
    thinkingTokens: call.thinkingTokens, maxOutputTokens: call.maxOutputTokens ?? runMaxOutputTokens,
  })) {
    return 'OUTPUT_TOKEN_CUTOFF';
  }
  if (call.status === 'error') {
    return (call.errorCode === 'TIMEOUT' || /timeout/i.test(call.errorMessage ?? '')) ? 'LLM_TIMEOUT' : 'LLM_HTTP_ERROR';
  }
  return null;
}

function buildNotAssessedRederiveResult(
  deps: ScreeningUseCaseDeps, projectId: string, runId: string, call: LlmCallRecord,
  stage: ScreeningStage, errorCode: TechnicalErrorCode, createdAt: string
): StageResult {
  const payload: AbsentPayload = { absent: true, outcome: 'NOT_ASSESSED', reason: errorCode, errorCode, detail: call.errorMessage };
  const derived = stage === 'STAGE_3'
    ? { qaTotal: null, qaBand: null, numericScores: {} as Readonly<Record<Stage3ItemKey, number>>, thresholdsUsed: { highMin: 6, moderateMin: 4 }, needsHuman: true, needsHumanReasons: [errorCode], quoteChecks: [] }
    : { decision: null, primaryCode: null, allCodes: [], needsHuman: true, needsHumanReasons: [errorCode], quoteChecks: [] };
  return {
    id: nextId(deps), projectId, runId, llmCallId: call.id, recordId: call.recordId, stage,
    payload, derived, decision: null, primaryCode: null, allCodes: [], qaTotal: null, qaBand: null,
    needsHuman: true, needsHumanReasons: [errorCode], quoteChecks: [], outcomeStatus: 'NOT_ASSESSED', errorCode, createdAt,
  };
}

export function rederiveStage1Run(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  runId: string
): Result<RederiveRunSummaryDto> {
  const run = deps.screening.findRunById(projectId, runId);
  if (!run) return err('NOT_FOUND', `Run not found (id: ${runId}).`);
  const protocol = deps.protocols.findById(projectId, run.protocolVersionId);
  if (!protocol) {
    return err('NOT_FOUND', `Protocol version not found (id: ${run.protocolVersionId}).`);
  }

  const stage =
    run.stage === 'STAGE_2' || run.stage === 'STAGE_3' || run.stage === 'STAGE_4'
      ? run.stage
      : 'STAGE_1';
  const stageCfg = getStagePromptAndSchemaConfig(protocol, stage);
  const calls = deps.screening.listLlmCallsByRun(projectId, runId);
  const latestCallByRecord = new Map<string, (typeof calls)[number]>();
  for (const call of calls) {
    latestCallByRecord.set(call.recordId, call);
  }

  const nowIso = deps.clock.nowIso();
  let stageResultsCreated = 0;

  for (const [recordId, call] of latestCallByRecord.entries()) {
    const record = deps.identification.findRecordById(projectId, recordId);
    if (!record) continue;

    const techError = resolveCallTechnicalError(call, run.maxOutputTokens);
    if (techError) {
      deps.screening.insertStageResult(projectId, buildNotAssessedRederiveResult(deps, projectId, run.id, call, stage, techError, nowIso));
      stageResultsCreated += 1;
      continue;
    }

    const built = validateAndBuildStageResult({
      deps, id: nextId(deps), projectId, runId: run.id, llmCallId: call.id,
      stage, protocol, record, rawResponseText: call.rawResponseText, createdAt: nowIso,
    });
    if (!built.ok) continue;

    deps.screening.insertStageResult(projectId, built.value);
    if (stage === 'STAGE_4') {
      saveStage4CodingEntityIfApplicable({
        deps, projectId, run, protocol, record,
        builtStageResult: built.value, activeCallRecordId: call.id, promptSha256: stageCfg.promptSha256,
      });
    }
    stageResultsCreated += 1;
  }

  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps),
    eventType: 'RUN_REDERIVED',
    entityType: 'run',
    entityId: runId,
    payloadJson: JSON.stringify({ stage, recordsRederived: latestCallByRecord.size, stageResultsCreated }),
    createdAt: nowIso,
  });

  return ok({ runId, recordsRederived: latestCallByRecord.size, stageResultsCreated });
}
