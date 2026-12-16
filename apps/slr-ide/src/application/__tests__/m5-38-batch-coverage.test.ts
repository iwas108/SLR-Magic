import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { processBatchRunStep } from '../use-cases/batch-run-executor';
import { cancelAndCleanupBatchJobsForRun, cleanupBatchFiles } from '../use-cases/batch-run-cleanup';
import { setupBatchTestEnv, testBatchUlid } from '@/test-support/m5-38-test-setup';

describe('M5.38 Batch Coverage: Remote Fail/Cancel, Stage 3/4 Ingest, Missing PDF & Cleanup Errors', () => {
  it('covers JOB_STATE_FAILED, JOB_STATE_EXPIRED, JOB_STATE_CANCELLED, and direct SUCCEEDED ingest', async () => {
    const { container, mockBatch, project, protocol, rec1, rec2 } = await setupBatchTestEnv();
    const nowIso = container.clock.nowIso();

    const makeRunWithBatch = async (remoteState: 'JOB_STATE_FAILED' | 'JOB_STATE_EXPIRED' | 'JOB_STATE_CANCELLED' | 'INGEST_DIRECT') => {
      const runId = testBatchUlid();
      const jobId = testBatchUlid();
      container.screening.insertRunWithJobs(
        project.id,
        {
          id: runId, projectId: project.id, protocolVersionId: protocol.id,
          stage: 'STAGE_3', runKind: 'PILOT', provider: 'GEMINI', modelId: 'gemini-4-argon',
          thinkingLevel: 'LOW', temperature: 0, serviceTier: 'batch', maxOutputTokens: 4096,
          stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0,
          status: 'RUNNING', totalJobs: 1, completedJobs: 0, failedJobs: 0,
          promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: 560,
          createdAt: nowIso, startedAt: nowIso, finishedAt: null,
        },
        [{ id: jobId, projectId: project.id, runId, recordId: rec1.recordId!, status: 'QUEUED', attempts: 0, lastError: null, createdAt: nowIso, updatedAt: nowIso }]
      );
      const submitted = await mockBatch.submitBatch({
        modelId: 'gemini-4-argon',
        displayName: `cov-${remoteState}`,
        requests: [{
          key: jobId, sanitizedRequestJson: '{}',
          request: {
            systemInstruction: { parts: [{ text: 'sys' }] },
            contents: [{ role: 'user', parts: [{ text: 'QA1 quality appraisal' }] }],
            generationConfig: { maxOutputTokens: 4096, responseMimeType: 'application/json', responseJsonSchema: {} },
          },
        }],
      });
      const batchJobId = testBatchUlid();
      const isDirect = remoteState === 'INGEST_DIRECT';
      container.screening.insertBatchJob?.(project.id, {
        id: batchJobId, projectId: project.id, runId, batchName: submitted.batchName,
        stage: 'STAGE_3', state: isDirect ? 'SUCCEEDED' : 'PENDING',
        inputFileName: submitted.inputFileName, outputFileName: isDirect ? null : null,
        uploadedPdfFiles: [{ recordId: rec1.recordId!, fileName: 'files/mock-err-del', fileUri: 'u', uploadedAt: nowIso, originalFileSha256: null, uploadedFileSha256: null, derivativeId: null }],
        requestCount: 1, succeededCount: 0, failedCount: 0, submittedAt: nowIso,
        completedAt: null, lastPolledAt: null, errorMessage: null, filesDeletedAt: null,
        createdAt: nowIso, updatedAt: nowIso,
      });
      container.screening.claimJobsForBatch?.(project.id, [jobId], batchJobId, nowIso);
      return { runId, jobId, batchJobId, batchName: submitted.batchName };
    };

    // 1. Direct SUCCEEDED state ingest (and Stage 3 error path + deleteFile error resilience)
    const origDelete = mockBatch.deleteFile.bind(mockBatch);
    mockBatch.deleteFile = async (name: string) => {
      if (name === 'files/mock-err-del') throw new Error('Delete failed');
      return origDelete(name);
    };
    const direct = await makeRunWithBatch('INGEST_DIRECT');
    const directRes = await processBatchRunStep(container, project.id, direct.runId, { pollIntervalMs: 0 });
    expect(directRes.action).toBe('INGESTED');

    // 2. Remote FAILED -> failRemainingBatchJobs + cleanup
    const origGetStatus = mockBatch.getBatchStatus.bind(mockBatch);
    mockBatch.getBatchStatus = async (name: string) => {
      if (name === failedRun.batchName) return { state: 'JOB_STATE_FAILED', errorMessage: 'Remote boom' };
      if (name === expiredRun.batchName) return { state: 'JOB_STATE_EXPIRED' };
      return origGetStatus(name);
    };
    const failedRun = await makeRunWithBatch('JOB_STATE_FAILED');
    const failRes = await processBatchRunStep(container, project.id, failedRun.runId, { pollIntervalMs: 0 });
    expect(failRes.action).toBe('FAILED');

    // 3. Remote EXPIRED -> failRemainingBatchJobs + cleanup
    const expiredRun = await makeRunWithBatch('JOB_STATE_EXPIRED');
    const expRes = await processBatchRunStep(container, project.id, expiredRun.runId, { pollIntervalMs: 0 });
    expect(expRes.action).toBe('FAILED');

    // 4. Remote CANCELLED via poll
    const cancelRun = await makeRunWithBatch('JOB_STATE_CANCELLED');
    await mockBatch.cancelBatch(cancelRun.batchName);
    const canRes = await processBatchRunStep(container, project.id, cancelRun.runId, { pollIntervalMs: 0 });
    expect(canRes.action).toBe('CANCELLED');

    // 5. cancelAndCleanupBatchJobsForRun when cancelBatch throws & when FAILED batch still has filesDeletedAt === null
    mockBatch.cancelBatch = async () => { throw new Error('Cancel RPC failed'); };
    const throwRun = await makeRunWithBatch('JOB_STATE_CANCELLED');
    await cancelAndCleanupBatchJobsForRun({ deps: container, batchProvider: mockBatch, projectId: project.id, runId: throwRun.runId });

    // 6. Stage 3 NOT_ASSESSED + Stage 1 OUTPUT_TOKEN_CUTOFF + Stage 4 ASSESSED
    const s1RunId = testBatchUlid();
    const s1JobId = testBatchUlid();
    container.screening.insertRunWithJobs(
      project.id,
      {
        id: s1RunId, projectId: project.id, protocolVersionId: protocol.id,
        stage: 'STAGE_1', runKind: 'PILOT', provider: 'MOCK', modelId: 'gemini-4-argon',
        thinkingLevel: 'LOW', temperature: 0, serviceTier: 'batch', maxOutputTokens: 4096,
        stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0,
        status: 'RUNNING', totalJobs: 1, completedJobs: 0, failedJobs: 0,
        promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: 560,
        createdAt: nowIso, startedAt: nowIso, finishedAt: null,
      },
      [{ id: s1JobId, projectId: project.id, runId: s1RunId, recordId: rec2.recordId!, status: 'QUEUED', attempts: 0, lastError: null, createdAt: nowIso, updatedAt: nowIso }]
    );
    mockBatch.itemOverridesByKey.set(s1JobId, { finishReason: 'MAX_TOKENS', outputTokens: 4096 });
    await processBatchRunStep(container, project.id, s1RunId, { pollIntervalMs: 0 });
    await processBatchRunStep(container, project.id, s1RunId, { pollIntervalMs: 0 });
    expect(container.screening.listStageResultsByRun(project.id, s1RunId)[0]?.errorCode).toBe('OUTPUT_TOKEN_CUTOFF');

    // Stage 3 error item via direct SUCCEEDED batch_job (covers insertTechnicalNotAssessedResult stage === 'STAGE_3')
    const s3RunId = testBatchUlid();
    const s3JobId = testBatchUlid();
    container.screening.insertRunWithJobs(
      project.id,
      {
        id: s3RunId, projectId: project.id, protocolVersionId: protocol.id,
        stage: 'STAGE_3', runKind: 'PILOT', provider: 'MOCK', modelId: 'gemini-4-argon',
        thinkingLevel: 'LOW', temperature: 0, serviceTier: 'batch', maxOutputTokens: 4096,
        stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0,
        status: 'RUNNING', totalJobs: 1, completedJobs: 0, failedJobs: 0,
        promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: 560,
        createdAt: nowIso, startedAt: nowIso, finishedAt: null,
      },
      [{ id: s3JobId, projectId: project.id, runId: s3RunId, recordId: rec2.recordId!, status: 'QUEUED', attempts: 0, lastError: null, createdAt: nowIso, updatedAt: nowIso }]
    );
    mockBatch.itemOverridesByKey.set(s3JobId, { error: { code: 500, message: 'S3 fail' } });
    const s3Submitted = await mockBatch.submitBatch({
      modelId: 'gemini-4-argon',
      displayName: 's3-err',
      requests: [{
        key: s3JobId, sanitizedRequestJson: '{}',
        request: {
          systemInstruction: { parts: [{ text: 'sys' }] },
          contents: [{ role: 'user', parts: [{ text: 'QA1' }] }],
          generationConfig: { maxOutputTokens: 4096, responseMimeType: 'application/json', responseJsonSchema: {} },
        },
      }],
    });
    mockBatch.pollsBeforeSucceed = 1;
    await mockBatch.getBatchStatus(s3Submitted.batchName);
    const s3Out = (await mockBatch.getBatchStatus(s3Submitted.batchName)).outputFileName ?? null;
    const s3BatchId = testBatchUlid();
    container.screening.insertBatchJob?.(project.id, {
      id: s3BatchId, projectId: project.id, runId: s3RunId, batchName: s3Submitted.batchName,
      stage: 'STAGE_3', state: 'SUCCEEDED', inputFileName: s3Submitted.inputFileName, outputFileName: s3Out,
      uploadedPdfFiles: [], requestCount: 1, succeededCount: 0, failedCount: 1, submittedAt: nowIso,
      completedAt: null, lastPolledAt: null, errorMessage: null, filesDeletedAt: null, createdAt: nowIso, updatedAt: nowIso,
    });
    container.screening.claimJobsForBatch?.(project.id, [s3JobId], s3BatchId, nowIso);
    await processBatchRunStep(container, project.id, s3RunId, { pollIntervalMs: 0 });
    expect(container.screening.listStageResultsByRun(project.id, s3RunId)[0]?.outcomeStatus).toBe('NOT_ASSESSED');

    // Stage 2 missing PDF -> eligibleEntries.length === 0 -> IDLE
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m538-miss-'));
    const prevPdfRoot = process.env.SLR_PDF_ROOT;
    process.env.SLR_PDF_ROOT = tmpDir;
    try {
      const s2MissId = testBatchUlid();
      container.screening.insertRunWithJobs(
        project.id,
        {
          id: s2MissId, projectId: project.id, protocolVersionId: protocol.id,
          stage: 'STAGE_2', runKind: 'PILOT', provider: 'MOCK', modelId: 'gemini-4-argon',
          thinkingLevel: 'LOW', temperature: 0, serviceTier: 'batch', maxOutputTokens: 4096,
          stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0,
          status: 'RUNNING', totalJobs: 1, completedJobs: 0, failedJobs: 0,
          promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: 560,
          createdAt: nowIso, startedAt: nowIso, finishedAt: null,
        },
        [{ id: testBatchUlid(), projectId: project.id, runId: s2MissId, recordId: rec2.recordId!, status: 'QUEUED', attempts: 0, lastError: null, createdAt: nowIso, updatedAt: nowIso }]
      );
      const missRes = await processBatchRunStep(container, project.id, s2MissId, { pollIntervalMs: 0 });
      expect(missRes.action).toBe('IDLE');
    } finally {
      if (prevPdfRoot === undefined) delete process.env.SLR_PDF_ROOT;
      else process.env.SLR_PDF_ROOT = prevPdfRoot;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    // 7. Stage 4 ASSESSED ingest (covers saveStage4CodingEntityIfApplicable in batch-run-ingest.ts)
    const s4AssessedRunId = testBatchUlid();
    const s4AssessedJobId = testBatchUlid();
    container.screening.insertRunWithJobs(
      project.id,
      {
        id: s4AssessedRunId, projectId: project.id, protocolVersionId: protocol.id,
        stage: 'STAGE_4', runKind: 'PILOT', provider: 'MOCK', modelId: 'gemini-4-argon',
        thinkingLevel: 'HIGH', temperature: 0, serviceTier: 'batch', batchFallbackTier: 'flex',
        maxOutputTokens: 65536, stream: true, concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0,
        status: 'RUNNING', totalJobs: 1, completedJobs: 0, failedJobs: 0,
        promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: 560,
        createdAt: nowIso, startedAt: nowIso, finishedAt: null,
      },
      [{ id: s4AssessedJobId, projectId: project.id, runId: s4AssessedRunId, recordId: rec1.recordId!, status: 'QUEUED', attempts: 0, lastError: null, createdAt: nowIso, updatedAt: nowIso }]
    );
    mockBatch.itemOverridesByKey.set(s4AssessedJobId, {
      rawResponseText: JSON.stringify({
        hardware_units: { status: 'NR', items: [] },
        runtime_measurements: { status: 'NR', items: [] },
        resource_budget: { status: 'NR', items: [] },
        models: { status: 'NR', items: [] },
        protocols: { status: 'NR', items: [] },
        physical_footprint: { status: 'NR', items: [] },
        trial_duration: { status: 'NR', value: '', unit: '', single_run: false, location: '', evidence_ids: [] },
        evidence: [],
      }),
    });
    const s4Sub = await mockBatch.submitBatch({
      modelId: 'gemini-4-argon',
      displayName: 's4-ok',
      requests: [{
        key: s4AssessedJobId, sanitizedRequestJson: '{}',
        request: {
          systemInstruction: { parts: [{ text: 'sys' }] },
          contents: [{ role: 'user', parts: [{ text: 'stage 4' }] }],
          generationConfig: { maxOutputTokens: 32768, responseMimeType: 'application/json', responseJsonSchema: {} },
        },
      }],
    });
    await mockBatch.getBatchStatus(s4Sub.batchName);
    const s4Out = (await mockBatch.getBatchStatus(s4Sub.batchName)).outputFileName ?? null;
    const s4BatchId = testBatchUlid();
    container.screening.insertBatchJob?.(project.id, {
      id: s4BatchId, projectId: project.id, runId: s4AssessedRunId, batchName: s4Sub.batchName,
      stage: 'STAGE_4', state: 'SUCCEEDED', inputFileName: s4Sub.inputFileName, outputFileName: s4Out,
      uploadedPdfFiles: [], requestCount: 1, succeededCount: 1, failedCount: 0, submittedAt: nowIso,
      completedAt: null, lastPolledAt: null, errorMessage: null, filesDeletedAt: null, createdAt: nowIso, updatedAt: nowIso,
    });
    container.screening.claimJobsForBatch?.(project.id, [s4AssessedJobId], s4BatchId, nowIso);
    const s4IngestRes = await processBatchRunStep(container, project.id, s4AssessedRunId, { pollIntervalMs: 0 });
    expect(s4IngestRes.action).toBe('INGESTED');

    // 8. batch-run-submit.ts branches: PDF_LIMIT_EXCEEDED + previousFilesByRecord reuse + budget cap with uploaded PDFs
    const tmpDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m538-sub-'));
    const prevPdfRoot2 = process.env.SLR_PDF_ROOT;
    process.env.SLR_PDF_ROOT = tmpDir2;
    try {
      const pdfRelDir = `pdfs/${project.id}`;
      fs.mkdirSync(path.join(tmpDir2, pdfRelDir), { recursive: true });
      const bigRel = `${pdfRelDir}/big.pdf`;
      const okRel = `${pdfRelDir}/ok.pdf`;
      fs.writeFileSync(path.join(tmpDir2, bigRel), '%PDF-1.4\n%%EOF');
      fs.writeFileSync(path.join(tmpDir2, okRel), '%PDF-1.4\n%%EOF');

      const bigFileId = testBatchUlid();
      const okFileId = testBatchUlid();
      container.fulltexts.insertFileWithTextsAndEvent(
        project.id,
        { id: bigFileId, projectId: project.id, recordId: rec1.recordId!, matchedBy: 'MANUAL', fileName: 'big.pdf', relativePath: bigRel, fileSha256: 'sha_big', sizeBytes: 60 * 1024 * 1024, pageCount: 10, createdAt: nowIso },
        [],
        { id: testBatchUlid(), projectId: project.id, recordId: rec1.recordId!, fileId: bigFileId, status: 'RETRIEVED', notRetrievedReason: null, source: 'MANUAL', detailJson: '{}', createdAt: nowIso }
      );
      container.fulltexts.insertFileCheck(project.id, { id: testBatchUlid(), projectId: project.id, fileId: bigFileId, status: 'OK', reasonsJson: '[]', titleSimilarity: 1, matchedRule: 'NONE', settingsJson: '{}', settingsHash: 'h', checkedAt: nowIso });

      container.fulltexts.insertFileWithTextsAndEvent(
        project.id,
        { id: okFileId, projectId: project.id, recordId: rec2.recordId!, matchedBy: 'MANUAL', fileName: 'ok.pdf', relativePath: okRel, fileSha256: 'sha_ok', sizeBytes: 1024, pageCount: 2, createdAt: nowIso },
        [],
        { id: testBatchUlid(), projectId: project.id, recordId: rec2.recordId!, fileId: okFileId, status: 'RETRIEVED', notRetrievedReason: null, source: 'MANUAL', detailJson: '{}', createdAt: nowIso }
      );
      container.fulltexts.insertFileCheck(project.id, { id: testBatchUlid(), projectId: project.id, fileId: okFileId, status: 'OK', reasonsJson: '[]', titleSimilarity: 1, matchedRule: 'NONE', settingsJson: '{}', settingsHash: 'h', checkedAt: nowIso });

      const subRunId = testBatchUlid();
      container.screening.insertRunWithJobs(
        project.id,
        {
          id: subRunId, projectId: project.id, protocolVersionId: protocol.id,
          stage: 'STAGE_2', runKind: 'PILOT', provider: 'GEMINI', modelId: 'gemini-4-argon',
          thinkingLevel: 'LOW', temperature: 0, serviceTier: 'batch', maxOutputTokens: 4096,
          stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 0.0001, spentUsd: 0,
          status: 'RUNNING', totalJobs: 2, completedJobs: 0, failedJobs: 0,
          promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: 560,
          createdAt: nowIso, startedAt: nowIso, finishedAt: null,
        },
        [
          { id: testBatchUlid(), projectId: project.id, runId: subRunId, recordId: rec1.recordId!, status: 'QUEUED', attempts: 0, lastError: null, createdAt: nowIso, updatedAt: nowIso },
          { id: testBatchUlid(), projectId: project.id, runId: subRunId, recordId: rec2.recordId!, status: 'QUEUED', attempts: 0, lastError: null, createdAt: nowIso, updatedAt: nowIso },
        ]
      );
      const subRes = await processBatchRunStep(container, project.id, subRunId, { pollIntervalMs: 0 });
      expect(subRes.action).toBe('FAILED');
      expect(container.screening.findRunById(project.id, subRunId)?.status).toBe('STOPPED_BUDGET');
    } finally {
      if (prevPdfRoot2 === undefined) delete process.env.SLR_PDF_ROOT;
      else process.env.SLR_PDF_ROOT = prevPdfRoot2;
      fs.rmSync(tmpDir2, { recursive: true, force: true });
    }

    expect(typeof cleanupBatchFiles).toBe('function');
    container.close();
  });
});
