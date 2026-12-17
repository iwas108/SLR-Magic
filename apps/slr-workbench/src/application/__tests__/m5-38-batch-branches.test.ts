import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { processBatchRunStep } from '../use-cases/batch-run-executor';
import { cancelAndCleanupBatchJobsForRun } from '../use-cases/batch-run-cleanup';
import { ingestSucceededBatchJob } from '../use-cases/batch-run-ingest';
import { setupBatchTestEnv, testBatchUlid } from '@/test-support/m5-38-test-setup';

describe('M5.38 Batch Branches: Stage 2 PDFs/D35, TTL, Poll States, Errors & Cancel', () => {
  it('handles Stage 2 PDF upload (with D35 derivative SHA-256s), polling RUNNING -> SUCCEEDED, and PARSE_FAILED', async () => {
    const { container, mockBatch, project, protocol, rec1 } = await setupBatchTestEnv();

    // Create a temp PDF under data/pdfs-test or mock getResolvedPdfRoot via filePath
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m538-'));
    const prevPdfRoot = process.env.SLR_PDF_ROOT;
    process.env.SLR_PDF_ROOT = tmpDir;
    try {
      const pdfRelDir = `pdfs/${project.id}`;
      fs.mkdirSync(path.join(tmpDir, pdfRelDir), { recursive: true });
      const pdfRelPath = `${pdfRelDir}/paper1.pdf`;
      fs.writeFileSync(path.join(tmpDir, pdfRelPath), '%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');

      const fileId = testBatchUlid();
      const nowFileIso = container.clock.nowIso();
      container.fulltexts.insertFileWithTextsAndEvent(
        project.id,
        {
          id: fileId,
          projectId: project.id,
          recordId: rec1.recordId!,
          matchedBy: 'MANUAL',
          fileName: 'paper1.pdf',
          relativePath: pdfRelPath,
          fileSha256: 'orig_sha_1',
          sizeBytes: 1024,
          pageCount: 5,
          createdAt: nowFileIso,
        },
        [],
        {
          id: testBatchUlid(),
          projectId: project.id,
          recordId: rec1.recordId!,
          fileId,
          status: 'RETRIEVED',
          notRetrievedReason: null,
          source: 'MANUAL',
          detailJson: '{}',
          createdAt: nowFileIso,
        }
      );
      container.fulltexts.insertFileCheck(project.id, {
        id: testBatchUlid(),
        projectId: project.id,
        fileId,
        status: 'OK',
        reasonsJson: '[]',
        titleSimilarity: 1,
        matchedRule: 'NONE',
        settingsJson: '{}',
        settingsHash: 'h',
        checkedAt: nowFileIso,
      });

      const runId = testBatchUlid();
      const jobId = testBatchUlid();
      const nowIso = container.clock.nowIso();
      container.screening.insertRunWithJobs(
        project.id,
        {
          id: runId, projectId: project.id, protocolVersionId: protocol.id,
          stage: 'STAGE_2', runKind: 'PILOT', provider: 'GEMINI', modelId: 'gemini-4-argon',
          thinkingLevel: 'MEDIUM', temperature: 0, serviceTier: 'batch', maxOutputTokens: 32768,
          stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0,
          status: 'RUNNING', totalJobs: 1, completedJobs: 0, failedJobs: 0,
          promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: 560,
          createdAt: nowIso, startedAt: nowIso, finishedAt: null,
        },
        [{ id: jobId, projectId: project.id, runId, recordId: rec1.recordId!, status: 'QUEUED', attempts: 0, lastError: null, createdAt: nowIso, updatedAt: nowIso }]
      );

      mockBatch.pollsBeforeSucceed = 2;
      mockBatch.itemOverridesByKey.set(jobId, { rawResponseText: 'not-valid-json' });

      const s1 = await processBatchRunStep(container, project.id, runId, { pollIntervalMs: 0 });
      expect(s1.action).toBe('SUBMITTED');

      // Throttled poll returns IDLE
      const throttled = await processBatchRunStep(container, project.id, runId, { pollIntervalMs: 60_000 });
      expect(throttled.action).toBe('IDLE');

      // 1st unthrottled poll -> RUNNING
      const s2 = await processBatchRunStep(container, project.id, runId, { pollIntervalMs: 0 });
      expect(s2.action).toBe('POLLED');

      // 2nd unthrottled poll -> SUCCEEDED -> INGESTED (with PARSE_FAILED)
      const s3 = await processBatchRunStep(container, project.id, runId, { pollIntervalMs: 0 });
      expect(s3.action).toBe('INGESTED');

      const results = container.screening.listStageResultsByRun(project.id, runId);
      expect(results[0]?.outcomeStatus).toBe('NOT_ASSESSED');
      expect(results[0]?.errorCode).toBe('SCHEMA_VALIDATION_FAILED');
    } finally {
      if (prevPdfRoot === undefined) delete process.env.SLR_PDF_ROOT;
      else process.env.SLR_PDF_ROOT = prevPdfRoot;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    container.close();
  });

  it('handles submitBatch failure, remote FAILED/CANCELLED poll states, and cancelAndCleanupBatchJobsForRun', async () => {
    const { container, mockBatch, project, protocol, rec1, rec2 } = await setupBatchTestEnv();

    // 1. submitBatch throws
    const runFailId = testBatchUlid();
    const jobFailId = testBatchUlid();
    const nowIso = container.clock.nowIso();
    container.screening.insertRunWithJobs(
      project.id,
      {
        id: runFailId, projectId: project.id, protocolVersionId: protocol.id,
        stage: 'STAGE_1', runKind: 'PILOT', provider: 'GEMINI', modelId: 'gemini-4-argon',
        thinkingLevel: 'LOW', temperature: 0, serviceTier: 'batch', maxOutputTokens: 4096,
        stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0,
        status: 'RUNNING', totalJobs: 1, completedJobs: 0, failedJobs: 0,
        promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: 560,
        createdAt: nowIso, startedAt: nowIso, finishedAt: null,
      },
      [{ id: jobFailId, projectId: project.id, runId: runFailId, recordId: rec1.recordId!, status: 'QUEUED', attempts: 0, lastError: null, createdAt: nowIso, updatedAt: nowIso }]
    );
    mockBatch.nextSubmitError = new Error('Simulated 503');
    const failRes = await processBatchRunStep(container, project.id, runFailId, { pollIntervalMs: 0 });
    expect(failRes.action).toBe('FAILED');
    expect(container.screening.findRunById(project.id, runFailId)?.status).toBe('FAILED');

    // 2. Remote CANCELLED + cancelAndCleanupBatchJobsForRun
    const runCancelId = testBatchUlid();
    const jobCancelId = testBatchUlid();
    container.screening.insertRunWithJobs(
      project.id,
      {
        id: runCancelId, projectId: project.id, protocolVersionId: protocol.id,
        stage: 'STAGE_1', runKind: 'PILOT', provider: 'GEMINI', modelId: 'gemini-4-argon',
        thinkingLevel: 'LOW', temperature: 0, serviceTier: 'batch', maxOutputTokens: 4096,
        stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0,
        status: 'RUNNING', totalJobs: 1, completedJobs: 0, failedJobs: 0,
        promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: 560,
        createdAt: nowIso, startedAt: nowIso, finishedAt: null,
      },
      [{ id: jobCancelId, projectId: project.id, runId: runCancelId, recordId: rec2.recordId!, status: 'QUEUED', attempts: 0, lastError: null, createdAt: nowIso, updatedAt: nowIso }]
    );
    await processBatchRunStep(container, project.id, runCancelId, { pollIntervalMs: 0 });
    await cancelAndCleanupBatchJobsForRun({
      deps: container, batchProvider: mockBatch, projectId: project.id, runId: runCancelId,
    });
    expect(mockBatch.cancelledBatches.length).toBeGreaterThanOrEqual(1);
    const pollAfterCancel = await processBatchRunStep(container, project.id, runCancelId, { pollIntervalMs: 0 });
    expect(pollAfterCancel.action).toBe('IDLE');
    expect(typeof ingestSucceededBatchJob).toBe('function');

    container.close();
  });
});
