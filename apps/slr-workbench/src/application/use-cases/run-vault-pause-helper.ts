import { formatProviderDisplayLabel } from '@/domain/llm/model-profile-policy';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  JobRecord,
  ModelPrice,
  RunRecord,
  ScreeningStage,
  ServiceTier,
  StageResult,
  TechnicalErrorCode,
} from '@/domain/screening/types';
import type { InteractionsPdfInput } from '@/domain/screening/interactions-request-builder';
import type { LlmGenerateResponse } from '@/application/ports/screening-ports';
import type { ScreeningUseCaseDeps } from './screening-dto';
import { buildAndRecordLlmCall, buildPdfLimitExceededResult } from './run-executor-helpers';

export function handlePdfLimitExceeded(params: {
  readonly deps: ScreeningUseCaseDeps;
  readonly projectId: string;
  readonly run: RunRecord;
  readonly job: JobRecord;
  readonly recordId: string;
  readonly stage: ScreeningStage;
  readonly limitReason: string | null;
  readonly errorCode?: TechnicalErrorCode;
}): StageResult {
  const limitIso = params.deps.clock.nowIso();
  const limitResult = buildPdfLimitExceededResult({
    deps: params.deps,
    projectId: params.projectId,
    run: params.run,
    jobId: params.job.id,
    recordId: params.recordId,
    stage: params.stage,
    limitIso,
    limitReason: params.limitReason,
    errorCode: params.errorCode,
  });
  const effectiveCode = params.errorCode ?? 'PDF_LIMIT_EXCEEDED';
  params.deps.screening.insertStageResult(params.projectId, limitResult);
  params.deps.screening.updateJobStatus(params.projectId, params.job.id, {
    status: 'SUCCEEDED',
    attempts: 0,
    lastError: params.limitReason ?? 'PDF exceeded limits (>50MB or >1000 pages)',
    lastErrorCode: effectiveCode,
    updatedAt: limitIso,
  });
  params.deps.screening.incrementRunCounters(params.projectId, params.run.id, {
    completedJobs: 1,
  });
  return limitResult;
}

export function handleVaultLockedPause(params: {
  readonly deps: ScreeningUseCaseDeps;
  readonly projectId: string;
  readonly run: RunRecord;
  readonly job: JobRecord;
  readonly recordId: string;
  readonly serviceTier: ServiceTier;
  readonly pdfDocument: InteractionsPdfInput | null;
  readonly req: Record<string, unknown>;
  readonly callRes: LlmGenerateResponse;
  readonly activePrice: ModelPrice | null;
  readonly currentSpentUsd: number;
}): void {
  buildAndRecordLlmCall({
    deps: params.deps,
    projectId: params.projectId,
    run: params.run,
    jobId: params.job.id,
    recordId: params.recordId,
    attemptNumber: params.job.attempts,
    serviceTier: params.serviceTier,
    pdfDocument: params.pdfDocument,
    req: params.req,
    callRes: params.callRes,
    activePrice: params.activePrice,
    currentSpentUsd: params.currentSpentUsd,
  });

  const pauseReason =
    params.callRes.errorMessage?.trim() ||
    (params.run.provider === 'GEMINI'
      ? 'Worker has no Gemini key (vault locked)'
      : `Worker has no ${formatProviderDisplayLabel(params.run.provider)} API key (vault locked)`);

  const pauseIso = params.deps.clock.nowIso();
  params.deps.screening.updateJobStatus(params.projectId, params.job.id, {
    status: 'QUEUED',
    attempts: Math.max(0, params.job.attempts - 1),
    lastError: pauseReason,
    updatedAt: pauseIso,
  });

  params.deps.screening.updateRunStatusAndCounters(params.projectId, params.run.id, {
    status: 'PAUSED',
  });

  params.deps.auditEvents.insertProjectScoped(params.projectId, {
    id: generateUlid(params.deps.clock.nowMs(), params.deps.clock.randomBytes(10)),
    eventType: 'RUN_PAUSED_VAULT_LOCKED',
    entityType: 'run',
    entityId: params.run.id,
    payloadJson: JSON.stringify({
      reason: pauseReason,
      jobId: params.job.id,
      recordId: params.recordId,
    }),
    createdAt: pauseIso,
  });
}

export function failJobAndIncrementCounter(params: {
  readonly deps: ScreeningUseCaseDeps;
  readonly projectId: string;
  readonly runId: string;
  readonly jobId: string;
  readonly attempts?: number;
  readonly lastError: string;
  readonly lastErrorCode?: string | null;
}): void {
  params.deps.screening.updateJobStatus(params.projectId, params.jobId, {
    status: 'FAILED',
    attempts: params.attempts,
    lastError: params.lastError,
    lastErrorCode: params.lastErrorCode ?? null,
    updatedAt: params.deps.clock.nowIso(),
  });
  params.deps.screening.incrementRunCounters(params.projectId, params.runId, {
    failedJobs: 1,
  });
}

export function handlePdfMissingOnDisk(params: {
  readonly deps: ScreeningUseCaseDeps;
  readonly projectId: string;
  readonly run: RunRecord;
  readonly job: JobRecord;
  readonly recordId: string;
  readonly stage: ScreeningStage;
}): void {
  const skipIso = params.deps.clock.nowIso();
  params.deps.screening.updateJobStatus(params.projectId, params.job.id, {
    status: 'CANCELLED',
    attempts: 0,
    lastError: 'skipped: file missing on disk',
    lastErrorCode: 'PDF_MISSING_ON_DISK',
    updatedAt: skipIso,
  });
  params.deps.auditEvents.insertProjectScoped(params.projectId, {
    id: generateUlid(params.deps.clock.nowMs(), params.deps.clock.randomBytes(10)),
    eventType: 'RUN_RECORD_SKIPPED',
    entityType: 'run',
    entityId: params.run.id,
    payloadJson: JSON.stringify({
      jobId: params.job.id,
      recordId: params.recordId,
      stage: params.stage,
      reason: 'MISSING_ON_DISK',
      message: 'skipped: file missing on disk',
    }),
    createdAt: skipIso,
  });
}
