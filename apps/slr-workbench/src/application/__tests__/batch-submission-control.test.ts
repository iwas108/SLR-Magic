import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { processBatchRunStep } from '../use-cases/batch-run-executor';
import { controlStage1Run } from '../use-cases/run-lifecycle-use-cases';
import { setupBatchTestEnv, testBatchUlid } from '@/test-support/m5-38-test-setup';

function insertReadyPdf(params: {
  readonly container: Awaited<ReturnType<typeof setupBatchTestEnv>>['container'];
  readonly projectId: string;
  readonly recordId: string;
  readonly tmpDir: string;
  readonly fileName: string;
  readonly sizeBytes: number;
  readonly sha256: string;
}) {
  const { container, projectId, recordId, tmpDir, fileName, sizeBytes, sha256 } = params;
  const pdfRelDir = `pdfs/${projectId}`;
  fs.mkdirSync(path.join(tmpDir, pdfRelDir), { recursive: true });
  const pdfRelPath = `${pdfRelDir}/${fileName}`;
  fs.writeFileSync(path.join(tmpDir, pdfRelPath), '%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
  const nowIso = container.clock.nowIso();
  const fileId = testBatchUlid();
  container.fulltexts.insertFileWithTextsAndEvent(
    projectId,
    { id: fileId, projectId, recordId, matchedBy: 'MANUAL', fileName, relativePath: pdfRelPath, fileSha256: sha256, sizeBytes, pageCount: 4, createdAt: nowIso },
    [],
    { id: testBatchUlid(), projectId, recordId, fileId, status: 'RETRIEVED', notRetrievedReason: null, source: 'MANUAL', detailJson: '{}', createdAt: nowIso }
  );
  container.fulltexts.insertFileCheck(projectId, {
    id: testBatchUlid(), projectId, fileId, status: 'OK', reasonsJson: '[]', titleSimilarity: 1, matchedRule: 'NONE', settingsJson: '{}', settingsHash: 'h', checkedAt: nowIso,
  });
}

function insertStage2Run(
  container: Awaited<ReturnType<typeof setupBatchTestEnv>>['container'],
  projectId: string,
  protocolId: string,
  recordIds: readonly string[],
  nowIso: string
): string {
  const runId = testBatchUlid();
  container.screening.insertRunWithJobs(
    projectId,
    {
      id: runId, projectId, protocolVersionId: protocolId,
      stage: 'STAGE_2', runKind: 'PILOT', provider: 'GEMINI', modelId: 'gemini-4-argon',
      thinkingLevel: 'LOW', temperature: 0, serviceTier: 'batch', maxOutputTokens: 32768,
      stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0,
      status: 'RUNNING', totalJobs: recordIds.length, completedJobs: 0, failedJobs: 0,
      promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: 560,
      createdAt: nowIso, startedAt: nowIso, finishedAt: null,
    },
    recordIds.map((recordId) => ({
      id: testBatchUlid(), projectId, runId, recordId, status: 'QUEUED' as const, attempts: 0, lastError: null, createdAt: nowIso, updatedAt: nowIso,
    }))
  );
  return runId;
}

describe('Batch submission cooperative pause/cancel, crash recovery, and error handling', () => {
  it('supports cooperative pause + resume reuse, cooperative cancel + cleanup, and crash recovery of orphaned SUBMITTING rows', async () => {
    const { container, mockBatch, project, protocol, rec1, rec2 } = await setupBatchTestEnv({ clockIso: '2026-11-28T10:00:00.000Z' });
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-batch-ctrl-'));
    const prevPdfRoot = process.env.SLR_PDF_ROOT;
    process.env.SLR_PDF_ROOT = tmpDir;
    try {
      insertReadyPdf({ container, projectId: project.id, recordId: rec1.recordId!, tmpDir, fileName: 'c1.pdf', sizeBytes: 1200, sha256: 'csha1' });
      insertReadyPdf({ container, projectId: project.id, recordId: rec2.recordId!, tmpDir, fileName: 'c2.pdf', sizeBytes: 1500, sha256: 'csha2' });
      const nowIso = container.clock.nowIso();

      // 1. Pause mid-upload -> stops cleanly, preserves 1st PDF, resume reuses it
      const pauseRunId = insertStage2Run(container, project.id, protocol.id, [rec1.recordId!, rec2.recordId!], nowIso);
      let uploadCalls = 0;
      mockBatch.onAfterUploadPdf = () => {
        uploadCalls += 1;
        if (uploadCalls === 1) controlStage1Run(container, project.id, pauseRunId, 'PAUSE');
      };
      const pausedStep = await processBatchRunStep(container, project.id, pauseRunId, { pollIntervalMs: 0, uploadConcurrency: 1 });
      expect(pausedStep.action).toBe('IDLE');
      expect(container.screening.findRunById(project.id, pauseRunId)?.status).toBe('PAUSED');
      expect(mockBatch.deletedFiles).toHaveLength(0);

      controlStage1Run(container, project.id, pauseRunId, 'RESUME');
      const resumedStep = await processBatchRunStep(container, project.id, pauseRunId, { pollIntervalMs: 0, uploadConcurrency: 1 });
      expect(resumedStep.action).toBe('SUBMITTED');
      expect(uploadCalls).toBe(2);
      mockBatch.onAfterUploadPdf = undefined;

      // 2. Cancel mid-upload -> stops cleanly & deletes uploaded file
      const cancelRunId = insertStage2Run(container, project.id, protocol.id, [rec1.recordId!, rec2.recordId!], nowIso);
      mockBatch.onAfterUploadPdf = () => { controlStage1Run(container, project.id, cancelRunId, 'CANCEL'); };
      const cancelStep = await processBatchRunStep(container, project.id, cancelRunId, { pollIntervalMs: 0, uploadConcurrency: 1 });
      expect(cancelStep.action).toBe('CANCELLED');
      expect(mockBatch.deletedFiles.length).toBeGreaterThanOrEqual(1);
      mockBatch.onAfterUploadPdf = undefined;

      // 3. Orphaned SUBMITTING batch row from crashed worker is recovered & its uploaded PDF is reused
      const orphanRunId = insertStage2Run(container, project.id, protocol.id, [rec1.recordId!, rec2.recordId!], nowIso);
      const orphanBatchId = testBatchUlid();
      container.screening.insertBatchJob?.(project.id, {
        id: orphanBatchId, projectId: project.id, runId: orphanRunId, batchName: null,
        stage: 'STAGE_2', state: 'SUBMITTING', inputFileName: null, outputFileName: null,
        uploadedPdfFiles: [{ recordId: rec1.recordId!, fileName: 'files/orphan-1', fileUri: 'https://example/orphan-1', uploadedAt: nowIso, originalFileSha256: 'csha1', uploadedFileSha256: 'csha1', derivativeId: null }],
        requestCount: 2, succeededCount: 0, failedCount: 0, submittedAt: null, completedAt: null,
        lastPolledAt: null, errorMessage: null, filesDeletedAt: null,
        submissionProgress: { phase: 'UPLOADING_PDFS', totalRecords: 2, processedRecords: 1, uploadedPdfCount: 1, reusedPdfCount: 0, skippedCount: 0, uploadedBytes: 1200, totalBytes: 2700, startedAt: nowIso, updatedAt: nowIso },
        createdAt: nowIso, updatedAt: nowIso,
      });
      const recoveredRes = await processBatchRunStep(container, project.id, orphanRunId, { pollIntervalMs: 0 });
      expect(recoveredRes.action).toBe('SUBMITTED');
      const orphanRow = container.screening.findBatchJobById?.(project.id, orphanBatchId);
      expect(orphanRow?.state).toBe('FAILED');
      expect(orphanRow?.submissionProgress).toBeNull();
    } finally {
      if (prevPdfRoot === undefined) delete process.env.SLR_PDF_ROOT;
      else process.env.SLR_PDF_ROOT = prevPdfRoot;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    container.close();
  });

  it('handles mid-upload VAULT_LOCKED pause, generic upload error, and remote RUNNING completionStats', async () => {
    const { container, mockBatch, project, protocol, rec1 } = await setupBatchTestEnv({ clockIso: '2026-11-28T10:00:00.000Z' });
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-batch-err-'));
    const prevPdfRoot = process.env.SLR_PDF_ROOT;
    process.env.SLR_PDF_ROOT = tmpDir;
    try {
      insertReadyPdf({ container, projectId: project.id, recordId: rec1.recordId!, tmpDir, fileName: 'e1.pdf', sizeBytes: 900, sha256: 'esha1' });
      const nowIso = container.clock.nowIso();

      const vaultRunId = insertStage2Run(container, project.id, protocol.id, [rec1.recordId!], nowIso);
      mockBatch.nextUploadError = new Error('VAULT_LOCKED: Worker has no Gemini key (vault locked)');
      const vaultRes = await processBatchRunStep(container, project.id, vaultRunId, { pollIntervalMs: 0 });
      expect(vaultRes.action).toBe('FAILED');
      expect(container.screening.findRunById(project.id, vaultRunId)?.status).toBe('PAUSED');

      const errRunId = insertStage2Run(container, project.id, protocol.id, [rec1.recordId!], nowIso);
      mockBatch.nextUploadError = new Error('Files API 503');
      const errRes = await processBatchRunStep(container, project.id, errRunId, { pollIntervalMs: 0 });
      expect(errRes.action).toBe('FAILED');
      expect(container.screening.findRunById(project.id, errRunId)?.status).toBe('FAILED');

      const pollRunId = testBatchUlid();
      container.screening.insertRunWithJobs(project.id, {
        id: pollRunId, projectId: project.id, protocolVersionId: protocol.id,
        stage: 'STAGE_1', runKind: 'PILOT', provider: 'GEMINI', modelId: 'gemini-4-argon',
        thinkingLevel: 'LOW', temperature: 0, serviceTier: 'batch', maxOutputTokens: 4096,
        stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0,
        status: 'RUNNING', totalJobs: 1, completedJobs: 0, failedJobs: 0,
        promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: 560,
        createdAt: nowIso, startedAt: nowIso, finishedAt: null,
      }, [{ id: testBatchUlid(), projectId: project.id, runId: pollRunId, recordId: rec1.recordId!, status: 'QUEUED', attempts: 0, lastError: null, createdAt: nowIso, updatedAt: nowIso }]);
      await processBatchRunStep(container, project.id, pollRunId, { pollIntervalMs: 0 });
      mockBatch.getBatchStatus = async () => ({ state: 'JOB_STATE_RUNNING', requestCount: 10, succeededCount: 4, failedCount: 1 });
      const pollRes = await processBatchRunStep(container, project.id, pollRunId, { pollIntervalMs: 0 });
      expect(pollRes.action).toBe('POLLED');
      const batchRow = container.screening.listBatchJobsByRun?.(project.id, pollRunId)[0];
      expect(batchRow?.succeededCount).toBe(4);
      expect(batchRow?.failedCount).toBe(1);
    } finally {
      if (prevPdfRoot === undefined) delete process.env.SLR_PDF_ROOT;
      else process.env.SLR_PDF_ROOT = prevPdfRoot;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    container.close();
  });
});
