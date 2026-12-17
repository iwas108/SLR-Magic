import type { BatchLlmProviderPort, BatchResultLine } from '@/application/ports';
import { resolveBatchMaxOutputTokens } from '@/domain/screening/batch-request-builder';
import { findActivePrice } from '@/domain/screening/model-data';
import { computeCallCostUsd } from '@/domain/screening/prompt-and-cost';
import type { BatchJobRecord, BatchUploadedFileRef, JobRecord, LlmCallRecord, RunRecord, ScreeningStage, TechnicalErrorCode } from '@/domain/screening/types';
import { sha256Hex } from '@/domain/shared/sha256';
import { generateUlid } from '@/domain/shared/ulid';
import { cleanupBatchFiles } from './batch-run-cleanup';
import { insertTechnicalNotAssessedResult } from './batch-run-ingest-helpers';
import { handleOutputTokenCutoff, isOutputTokenCutoff } from './run-cutoff-helper';
import { finalizeRunStatusIfFinished } from './run-executor-helpers';
import { getStagePromptAndSchemaConfig, validateAndBuildStageResult } from './run-stage-helper';
import { saveStage4CodingEntityIfApplicable } from './run-stage4-executor-helper';
import type { ScreeningUseCaseDeps } from './screening-dto';

const nextId = (deps: ScreeningUseCaseDeps): string => generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));

export async function ingestSucceededBatchJob(
  deps: ScreeningUseCaseDeps,
  batchProvider: BatchLlmProviderPort,
  projectId: string,
  run: RunRecord,
  batchJob: BatchJobRecord,
): Promise<void> {
  const protocol = deps.protocols.findById(projectId, run.protocolVersionId);
  if (!protocol) throw new Error(`Protocol version not found: ${run.protocolVersionId}`);
  const stage: ScreeningStage = run.stage;
  const stageCfg = getStagePromptAndSchemaConfig(protocol, stage);
  const results = batchJob.outputFileName ? await batchProvider.downloadBatchResults(batchJob.outputFileName) : [];
  const prices = run.provider === 'GEMINI' ? deps.screening.findModelPrices(run.modelId) : [];
  const submitPrice = run.provider === 'GEMINI' ? findActivePrice(prices, run.modelId, 'batch', batchJob.submittedAt ?? run.startedAt ?? run.createdAt) : null;
  const jobsById = new Map(deps.screening.listJobsByRun(projectId, run.id).map((j) => [j.id, j] as const));
  const filesByRecordId = new Map(batchJob.uploadedPdfFiles.map((f) => [f.recordId, f] as const));

  const seenJobIds = new Set<string>();
  for (const line of results) {
    const job = jobsById.get(line.key);
    if (!job) continue;
    seenJobIds.add(job.id);
    if (job.status === 'SUCCEEDED' || job.status === 'FAILED' || job.status === 'CANCELLED') continue;
    ingestSingleBatchLine({ deps, projectId, run, protocol, stage, stageCfg, batchJob, job, fileRef: filesByRecordId.get(job.recordId) ?? null, submitPrice, line });
  }

  const missingIso = deps.clock.nowIso();
  const batchMaxTokens = resolveBatchMaxOutputTokens(run.maxOutputTokens ?? 32_768);
  for (const job of jobsById.values()) {
    if (job.status === 'RUNNING' && job.claimedBy === `batch:${batchJob.id}` && !seenJobIds.has(job.id)) {
      const callId = nextId(deps);
      const errMsg = 'Batch output omitted this record.';
      const fileRef = filesByRecordId.get(job.recordId) ?? null;
      const baseCall = buildBaseBatchCall({ callId, projectId, run, job, batchJob, fileRef, batchMaxTokens, nowIso: missingIso });
      deps.screening.insertLlmCall(projectId, {
        ...baseCall, status: 'error', errorCode: 'LLM_HTTP_ERROR', errorMessage: errMsg,
        rawResponseText: '', inputTokens: 0, outputTokens: 0, thinkingTokens: 0, cachedTokens: 0, usageJson: null, costUsd: 0, durationMs: 0,
      });
      insertTechnicalNotAssessedResult(deps, projectId, run, callId, job.recordId, stage, 'LLM_HTTP_ERROR', errMsg, missingIso);
      deps.screening.updateJobStatus(projectId, job.id, { status: 'FAILED', lastError: errMsg, lastErrorCode: 'LLM_HTTP_ERROR', updatedAt: missingIso });
      deps.screening.incrementRunCounters(projectId, run.id, { failedJobs: 1 });
    }
  }

  const doneIso = deps.clock.nowIso();
  await cleanupBatchFiles({ deps, batchProvider, projectId, batchJob });
  deps.screening.updateBatchJob?.(projectId, batchJob.id, { state: 'INGESTED', completedAt: doneIso, updatedAt: doneIso });
  finalizeRunStatusIfFinished(deps, projectId, run.id);
}

function buildBaseBatchCall(params: {
  callId: string; projectId: string; run: RunRecord; job: JobRecord; batchJob: BatchJobRecord;
  fileRef: BatchUploadedFileRef | null; batchMaxTokens: number; nowIso: string;
}) {
  const { callId, projectId, run, job, batchJob, fileRef, batchMaxTokens, nowIso } = params;
  return {
    id: callId, projectId, runId: run.id, jobId: job.id, recordId: job.recordId,
    attemptNumber: Math.max(1, job.attempts), provider: run.provider, modelId: run.modelId,
    thinkingLevel: run.thinkingLevel, interactionId: null, serviceTier: 'batch' as const,
    temperature: run.temperature, maxOutputTokens: batchMaxTokens,
    inputMethod: (fileRef ? 'files' : 'text_only') as 'files' | 'text_only',
    pdfSha256: fileRef?.uploadedFileSha256 ?? null, derivativeId: fileRef?.derivativeId ?? null,
    originalFileSha256: fileRef?.originalFileSha256 ?? null, uploadedFileSha256: fileRef?.uploadedFileSha256 ?? null,
    fileUri: fileRef?.fileUri ?? null, requestHash: sha256Hex(`${batchJob.id}:${job.id}`),
    rawRequestJson: null, streamed: false, segments: 1, sdkVersion: '2.30.0', batchJobId: batchJob.id, createdAt: nowIso,
  };
}

function ingestSingleBatchLine(params: {
  readonly deps: ScreeningUseCaseDeps; readonly projectId: string; readonly run: RunRecord;
  readonly protocol: NonNullable<ReturnType<ScreeningUseCaseDeps['protocols']['findById']>>;
  readonly stage: ScreeningStage; readonly stageCfg: ReturnType<typeof getStagePromptAndSchemaConfig>;
  readonly batchJob: BatchJobRecord; readonly job: JobRecord; readonly fileRef: BatchUploadedFileRef | null;
  readonly submitPrice: ReturnType<typeof findActivePrice>; readonly line: BatchResultLine;
}): void {
  const { deps, projectId, run, protocol, stage, stageCfg, batchJob, job, fileRef, submitPrice, line } = params;
  const nowIso = deps.clock.nowIso();
  const batchMaxTokens = resolveBatchMaxOutputTokens(run.maxOutputTokens ?? 32_768);
  const callId = nextId(deps);
  const baseCall = buildBaseBatchCall({ callId, projectId, run, job, batchJob, fileRef, batchMaxTokens, nowIso });

  if (line.error || !line.response) {
    const errMsg = line.error?.message ?? 'Batch item failed';
    deps.screening.insertLlmCall(projectId, {
      ...baseCall, status: 'error', errorCode: 'LLM_ERROR', errorMessage: errMsg,
      rawResponseText: '', inputTokens: 0, outputTokens: 0, thinkingTokens: 0, cachedTokens: 0, usageJson: null, costUsd: 0, durationMs: 0,
    });
    insertTechnicalNotAssessedResult(deps, projectId, run, callId, job.recordId, stage, 'LLM_HTTP_ERROR', errMsg, nowIso);
    deps.screening.updateJobStatus(projectId, job.id, { status: 'FAILED', lastError: errMsg, lastErrorCode: 'LLM_HTTP_ERROR', updatedAt: nowIso });
    deps.screening.incrementRunCounters(projectId, run.id, { failedJobs: 1 });
    return;
  }

  const resp = line.response;
  const cutoff = isOutputTokenCutoff({
    status: 'completed', finishReason: resp.finishReason, outputTokens: resp.outputTokens,
    thinkingTokens: resp.thinkingTokens, maxOutputTokens: batchMaxTokens,
  });
  const costUsd = computeCallCostUsd({
    inputTokens: resp.inputTokens, outputTokens: resp.outputTokens, thinkingTokens: resp.thinkingTokens, cachedTokens: resp.cachedTokens, price: submitPrice,
  });

  const callRecord: LlmCallRecord = {
    ...baseCall,
    status: cutoff ? 'incomplete' : 'completed',
    errorCode: cutoff ? 'OUTPUT_TOKEN_CUTOFF' : null,
    errorMessage: cutoff ? `Batch output truncated at ${batchMaxTokens} tokens` : null,
    rawResponseText: resp.rawResponseText, inputTokens: resp.inputTokens, outputTokens: resp.outputTokens,
    thinkingTokens: resp.thinkingTokens, cachedTokens: resp.cachedTokens, usageJson: resp.usageJson, costUsd, durationMs: 0,
  };
  deps.screening.insertLlmCall(projectId, callRecord);

  if (cutoff) {
    if (stage === 'STAGE_4') deps.screening.requeueJobForLiveFallback?.(projectId, job.id, nowIso);
    else handleOutputTokenCutoff({ deps, projectId, run, job, recordId: job.recordId, stage, llmCallId: callId });
    deps.screening.incrementRunCounters(projectId, run.id, { spentUsd: costUsd });
    return;
  }

  const record = deps.identification.findRecordById(projectId, job.recordId);
  if (!record) return;
  const built = validateAndBuildStageResult({
    deps, id: nextId(deps), projectId, runId: run.id, llmCallId: callId, stage, protocol, record, rawResponseText: resp.rawResponseText, createdAt: nowIso,
  });

  if (built.ok) {
    deps.screening.insertStageResult(projectId, built.value);
    if (stage === 'STAGE_4') {
      saveStage4CodingEntityIfApplicable({ deps, projectId, run, protocol, record, builtStageResult: built.value, activeCallRecordId: callId, promptSha256: stageCfg.promptSha256 });
    }
    deps.screening.updateJobStatus(projectId, job.id, { status: 'SUCCEEDED', updatedAt: nowIso });
    deps.screening.incrementRunCounters(projectId, run.id, { completedJobs: 1, spentUsd: costUsd });
    return;
  }

  const validationCode: TechnicalErrorCode = built.code === 'VALIDATION_ERROR' ? 'SCHEMA_VALIDATION_FAILED' : 'PARSE_FAILED';
  insertTechnicalNotAssessedResult(deps, projectId, run, callId, job.recordId, stage, validationCode, built.error, nowIso);
  deps.screening.updateJobStatus(projectId, job.id, { status: 'FAILED', lastError: built.error, lastErrorCode: validationCode, updatedAt: nowIso });
  deps.screening.incrementRunCounters(projectId, run.id, { failedJobs: 1, spentUsd: costUsd });
}
