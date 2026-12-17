import { findActivePrice } from '@/domain/screening/model-data';
import { estimateStageRunCost } from '@/domain/screening/prompt-and-cost';
import type { RunRecord, ScreeningStage, ServiceTier, RunThinkingLevel } from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import { getStagePromptAndSchemaConfig } from './run-stage-helper';
import type { ScreeningUseCaseDeps } from './screening-dto';

export interface RetryRunPreviewDto {
  readonly runId: string;
  readonly stage: ScreeningStage;
  readonly protocolVersionId: string;
  readonly protocolSemver?: string;
  readonly modelId: string;
  readonly provider: string;
  readonly serviceTier: ServiceTier;
  readonly thinkingLevel: RunThinkingLevel;
  readonly temperature: number | null;
  readonly maxOutputTokens: number | null;
  readonly stream: boolean;
  readonly concurrency: number;
  readonly totalCandidates: number;
  readonly retryableCount: number;
  readonly skippedCount: number;
  readonly skippedReasons: {
    readonly humanDecision: number;
    readonly validResult: number;
    readonly missingDerivative: number;
  };
  readonly estimatedInputTokens: number;
  readonly estimatedOutputTokens: number;
  readonly estimatedCostUsd: number;
  readonly worstCaseCostUsd: number;
  readonly estimateSourceLabel: string;
  readonly anyRunActive: boolean;
}

export interface RetryFailedJobsOptions {
  readonly includeTechnicalErrors?: boolean;
  readonly maxOutputTokens?: number;
  readonly concurrency?: number;
}

export function previewRetryFailedJobsForRun(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  runId: string
): Result<RetryRunPreviewDto> {
  const run = deps.screening.findRunById(projectId, runId);
  if (!run) return err('NOT_FOUND', `Run not found (id: ${runId}).`);

  if (run.status !== 'COMPLETED' && run.status !== 'PAUSED' && run.status !== 'FAILED' && run.status !== 'CANCELLED') {
    return err(
      'VALIDATION_ERROR',
      `Retry is only allowed on COMPLETED, PAUSED, FAILED, or CANCELLED runs (current status: ${run.status}).`
    );
  }

  const runs = deps.screening.listRuns(projectId);
  const anyRunActive = runs.some((r) => (r.status === 'RUNNING' || r.status === 'PAUSING') && r.id !== runId);

  const report = deps.screening.findRetryCandidates
    ? deps.screening.findRetryCandidates(projectId, runId)
    : { runId, retryableJobs: [], skippedJobs: [], totalRetryable: 0 };

  const skippedHuman = report.skippedJobs.filter((j) => j.skipReason === 'HUMAN_DECISION_EXISTS').length;
  const skippedValid = report.skippedJobs.filter((j) => j.skipReason === 'VALID_RESULT_EXISTS').length;
  const skippedDeriv = report.skippedJobs.filter((j) => j.skipReason === 'PDF_LIMIT_EXCEEDED_NO_DERIVATIVE').length;

  const tier: ServiceTier = run.serviceTier ?? 'standard';
  const protocol = deps.protocols.findById(projectId, run.protocolVersionId);
  const stageCfg = protocol ? getStagePromptAndSchemaConfig(protocol, run.stage) : null;
  const prices = run.provider === 'GEMINI' ? deps.screening.findModelPrices(run.modelId) : [];
  const activePrice = run.provider === 'GEMINI'
    ? findActivePrice(prices, run.modelId, tier, deps.clock.nowIso())
    : null;
  const spec = run.provider === 'GEMINI' ? deps.screening.findModelSpec(run.modelId) : null;

  const pastUsage = deps.screening.getPastUsageStats(projectId, {
    stage: run.stage,
    modelId: run.modelId,
    serviceTier: tier,
    thinkingLevel: run.thinkingLevel,
  });

  const stage2PastUsage =
    run.stage === 'STAGE_3' || run.stage === 'STAGE_4'
      ? deps.screening.getPastUsageStats(projectId, {
          stage: 'STAGE_2',
          modelId: run.modelId,
          serviceTier: tier,
          thinkingLevel: run.thinkingLevel,
        })
      : null;

  const est = estimateStageRunCost({
    stage: run.stage,
    recordCount: report.totalRetryable,
    systemPrompt: stageCfg?.systemPrompt ?? '',
    modelSpec: spec,
    activePrice,
    thinkingLevel: run.thinkingLevel,
    pastUsage,
    stage2PastUsage,
    maxOutputTokens: run.maxOutputTokens ?? undefined,
    stream: run.stream,
  });

  return ok({
    runId: run.id,
    stage: run.stage,
    protocolVersionId: run.protocolVersionId,
    protocolSemver: protocol?.semver,
    modelId: run.modelId,
    provider: run.provider,
    serviceTier: tier,
    thinkingLevel: run.thinkingLevel,
    temperature: run.temperature ?? null,
    maxOutputTokens: run.maxOutputTokens ?? null,
    stream: run.stream ?? false,
    concurrency: run.concurrency,
    totalCandidates: report.retryableJobs.length + report.skippedJobs.length,
    retryableCount: report.totalRetryable,
    skippedCount: report.skippedJobs.length,
    skippedReasons: {
      humanDecision: skippedHuman,
      validResult: skippedValid,
      missingDerivative: skippedDeriv,
    },
    estimatedInputTokens: est.estimatedInputTokens,
    estimatedOutputTokens: est.estimatedOutputTokens,
    estimatedCostUsd: est.estimatedCostUsd,
    worstCaseCostUsd: est.worstCaseCostUsd,
    estimateSourceLabel: est.estimateSourceLabel,
    anyRunActive,
  });
}

export function retryFailedJobsForRun(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  runId: string,
  options?: RetryFailedJobsOptions
): Result<RunRecord> {
  const run = deps.screening.findRunById(projectId, runId);
  if (!run) return err('NOT_FOUND', `Run not found (id: ${runId}).`);

  if (run.status !== 'COMPLETED' && run.status !== 'PAUSED' && run.status !== 'FAILED' && run.status !== 'CANCELLED') {
    return err(
      'VALIDATION_ERROR',
      `Retry failed jobs is only allowed on COMPLETED, PAUSED, FAILED, or CANCELLED runs (current status: ${run.status}).`
    );
  }

  const runs = deps.screening.listRuns(projectId);
  const anyActive = runs.some((r) => (r.status === 'RUNNING' || r.status === 'PAUSING') && r.id !== runId);
  if (anyActive) {
    return err('CONFLICT', 'Cannot retry jobs while another run is active.');
  }

  if (
    options?.maxOutputTokens !== undefined &&
    (!Number.isInteger(options.maxOutputTokens) || options.maxOutputTokens <= 0)
  ) {
    return err('VALIDATION_ERROR', 'maxOutputTokens must be a positive integer.');
  }

  if (options?.concurrency !== undefined) {
    if (!Number.isInteger(options.concurrency) || options.concurrency < 1) {
      return err('VALIDATION_ERROR', 'concurrency must be a positive integer.');
    }
    if (options.concurrency > run.concurrency) {
      return err(
        'VALIDATION_ERROR',
        `concurrency cannot be increased (must be ≤ current concurrency ${run.concurrency}).`
      );
    }
  }

  const nowIso = deps.clock.nowIso();
  let retriedCount = 0;
  let failedRetried = 0;
  let completedRetried = 0;

  if (deps.screening.findRetryCandidates && deps.screening.requeueJobs) {
    const report = deps.screening.findRetryCandidates(projectId, runId);
    if (report.totalRetryable === 0) {
      return err('VALIDATION_ERROR', 'No failed or recoverable technical-error jobs to retry for this run.');
    }
    retriedCount = report.totalRetryable;
    failedRetried = report.retryableJobs.filter((j) => j.previousStatus === 'FAILED').length;
    completedRetried = report.retryableJobs.filter((j) => j.previousStatus === 'SUCCEEDED').length;
    deps.screening.requeueJobs(
      projectId,
      runId,
      report.retryableJobs.map((j) => j.jobId),
      nowIso,
      options?.concurrency
    );
  } else {
    const includeTech = options?.includeTechnicalErrors ?? true;
    const recovery = deps.screening.retryRecoverableJobs
      ? deps.screening.retryRecoverableJobs(projectId, runId, nowIso, includeTech)
      : {
          totalRetried: deps.screening.retryFailedJobs(projectId, runId, nowIso, includeTech),
          failedRetried: deps.screening.listJobsByRun(projectId, runId).filter((j) => j.status === 'FAILED').length,
          completedRetried: 0,
        };
    if (recovery.totalRetried === 0) {
      return err('VALIDATION_ERROR', 'No failed or recoverable technical-error jobs to retry for this run.');
    }
    retriedCount = recovery.totalRetried;
    failedRetried = recovery.failedRetried;
    completedRetried = recovery.completedRetried;

    deps.screening.updateRunStatusAndCounters(projectId, runId, {
      status: 'RUNNING',
      finishedAt: null,
    });
    deps.screening.incrementRunCounters(projectId, runId, {
      failedJobs: -failedRetried,
      completedJobs: -completedRetried,
    });
  }

  if (options?.maxOutputTokens !== undefined && deps.screening.updateRunMaxOutputTokens) {
    deps.screening.updateRunMaxOutputTokens(projectId, runId, options.maxOutputTokens);
  }

  deps.auditEvents.insertProjectScoped(projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'RUN_FAILED_JOBS_RETRIED',
    entityType: 'run',
    entityId: runId,
    payloadJson: JSON.stringify({
      runId,
      retriedCount,
      failedRetried,
      completedRetried,
      concurrency: options?.concurrency ?? run.concurrency,
      maxOutputTokens: options?.maxOutputTokens ?? null,
      previousStatus: run.status,
      newStatus: 'RUNNING',
    }),
    createdAt: nowIso,
  });

  const updatedRun = deps.screening.findRunById(projectId, runId)!;
  return ok(updatedRun);
}
