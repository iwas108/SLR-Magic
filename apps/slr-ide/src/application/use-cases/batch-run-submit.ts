import type { BatchLlmProviderPort } from '@/application/ports';
import {
  buildBatchGenerateContentRequest,
  resolveBatchMaxOutputTokens,
  type BuiltBatchJsonlEntry,
} from '@/domain/screening/batch-request-builder';
import { resolveBatchUploadConcurrency } from '@/domain/screening/batch-submission-progress';
import { findActivePrice } from '@/domain/screening/model-data';
import { estimateStageRunCost } from '@/domain/screening/prompt-and-cost';
import type {
  BatchJobRecord,
  BatchSubmissionPhase,
  BatchSubmissionProgress,
  BatchUploadedFileRef,
  JobRecord,
  RunRecord,
  ScreeningStage,
} from '@/domain/screening/types';
import { generateUlid } from '@/domain/shared/ulid';
import { cleanupBatchFiles } from './batch-run-cleanup';
import {
  buildPreviousFilesMap,
  estimateInitialUploadBytes,
  finalizeInterruptedSubmission,
  recoverInterruptedSubmittingBatches,
} from './batch-run-submit-helpers';
import { checkRunControlStop, prepareAndUploadQueuedEntries } from './batch-run-submit-upload';
import { checkBudgetCap, finalizeRunStatusIfFinished } from './run-executor-helpers';
import { getStagePromptAndSchemaConfig } from './run-stage-helper';
import type { ScreeningUseCaseDeps } from './screening-dto';

function nextId(deps: ScreeningUseCaseDeps): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export async function submitNewBatchJob(
  deps: ScreeningUseCaseDeps,
  batchProvider: BatchLlmProviderPort,
  projectId: string,
  run: RunRecord,
  queuedJobs: readonly JobRecord[],
  existingBatches: readonly BatchJobRecord[],
  options?: { readonly uploadConcurrency?: number }
): Promise<{ readonly action: 'SUBMITTED' | 'IDLE' | 'CANCELLED' | 'FAILED' }> {
  const protocol = deps.protocols.findById(projectId, run.protocolVersionId);
  if (!protocol) throw new Error(`Protocol version not found: ${run.protocolVersionId}`);
  const stage: ScreeningStage = run.stage;
  const stageCfg = getStagePromptAndSchemaConfig(protocol, stage);
  const nowIso = deps.clock.nowIso();
  recoverInterruptedSubmittingBatches(deps, projectId, existingBatches, nowIso);
  const previousFilesByRecord = buildPreviousFilesMap(existingBatches, nowIso);
  const uploadConcurrency = stage === 'STAGE_1' ? 1 : resolveBatchUploadConcurrency(options?.uploadConcurrency);
  const { totalBytes, plannedBytesByJobId } = estimateInitialUploadBytes({
    deps, projectId, stage, queuedJobs, previousFilesByRecord, nowIso,
  });

  const batchJobId = nextId(deps);
  const initialProgress: BatchSubmissionProgress = {
    phase: stage === 'STAGE_1' ? 'PREPARING' : 'UPLOADING_PDFS',
    totalRecords: queuedJobs.length,
    processedRecords: 0,
    uploadedPdfCount: 0,
    reusedPdfCount: 0,
    skippedCount: 0,
    uploadedBytes: 0,
    totalBytes,
    concurrency: uploadConcurrency,
    startedAt: nowIso,
    updatedAt: nowIso,
  };
  const batchRecord: BatchJobRecord = {
    id: batchJobId, projectId, runId: run.id, batchName: null, stage, state: 'SUBMITTING',
    inputFileName: null, outputFileName: null, uploadedPdfFiles: [], requestCount: queuedJobs.length,
    succeededCount: 0, failedCount: 0, submittedAt: null, completedAt: null, lastPolledAt: null,
    errorMessage: null, filesDeletedAt: null, submissionProgress: initialProgress, createdAt: nowIso, updatedAt: nowIso,
  };
  deps.screening.insertBatchJob?.(projectId, batchRecord);

  const prep = await prepareAndUploadQueuedEntries({
    deps, batchProvider, projectId, run, stage, userPromptTemplate: stageCfg.userPromptTemplate,
    queuedJobs, previousFilesByRecord, batchJobId, totalBytesInitial: totalBytes,
    plannedBytesByJobId, uploadConcurrency, startedAt: nowIso,
  });

  const effectiveStop = prep.stopReason ?? checkRunControlStop(deps, projectId, run.id);
  if (effectiveStop !== null) {
    return finalizeInterruptedSubmission({
      deps, batchProvider, projectId, run, batchRecord,
      uploadedPdfFiles: prep.uploadedPdfFiles, stopReason: effectiveStop, uploadErrorMsg: prep.uploadErrorMsg,
    });
  }

  if (prep.eligibleEntries.length === 0) {
    const emptyIso = deps.clock.nowIso();
    deps.screening.updateBatchJob?.(projectId, batchJobId, {
      state: 'CANCELLED', requestCount: 0, errorMessage: 'No eligible records to submit',
      submissionProgress: null, completedAt: emptyIso, updatedAt: emptyIso,
    });
    finalizeRunStatusIfFinished(deps, projectId, run.id);
    return { action: 'IDLE' };
  }

  let totalPdfPages = 0;
  let totalPromptChars = 0;
  for (const e of prep.eligibleEntries) {
    totalPdfPages += e.pageCount;
    totalPromptChars += stageCfg.systemPrompt.length + e.userPrompt.length;
  }
  const spec = run.provider === 'GEMINI' ? deps.screening.findModelSpec(run.modelId) : null;
  const prices = run.provider === 'GEMINI' ? deps.screening.findModelPrices(run.modelId) : [];
  const batchPrice = run.provider === 'GEMINI' ? findActivePrice(prices, run.modelId, 'batch', nowIso) : null;
  const pastUsage = deps.screening.getPastUsageStats(projectId, {
    stage, modelId: run.modelId, serviceTier: 'batch', thinkingLevel: run.thinkingLevel,
  });
  const stage2PastUsage = stage === 'STAGE_3' || stage === 'STAGE_4'
    ? deps.screening.getPastUsageStats(projectId, {
        stage: 'STAGE_2', modelId: run.modelId, serviceTier: 'batch', thinkingLevel: run.thinkingLevel,
      })
    : null;
  const est = estimateStageRunCost({
    stage, recordCount: prep.eligibleEntries.length, systemPrompt: stageCfg.systemPrompt,
    totalRenderedPromptChars: totalPromptChars, totalPdfPages, modelSpec: spec,
    activePrice: batchPrice, thinkingLevel: run.thinkingLevel, pastUsage, stage2PastUsage,
    maxOutputTokens: run.maxOutputTokens ?? 32_768, stream: false,
  });

  const uploadedPdfFiles = prep.eligibleEntries.map((e) => e.pdfRef).filter((x): x is BatchUploadedFileRef => x !== null);
  if (checkBudgetCap(deps, projectId, run, est.estimatedCostUsd)) {
    const capIso = deps.clock.nowIso();
    deps.screening.updateBatchJob?.(projectId, batchJobId, {
      state: 'FAILED', requestCount: 0, uploadedPdfFiles, submissionProgress: null,
      errorMessage: 'Budget cap exceeded at batch submit time', completedAt: capIso, updatedAt: capIso,
    });
    if (uploadedPdfFiles.length > 0) {
      await cleanupBatchFiles({ deps, batchProvider, projectId, batchJob: { ...batchRecord, uploadedPdfFiles } });
    }
    return { action: 'FAILED' };
  }

  const requests: BuiltBatchJsonlEntry[] = prep.eligibleEntries.map((entry) =>
    buildBatchGenerateContentRequest({
      key: entry.job.id, systemPrompt: stageCfg.systemPrompt, userPrompt: entry.userPrompt,
      responseSchema: stageCfg.responseSchema, thinkingLevel: run.thinkingLevel,
      thinkingMode: spec?.thinkingMode ?? 'levels',
      maxOutputTokens: resolveBatchMaxOutputTokens(run.maxOutputTokens ?? 32_768),
      pdfRef: entry.pdfRef ? { fileUri: entry.pdfRef.fileUri, mimeType: 'application/pdf' } : null,
    })
  );

  const updatePhase = (phase: BatchSubmissionPhase): void => {
    const ts = deps.clock.nowIso();
    deps.screening.updateBatchJob?.(projectId, batchJobId, {
      requestCount: requests.length,
      uploadedPdfFiles,
      submissionProgress: { ...prep.latestProgress, phase, updatedAt: ts },
      updatedAt: ts,
    });
  };
  updatePhase('UPLOADING_JSONL');

  try {
    const submitted = await batchProvider.submitBatch({
      modelId: run.modelId,
      displayName: `slr-${run.id.slice(-8)}-${stage.toLowerCase()}`,
      requests,
      onPhaseChange: (phase) => updatePhase(phase),
    });
    const submitIso = deps.clock.nowIso();
    deps.screening.claimJobsForBatch?.(projectId, prep.eligibleEntries.map((e) => e.job.id), batchJobId, submitIso);
    deps.screening.updateBatchJob?.(projectId, batchJobId, {
      batchName: submitted.batchName, inputFileName: submitted.inputFileName,
      state: 'PENDING', submissionProgress: null, submittedAt: submitIso, lastPolledAt: submitIso, updatedAt: submitIso,
    });
    return { action: 'SUBMITTED' };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const failIso = deps.clock.nowIso();
    deps.screening.updateBatchJob?.(projectId, batchJobId, {
      state: 'FAILED', errorMessage: errMsg, submissionProgress: null, completedAt: failIso, updatedAt: failIso,
    });
    await cleanupBatchFiles({ deps, batchProvider, projectId, batchJob: { ...batchRecord, uploadedPdfFiles } });
    for (const entry of prep.eligibleEntries) {
      deps.screening.updateJobStatus(projectId, entry.job.id, {
        status: 'FAILED', lastError: errMsg, lastErrorCode: 'LLM_HTTP_ERROR', updatedAt: failIso,
      });
      deps.screening.incrementRunCounters(projectId, run.id, { failedJobs: 1 });
    }
    finalizeRunStatusIfFinished(deps, projectId, run.id);
    return { action: 'FAILED' };
  }
}
