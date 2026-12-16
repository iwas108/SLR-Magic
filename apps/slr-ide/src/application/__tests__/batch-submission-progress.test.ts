import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { processBatchRunStep } from '../use-cases/batch-run-executor';
import { listProjectRunsOverview } from '../use-cases/run-lifecycle-use-cases';
import { setupBatchTestEnv, testBatchUlid } from '@/test-support/m5-38-test-setup';
import type { BatchSubmissionProgress } from '@/domain/screening/types';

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

describe('Batch submission progress & bounded concurrent uploads', () => {
  it('includes submission_progress_json column on batch_jobs in v2 baseline schema', () => {
    const sqlBaseline = fs.readFileSync(path.join(process.cwd(), 'drizzle', '0000_v2_baseline.sql'), 'utf8');
    expect(sqlBaseline).toContain('CREATE TABLE `batch_jobs`');
    expect(sqlBaseline).toContain('`submission_progress_json`');
  });

  it('persists live SUBMITTING progress during bounded concurrent Stage 2 uploads and preserves job order', async () => {
    const { container, mockBatch, project, protocol, rec1, rec2 } = await setupBatchTestEnv({ clockIso: '2026-11-28T10:00:00.000Z' });
    const rec3 = createManualRecord(container, project.id, { title: 'Paper 3', authors: 'C', year: '2025' });
    const rec4 = createManualRecord(container, project.id, { title: 'Paper 4', authors: 'D', year: '2025' });
    const rec5 = createManualRecord(container, project.id, { title: 'Paper 5 (reused)', authors: 'E', year: '2025' });
    const rec6 = createManualRecord(container, project.id, { title: 'Paper 6 (missing)', authors: 'F', year: '2025' });
    if (!rec3.ok || !rec4.ok || !rec5.ok || !rec6.ok) throw new Error('Failed to create extra records');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-batch-prog-'));
    const prevPdfRoot = process.env.SLR_PDF_ROOT;
    process.env.SLR_PDF_ROOT = tmpDir;
    try {
      insertReadyPdf({ container, projectId: project.id, recordId: rec1.recordId!, tmpDir, fileName: 'p1.pdf', sizeBytes: 1000, sha256: 'sha1' });
      insertReadyPdf({ container, projectId: project.id, recordId: rec2.recordId!, tmpDir, fileName: 'p2.pdf', sizeBytes: 2000, sha256: 'sha2' });
      insertReadyPdf({ container, projectId: project.id, recordId: rec3.value.recordId!, tmpDir, fileName: 'p3.pdf', sizeBytes: 3000, sha256: 'sha3' });
      insertReadyPdf({ container, projectId: project.id, recordId: rec4.value.recordId!, tmpDir, fileName: 'p4.pdf', sizeBytes: 4000, sha256: 'sha4' });
      insertReadyPdf({ container, projectId: project.id, recordId: rec5.value.recordId!, tmpDir, fileName: 'p5.pdf', sizeBytes: 5000, sha256: 'sha5' });

      const nowIso = container.clock.nowIso();
      const prevRunId = testBatchUlid();
      container.screening.insertRunWithJobs(project.id, {
        id: prevRunId, projectId: project.id, protocolVersionId: protocol.id,
        stage: 'STAGE_2', runKind: 'PILOT', provider: 'GEMINI', modelId: 'gemini-4-argon',
        thinkingLevel: 'LOW', temperature: 0, serviceTier: 'batch', maxOutputTokens: 32768,
        stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0,
        status: 'FAILED', totalJobs: 0, completedJobs: 0, failedJobs: 0,
        promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: 560,
        createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
      }, []);
      container.screening.insertBatchJob?.(project.id, {
        id: testBatchUlid(), projectId: project.id, runId: prevRunId, batchName: null,
        stage: 'STAGE_2', state: 'FAILED', inputFileName: null, outputFileName: null,
        uploadedPdfFiles: [{ recordId: rec5.value.recordId!, fileName: 'files/reused-5', fileUri: 'https://example/reused-5', uploadedAt: nowIso, originalFileSha256: 'sha5', uploadedFileSha256: 'sha5', derivativeId: null }],
        requestCount: 0, succeededCount: 0, failedCount: 0, submittedAt: null, completedAt: nowIso,
        lastPolledAt: null, errorMessage: null, filesDeletedAt: null, submissionProgress: null, createdAt: nowIso, updatedAt: nowIso,
      });

      const runId = testBatchUlid();
      const jobIds = [testBatchUlid(), testBatchUlid(), testBatchUlid(), testBatchUlid(), testBatchUlid(), testBatchUlid()];
      const recordIds = [rec1.recordId!, rec2.recordId!, rec3.value.recordId!, rec4.value.recordId!, rec5.value.recordId!, rec6.value.recordId!];
      container.screening.insertRunWithJobs(project.id, {
        id: runId, projectId: project.id, protocolVersionId: protocol.id,
        stage: 'STAGE_2', runKind: 'PILOT', provider: 'GEMINI', modelId: 'gemini-4-argon',
        thinkingLevel: 'LOW', temperature: 0, serviceTier: 'batch', maxOutputTokens: 32768,
        stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 50, spentUsd: 0,
        status: 'RUNNING', totalJobs: 6, completedJobs: 0, failedJobs: 0,
        promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: 560,
        createdAt: nowIso, startedAt: nowIso, finishedAt: null,
      }, jobIds.map((jid, i) => ({ id: jid, projectId: project.id, runId, recordId: recordIds[i]!, status: 'QUEUED' as const, attempts: 0, lastError: null, createdAt: nowIso, updatedAt: nowIso })));

      let activeUploads = 0;
      let peakUploads = 0;
      const observedSnapshots: BatchSubmissionProgress[] = [];
      const observedPhases: string[] = [];

      mockBatch.onBeforeUploadPdf = async () => {
        activeUploads += 1;
        peakUploads = Math.max(peakUploads, activeUploads);
        await new Promise((r) => setTimeout(r, 15));
      };
      mockBatch.onAfterUploadPdf = () => {
        activeUploads -= 1;
        const ov = listProjectRunsOverview(container, project.id, runId);
        if (ov.ok && ov.value.activeRunBatchJobs?.[0]?.submissionProgress) {
          observedSnapshots.push(ov.value.activeRunBatchJobs[0].submissionProgress);
        }
      };
      mockBatch.onAfterPhaseChange = (phase) => {
        observedPhases.push(phase);
        const ov = listProjectRunsOverview(container, project.id, runId);
        if (ov.ok && ov.value.activeRunBatchJobs?.[0]?.submissionProgress) {
          observedSnapshots.push(ov.value.activeRunBatchJobs[0].submissionProgress);
        }
      };

      const stepRes = await processBatchRunStep(container, project.id, runId, { pollIntervalMs: 0, uploadConcurrency: 3 });
      expect(stepRes.action).toBe('SUBMITTED');
      expect(peakUploads).toBeGreaterThan(1);
      expect(peakUploads).toBeLessThanOrEqual(3);
      expect(observedPhases).toEqual(['UPLOADING_JSONL', 'CREATING_BATCH']);

      const pdfSnapshots = observedSnapshots.filter((s) => s.phase === 'UPLOADING_PDFS');
      expect(pdfSnapshots.length).toBeGreaterThan(0);
      expect(pdfSnapshots.some((s) => s.concurrency === 3)).toBe(true);
      expect(observedSnapshots.some((s) => s.phase === 'UPLOADING_JSONL')).toBe(true);
      expect(observedSnapshots.some((s) => s.phase === 'CREATING_BATCH')).toBe(true);

      const finalOv = listProjectRunsOverview(container, project.id, runId);
      expect(finalOv.ok).toBe(true);
      if (finalOv.ok) {
        const bj = finalOv.value.activeRunBatchJobs?.[0];
        expect(bj?.state).toBe('PENDING');
        expect(bj?.submissionProgress).toBeNull();
        expect(bj?.requestCount).toBe(5);
        expect(bj?.uploadedPdfFiles).toHaveLength(5);
      }

      const submittedKeys = (await mockBatch.downloadBatchResults(
        Array.from(mockBatch.uploadedFiles).find((f) => f.includes('mock-batch-out'))!
      )).map((r) => r.key);
      expect(submittedKeys).toEqual(jobIds.slice(0, 5));
    } finally {
      if (prevPdfRoot === undefined) delete process.env.SLR_PDF_ROOT;
      else process.env.SLR_PDF_ROOT = prevPdfRoot;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    container.close();
  });
});
