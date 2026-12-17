import type { BatchLlmProviderPort } from '@/application/ports';
import { isFilesApiExpired } from '@/domain/screening/batch-request-builder';
import type {
  BatchSubmissionPhase,
  BatchSubmissionProgress,
  BatchUploadedFileRef,
  JobRecord,
  RunRecord,
  ScreeningStage,
} from '@/domain/screening/types';
import type { SubmissionStopReason } from './batch-run-submit-helpers';
import { loadRecordPdfDocument } from './run-pdf-loader';
import { renderUserPromptForStageRecord } from './run-stage-helper';
import { handlePdfLimitExceeded, handlePdfMissingOnDisk } from './run-vault-pause-helper';
import type { ScreeningUseCaseDeps } from './screening-dto';

export interface EligibleBatchEntry {
  readonly job: JobRecord;
  readonly pdfRef: BatchUploadedFileRef | null;
  readonly userPrompt: string;
  readonly pageCount: number;
}

export function checkRunControlStop(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  runId: string
): SubmissionStopReason | null {
  const latest = deps.screening.findRunById(projectId, runId);
  if (!latest || latest.status === 'CANCELLED') return 'CANCELLED';
  if (latest.status === 'PAUSING' || latest.status === 'PAUSED') return 'PAUSED';
  return null;
}

export async function prepareAndUploadQueuedEntries(params: {
  readonly deps: ScreeningUseCaseDeps;
  readonly batchProvider: BatchLlmProviderPort;
  readonly projectId: string;
  readonly run: RunRecord;
  readonly stage: ScreeningStage;
  readonly userPromptTemplate: string;
  readonly queuedJobs: readonly JobRecord[];
  readonly previousFilesByRecord: ReadonlyMap<string, BatchUploadedFileRef>;
  readonly batchJobId: string;
  readonly totalBytesInitial: number;
  readonly plannedBytesByJobId: ReadonlyMap<string, number>;
  readonly uploadConcurrency: number;
  readonly startedAt: string;
}): Promise<{
  readonly stopReason: SubmissionStopReason | null;
  readonly uploadErrorMsg: string | null;
  readonly eligibleEntries: readonly EligibleBatchEntry[];
  readonly uploadedPdfFiles: readonly BatchUploadedFileRef[];
  readonly latestProgress: BatchSubmissionProgress;
}> {
  const {
    deps, batchProvider, projectId, run, stage, userPromptTemplate, queuedJobs,
    previousFilesByRecord, batchJobId, plannedBytesByJobId, uploadConcurrency, startedAt,
  } = params;
  const totalRecords = queuedJobs.length;
  const resultsByIndex: Array<EligibleBatchEntry | null> = new Array<EligibleBatchEntry | null>(totalRecords).fill(null);
  const uploadedPdfFilesSoFar: BatchUploadedFileRef[] = [];
  let nextIdx = 0;
  let stopReason: SubmissionStopReason | null = null;
  let uploadErrorMsg: string | null = null;
  let processedRecords = 0;
  let uploadedPdfCount = 0;
  let reusedPdfCount = 0;
  let skippedCount = 0;
  let uploadedBytes = 0;
  let totalBytes = params.totalBytesInitial;
  let lastPersistedMs = deps.clock.nowMs();
  let sinceLastPersist = 0;

  const buildSnapshot = (phase: BatchSubmissionPhase): BatchSubmissionProgress => ({
    phase,
    totalRecords,
    processedRecords,
    uploadedPdfCount,
    reusedPdfCount,
    skippedCount,
    uploadedBytes,
    totalBytes,
    concurrency: uploadConcurrency,
    startedAt,
    updatedAt: deps.clock.nowIso(),
  });

  const persistProgress = (forceWithFiles: boolean): void => {
    const nowMs = deps.clock.nowMs();
    sinceLastPersist += 1;
    const isFinal = processedRecords >= totalRecords;
    if (!forceWithFiles && !isFinal && sinceLastPersist < 25 && nowMs - lastPersistedMs < 500) {
      return;
    }
    sinceLastPersist = 0;
    lastPersistedMs = nowMs;
    const progress = buildSnapshot(stage === 'STAGE_1' ? 'PREPARING' : 'UPLOADING_PDFS');
    deps.screening.updateBatchJob?.(projectId, batchJobId, {
      ...(forceWithFiles ? { uploadedPdfFiles: [...uploadedPdfFilesSoFar] } : {}),
      submissionProgress: progress,
      updatedAt: progress.updatedAt,
    });
  };

  const processOne = async (idx: number): Promise<void> => {
    const job = queuedJobs[idx]!;
    const nowIso = deps.clock.nowIso();
    const planned = plannedBytesByJobId.get(job.id);
    const plannedBytes = planned === undefined ? 0 : planned;
    const record = deps.identification.findRecordById(projectId, job.recordId);
    if (!record) {
      totalBytes = Math.max(uploadedBytes, totalBytes - plannedBytes);
      skippedCount += 1;
      processedRecords += 1;
      persistProgress(false);
      return;
    }

    let pdfRef: BatchUploadedFileRef | null = null;
    let pageCount = 0;
    let uploadedFreshPdf = false;
    if (stage !== 'STAGE_1') {
      const pdfRes = loadRecordPdfDocument(deps, projectId, record.id);
      if (pdfRes.exceedsLimits) {
        totalBytes = Math.max(uploadedBytes, totalBytes - plannedBytes);
        handlePdfLimitExceeded({
          deps, projectId, run, job, recordId: record.id, stage,
          limitReason: pdfRes.limitReason ?? null, errorCode: pdfRes.limitErrorCode,
        });
        skippedCount += 1;
        processedRecords += 1;
        persistProgress(false);
        return;
      }
      if (!pdfRes.isEligible || !pdfRes.pdfDocument) {
        totalBytes = Math.max(uploadedBytes, totalBytes - plannedBytes);
        handlePdfMissingOnDisk({ deps, projectId, run, job, recordId: record.id, stage });
        skippedCount += 1;
        processedRecords += 1;
        persistProgress(false);
        return;
      }
      pageCount = pdfRes.pageCount;
      const existingRef = previousFilesByRecord.get(record.id);
      if (existingRef && !isFilesApiExpired(existingRef.uploadedAt, nowIso)) {
        pdfRef = existingRef;
        uploadedPdfFilesSoFar.push(pdfRef);
        reusedPdfCount += 1;
      } else {
        try {
          const uploaded = await batchProvider.uploadPdfFile({
            filePath: pdfRes.pdfDocument.filePath,
            base64Data: pdfRes.pdfDocument.base64Data,
            mimeType: 'application/pdf',
          });
          pdfRef = {
            recordId: record.id,
            fileName: uploaded.fileName,
            fileUri: uploaded.fileUri,
            uploadedAt: deps.clock.nowIso(),
            originalFileSha256: pdfRes.pdfDocument.originalFileSha256 ?? pdfRes.pdfDocument.sha256Hex,
            uploadedFileSha256: pdfRes.pdfDocument.uploadedFileSha256 ?? pdfRes.pdfDocument.sha256Hex,
            derivativeId: pdfRes.pdfDocument.derivativeId ?? null,
          };
          const actualBytes = pdfRes.pdfDocument.sizeBytes;
          totalBytes = Math.max(uploadedBytes + actualBytes, totalBytes + (actualBytes - plannedBytes));
          uploadedBytes += actualBytes;
          uploadedPdfFilesSoFar.push(pdfRef);
          uploadedPdfCount += 1;
          uploadedFreshPdf = true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (stopReason === null) {
            stopReason = msg.includes('VAULT_LOCKED') ? 'VAULT_LOCKED' : 'UPLOAD_ERROR';
            uploadErrorMsg = msg;
          }
          return;
        }
      }
    }
    const userPrompt = renderUserPromptForStageRecord(deps, projectId, stage, userPromptTemplate, record);
    resultsByIndex[idx] = { job, pdfRef, userPrompt, pageCount };
    processedRecords += 1;
    persistProgress(uploadedFreshPdf);
  };

  const workerCount = Math.max(1, Math.min(uploadConcurrency, totalRecords));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (stopReason === null) {
        const controlStop = checkRunControlStop(deps, projectId, run.id);
        if (controlStop !== null) {
          stopReason = controlStop;
          return;
        }
        const idx = nextIdx;
        if (idx >= totalRecords) return;
        nextIdx += 1;
        await processOne(idx);
      }
    })
  );

  const eligibleEntries = resultsByIndex.filter((e): e is EligibleBatchEntry => e !== null);
  return {
    stopReason,
    uploadErrorMsg,
    eligibleEntries,
    uploadedPdfFiles: uploadedPdfFilesSoFar,
    latestProgress: buildSnapshot(stage === 'STAGE_1' ? 'PREPARING' : 'UPLOADING_PDFS'),
  };
}
