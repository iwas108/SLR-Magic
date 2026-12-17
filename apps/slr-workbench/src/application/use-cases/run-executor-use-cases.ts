import { isRealLlmProvider } from '@/domain/llm/model-profile-policy';
import { buildStageRepairPrompt } from '@/domain/screening/prompt-and-cost';
import { evaluateRetryDecision, isOverloadErrorCode } from '@/domain/screening/retry-policy';
import type { ScreeningStage, ServiceTier, StageResult } from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import { prepareShardedContextForRunStep } from './run-context-sharding-helper';
import { buildStageLlmRequest, resolveRunActivePrice } from './run-profile-helper';
import {
  getStagePromptAndSchemaConfig, loadRecordPdfDocument, renderUserPromptForStageRecord, validateAndBuildStageResult,
} from './run-stage-helper';
import {
  buildAndRecordLlmCall, checkBudgetCap,
  checkCalibrationPause, checkMissingUsageStreakPause,
  estimateSingleRecordCall, finalizeRunStatusIfFinished,
} from './run-executor-helpers';
import { saveStage4CodingEntityIfApplicable } from './run-stage4-executor-helper';
import {
  failJobAndIncrementCounter, handlePdfLimitExceeded, handlePdfMissingOnDisk, handleVaultLockedPause,
} from './run-vault-pause-helper';
import { handleOutputTokenCutoff, isOutputTokenCutoff } from './run-cutoff-helper';
import { checkRepairRatePause } from './run-repair-guard-helper';
import type { ExecuteRunStepResultDto, ScreeningUseCaseDeps } from './screening-dto';

export async function executeStage1RunStep(
  deps: ScreeningUseCaseDeps, projectId: string, runId: string, maxJobsToProcess = 10,
  onCallOutcome?: (outcome: { success: boolean; errorCode?: string | null }) => void,
  options?: { readonly fallbackModeOnly?: boolean; readonly onJobClaimed?: (jobId: string) => void }
): Promise<Result<ExecuteRunStepResultDto>> {
  const initialRun = deps.screening.findRunById(projectId, runId);
  if (!initialRun) return err('NOT_FOUND', `Run not found (id: ${runId}).`);
  const protocol = deps.protocols.findById(projectId, initialRun.protocolVersionId);
  if (!protocol) return err('NOT_FOUND', `Protocol version not found (id: ${initialRun.protocolVersionId}).`);

  const stage: ScreeningStage =
    initialRun.stage === 'STAGE_2' || initialRun.stage === 'STAGE_3' || initialRun.stage === 'STAGE_4'
      ? initialRun.stage
      : 'STAGE_1';
  const stageCfg = getStagePromptAndSchemaConfig(protocol, stage);

  let jobsProcessed = 0;
  let latestStageResult: StageResult | null = null;
  const spec = initialRun.provider !== 'GEMINI' ? null : deps.screening.findModelSpec(initialRun.modelId);
  const serviceTier: ServiceTier = initialRun.serviceTier === 'batch' ? (initialRun.batchFallbackTier ?? 'flex') : (initialRun.serviceTier ?? 'standard');
  const activePrice = resolveRunActivePrice({
    appSettings: deps.appSettings, screening: deps.screening, run: initialRun, serviceTier, nowIso: deps.clock.nowIso(),
  });

  for (let i = 0; i < maxJobsToProcess; i += 1) {
    const run = deps.screening.findRunById(projectId, runId)!;
    if (run.status !== 'RUNNING') {
      break;
    }

    if (checkCalibrationPause(deps, projectId, run, stage, stageCfg, spec, activePrice)) {
      break;
    }

    const workerClaim = typeof process !== 'undefined' && process.pid ? `worker:${process.pid}` : 'worker';
    const job = deps.screening.claimNextQueuedJob(projectId, runId, deps.clock.nowIso(), workerClaim, Boolean(options?.fallbackModeOnly));
    if (!job) break;
    options?.onJobClaimed?.(job.id);
    const record = deps.identification.findRecordById(projectId, job.recordId);
    if (!record) {
      failJobAndIncrementCounter({ deps, projectId, runId, jobId: job.id, lastError: `Record not found: ${job.recordId}` });
      jobsProcessed += 1;
      continue;
    }

    let pdfDocument = null;
    let pdfPageCount = 0;
    if (stage === 'STAGE_2' || stage === 'STAGE_3' || stage === 'STAGE_4') {
      const pdfRes = loadRecordPdfDocument(deps, projectId, record.id, {
        textOnlyProvider: isRealLlmProvider(run.provider) && run.provider !== 'GEMINI',
      });
      if (pdfRes.exceedsLimits) {
        latestStageResult = handlePdfLimitExceeded({
          deps, projectId, run, job, recordId: record.id, stage,
          limitReason: pdfRes.limitReason ?? null,
          errorCode: pdfRes.limitErrorCode,
        });
        jobsProcessed += 1;
        continue;
      }
      if (!pdfRes.isEligible || !pdfRes.pdfDocument) {
        handlePdfMissingOnDisk({ deps, projectId, run, job, recordId: record.id, stage });
        jobsProcessed += 1;
        continue;
      }
      pdfDocument = pdfRes.pdfDocument;
      pdfPageCount = pdfRes.pageCount;
    }

    const sharded = await prepareShardedContextForRunStep({ deps, projectId, run, stage, stageCfg, record, pdfDocument, serviceTier });
    if (sharded.vaultLockedResponse) {
      handleVaultLockedPause({
        deps, projectId, run, job, recordId: record.id, serviceTier, pdfDocument,
        req: { systemPrompt: stageCfg.systemPrompt, userPrompt: '' }, callRes: sharded.vaultLockedResponse, activePrice, currentSpentUsd: run.spentUsd,
      });
      break;
    }
    if (sharded.handled && sharded.pdfDocument !== undefined) pdfDocument = sharded.pdfDocument;
    const baseUserPrompt = sharded.handled && sharded.userPrompt ? sharded.userPrompt : renderUserPromptForStageRecord(deps, projectId, stage, stageCfg.userPromptTemplate, record);
    const estCost = estimateSingleRecordCall({
      deps, projectId, run, stage, systemPrompt: stageCfg.systemPrompt,
      renderedUserPrompt: baseUserPrompt, pageCount: pdfPageCount, spec, activePrice,
    });
    const nextCallEstimatedCost = estCost.estimatedCostUsd;
    if (checkBudgetCap(deps, projectId, run, nextCallEstimatedCost)) {
      deps.screening.updateJobStatus(projectId, job.id, {
        status: 'QUEUED', attempts: Math.max(0, job.attempts - 1), updatedAt: deps.clock.nowIso(),
      });
      break;
    }

    let currentSpentUsd = run.spentUsd, attemptNumber = 1;
    let currentUserPrompt = baseUserPrompt, activeCallRecordId: string | null = null;
    let isSchemaRepairAttempt = false, usedSchemaRepair = false;

    while (attemptNumber <= 4) {
      if (checkBudgetCap(deps, projectId, { ...run, spentUsd: currentSpentUsd }, nextCallEstimatedCost)) {
        deps.screening.updateJobStatus(projectId, job.id, {
          status: 'QUEUED', attempts: Math.max(0, job.attempts - 1), updatedAt: deps.clock.nowIso(),
        });
        break;
      }

      const req = buildStageLlmRequest({
        appSettings: deps.appSettings,
        run,
        stage,
        systemPrompt: stageCfg.systemPrompt,
        userPrompt: currentUserPrompt,
        responseSchema: stageCfg.responseSchema,
        recordId: record.id,
        attemptNumber,
        serviceTier,
        pdfDocument,
      });

      let callRes;
      try {
        callRes = await deps.llmProvider.generate(req);
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : String(err);
    const isVault = /vault is locked|no .*key|missing_api_key/i.test(errMsg);
    callRes = {
      status: isVault ? ('not_sent' as const) : ('error' as const), errorCode: isVault ? 'VAULT_LOCKED' : '500',
      errorMessage: isVault ? (errMsg || 'Worker has no Gemini key (vault locked)') : errMsg, retryable: !isVault,
      rawResponseText: '', inputTokens: 0, outputTokens: 0, thinkingTokens: 0, durationMs: 0,
    };
      }

      if (callRes.errorCode === 'VAULT_LOCKED' || callRes.errorCode === 'MISSING_API_KEY') {
        handleVaultLockedPause({
          deps, projectId, run, job, recordId: record.id, serviceTier,
          pdfDocument, req, callRes, activePrice, currentSpentUsd,
        });
        break;
      }

      const callRecorded = buildAndRecordLlmCall({
        deps, projectId, run, jobId: job.id, recordId: record.id, attemptNumber,
        serviceTier, pdfDocument, req, callRes, activePrice, currentSpentUsd,
        estimatedCallCostUsd: nextCallEstimatedCost, isSchemaRepairAttempt,
      });
      currentSpentUsd = callRecorded.newSpentUsd;
      activeCallRecordId = callRecorded.callRecordId;

      const isCutoff = isOutputTokenCutoff({
        status: callRes.status, finishReason: callRes.finishReason,
        outputTokens: callRes.outputTokens, thinkingTokens: callRes.thinkingTokens,
        lastSegmentOutputTokens: callRes.lastSegmentOutputTokens,
        lastSegmentThinkingTokens: callRes.lastSegmentThinkingTokens,
        lastSegmentFinishReason: callRes.lastSegmentFinishReason,
        maxOutputTokens: run.maxOutputTokens,
      });
      if (isCutoff) {
        onCallOutcome?.({ success: true });
        latestStageResult = handleOutputTokenCutoff({
          deps, projectId, run, job, recordId: record.id, stage, llmCallId: activeCallRecordId,
          attempts: attemptNumber,
        });
        jobsProcessed += 1;
        break;
      }

      if (callRes.status === 'incomplete') {
        callRes = {
          ...callRes,
          status: 'error',
          errorCode: 'INCOMPLETE_RESPONSE',
          errorMessage: 'Response incomplete without reaching token limit',
          retryable: true,
        };
      }

      if (callRes.status === 'error') {
        onCallOutcome?.({ success: false, errorCode: callRes.errorCode });
        const isTimeout = /timeout/i.test(callRes.errorMessage ?? '');
        const isOverload = isOverloadErrorCode(callRes.errorCode, callRes.errorMessage);
        const randBytes = isOverload && deps.clock ? deps.clock.randomBytes(2) : null;
        const randomValue =
          randBytes && randBytes[0] !== undefined && randBytes[1] !== undefined
            ? ((randBytes[0] << 8) | randBytes[1]) / 65535
            : 0;
        const retryDecision = evaluateRetryDecision({
          attemptNumber,
          errorCodeOrStatus: callRes.errorCode ?? (isTimeout ? 'TIMEOUT' : '500'),
          errorMessage: callRes.errorMessage,
          serviceTier,
          randomValue,
          isOverload,
        });

        if (retryDecision.shouldRetry) {
          attemptNumber++;
          const lastError = retryDecision.isOverload ? 'waiting for provider capacity' : callRes.errorMessage;
          const lastErrorCode = retryDecision.isOverload ? 'WAITING_FOR_CAPACITY' : callRes.errorCode;
          deps.screening.updateJobStatus(projectId, job.id, {
            status: 'RUNNING',
            attempts: attemptNumber - 1,
            lastError,
            lastErrorCode,
            updatedAt: deps.clock.nowIso(),
          });
          const sleeper = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
          await sleeper(retryDecision.delayMs);
          continue;
        }

        const failReason = retryDecision.terminalReason === 'Flex capacity unavailable'
          ? 'Flex capacity unavailable. Try standard tier or retry later.'
          : (retryDecision.terminalReason ?? callRes.errorMessage ?? 'LLM call failed.');

        failJobAndIncrementCounter({
          deps, projectId, runId, jobId: job.id, attempts: attemptNumber,
          lastError: `Record ${record.id}: ${failReason}`,
          lastErrorCode: isTimeout || callRes.errorCode === 'TIMEOUT' ? 'LLM_TIMEOUT' : 'LLM_HTTP_ERROR',
        });
        jobsProcessed += 1;
        break;
      }

      const built = validateAndBuildStageResult({
        deps, id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)), projectId,
        runId: run.id, llmCallId: activeCallRecordId, stage, protocol, record,
        rawResponseText: callRes.rawResponseText, createdAt: deps.clock.nowIso(),
      });

      if (built.ok) {
        onCallOutcome?.({ success: true, errorCode: null });
        deps.screening.insertStageResult(projectId, built.value);
        if (stage === 'STAGE_4') {
          saveStage4CodingEntityIfApplicable({
            deps, projectId, run, protocol, record,
            builtStageResult: built.value, activeCallRecordId, promptSha256: stageCfg.promptSha256,
          });
        }
        deps.screening.updateJobStatus(projectId, job.id, {
          status: 'SUCCEEDED', attempts: attemptNumber, lastError: null, updatedAt: built.value.createdAt,
        });
        deps.screening.incrementRunCounters(projectId, runId, { completedJobs: 1 });
        latestStageResult = built.value;
        jobsProcessed += 1;
        checkMissingUsageStreakPause(deps, projectId, runId);
        break;
      }

      if (attemptNumber < 2) {
        currentUserPrompt = buildStageRepairPrompt(stage, baseUserPrompt, built.error);
        attemptNumber++;
        isSchemaRepairAttempt = true;
        usedSchemaRepair = true;
        deps.screening.updateJobStatus(projectId, job.id, {
          status: 'RUNNING', attempts: attemptNumber - 1,
          lastError: `Schema validation error: ${built.error}`, updatedAt: deps.clock.nowIso(),
        });
        continue;
      }

      failJobAndIncrementCounter({
        deps, projectId, runId, jobId: job.id, attempts: attemptNumber,
        lastError: `Record ${record.id}: Schema repair retry failed — ${built.error}`,
        lastErrorCode: 'SCHEMA_VALIDATION_FAILED',
      });
      jobsProcessed += 1;
      break;
    }
    if (usedSchemaRepair && checkRepairRatePause(deps, projectId, runId)) break;
  }

  const refreshedRun = finalizeRunStatusIfFinished(deps, projectId, runId);
  return ok({ run: refreshedRun, jobsProcessed, latestStageResult });
}
