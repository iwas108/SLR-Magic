import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { getResolvedPdfRoot } from '../use-cases/pdf-storage-config';
import { loadRecordPdfDocument } from '../use-cases/run-pdf-loader';
import { previewStage1Run } from '../use-cases/run-preview-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { setupFrozenProtocol, setupRecordsWithFiles } from './m5-3-stage2-setup';

describe('M5.15 Missing PDF Guard (loader, executor, estimate, and live run start)', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m515-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    container.screening.insertApiModelsSnapshot([
      {
        modelId: 'gemini-3.8-flash',
        name: 'models/gemini-3.8-flash',
        displayName: 'Gemini 3.8 Flash',
        description: 'Fast multimodal model',
        inputTokenLimit: 1048576,
        outputTokenLimit: 8192,
        supportedGenerationMethods: ['generateContent'],
      },
    ]);
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('Loader: returns MISSING_ON_DISK for missing inline and missing large (>20MB) files, and loads present files', () => {
    const projRes = createProject(container, { name: 'M5.15 Loader Test' });
    if (!projRes.ok) throw new Error('Failed to create project');
    const projectId = projRes.value.id;
    setupFrozenProtocol(container, projectId);
    const records = setupRecordsWithFiles(container, projectId, 3);
    const pdfRoot = getResolvedPdfRoot();

    // Record 0: present inline file (created by setupRecordsWithFiles)
    const presentRes = loadRecordPdfDocument(container, projectId, records[0]!.id);
    expect(presentRes.isEligible).toBe(true);
    expect(presentRes.reason).toBeUndefined();
    expect(presentRes.pdfDocument?.mode).toBe('inline');
    expect(Buffer.from(presentRes.pdfDocument!.base64Data!, 'base64').toString('utf8')).toBe('%PDF-1.4 mock');

    // Record 1: delete the inline file from disk -> MISSING_ON_DISK (never placeholder bytes)
    const missingInlineDiskPath = path.resolve(pdfRoot, `pdfs/${projectId}/${records[1]!.id}.pdf`);
    fs.rmSync(missingInlineDiskPath, { force: true });
    const missingInlineRes = loadRecordPdfDocument(container, projectId, records[1]!.id);
    expect(missingInlineRes.isEligible).toBe(false);
    expect(missingInlineRes.reason).toBe('MISSING_ON_DISK');
    expect(missingInlineRes.pdfDocument).toBeNull();

    // Record 2: insert a large (>20MB) file that is missing on disk -> MISSING_ON_DISK
    const largeFileId = 'file-large-missing';
    container.fulltexts.insertFileWithTextsAndEvent(
      projectId,
      {
        id: largeFileId,
        projectId,
        recordId: records[2]!.id,
        relativePath: `pdfs/${projectId}/missing-large-25mb.pdf`,
        fileName: 'missing-large-25mb.pdf',
        fileSha256: 'sha-large',
        sizeBytes: 25 * 1024 * 1024,
        pageCount: 10,
        matchedBy: 'MANUAL',
        createdAt: '2099-01-01T00:00:00Z',
      },
      [
        {
          id: 'p-large-1',
          projectId,
          fileId: largeFileId,
          pageNumber: 1,
          textRaw: 'Large paper text',
          textNorm: 'large paper text',
          createdAt: '2099-01-01T00:00:00Z',
        },
      ],
      {
        id: 'ev-large',
        projectId,
        recordId: records[2]!.id,
        status: 'RETRIEVED',
        source: 'MANUAL',
        notRetrievedReason: null,
        fileId: largeFileId,
        detailJson: '{}',
        createdAt: '2099-01-01T00:00:00Z',
      }
    );
    container.fulltexts.insertFileCheckDecision(projectId, {
      id: 'dec-large',
      projectId,
      fileId: largeFileId,
      action: 'CONFIRM',
      note: 'Confirmed large',
      actor: 'HUMAN',
      createdAt: '2099-01-01T00:00:00Z',
    });

    const missingLargeRes = loadRecordPdfDocument(container, projectId, records[2]!.id);
    expect(missingLargeRes.isEligible).toBe(false);
    expect(missingLargeRes.reason).toBe('MISSING_ON_DISK');
    expect(missingLargeRes.pdfDocument).toBeNull();
  });

  it('Executor: skips missing file (no API call, no stage result, run event recorded) and runs present records', async () => {
    const projRes = createProject(container, { name: 'M5.15 Executor Test' });
    if (!projRes.ok) throw new Error('Failed to create project');
    const projectId = projRes.value.id;
    const pvId = setupFrozenProtocol(container, projectId);
    const records = setupRecordsWithFiles(container, projectId, 2);

    // Start run while both files exist on disk
    const startRes = await startStage1Run(container, projectId, {
      protocolVersionId: pvId,
      stage: 'STAGE_2',
      runKind: 'PILOT',
      targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK',
      modelId: 'mock-stage2-v2',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
    });
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;
    const runId = startRes.value.id;

    // Delete record 0's PDF from disk before executor runs
    const diskPath0 = path.resolve(getResolvedPdfRoot(), `pdfs/${projectId}/${records[0]!.id}.pdf`);
    fs.rmSync(diskPath0, { force: true });

    const stepRes = await executeStage1RunStep(container, projectId, runId, 10);
    expect(stepRes.ok).toBe(true);
    if (!stepRes.ok) return;

    expect(stepRes.value.run.status).toBe('COMPLETED');
    expect(stepRes.value.run.completedJobs).toBe(1);
    expect(stepRes.value.run.failedJobs).toBe(0);

    // Only 1 LLM call and 1 stage result (for record 1)
    const calls = container.screening.listLlmCallsByRun(projectId, runId);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.recordId).toBe(records[1]!.id);

    const results = container.screening.listStageResultsByRun(projectId, runId);
    expect(results).toHaveLength(1);
    expect(results[0]!.recordId).toBe(records[1]!.id);

    // Per-record run event "skipped: file missing on disk" for record 0
    const runEvents = container.auditEvents
      .listByProject(projectId)
      .filter((e) => e.eventType === 'RUN_RECORD_SKIPPED' && e.entityId === runId);
    expect(runEvents).toHaveLength(1);
    const payload = JSON.parse(runEvents[0]!.payloadJson);
    expect(payload.recordId).toBe(records[0]!.id);
    expect(payload.reason).toBe('MISSING_ON_DISK');
    expect(payload.message).toBe('skipped: file missing on disk');
  });

  it('Estimate & Start Guard: leaves missing file out of estimate count and blocks live run if > 5% missing', async () => {
    const projRes = createProject(container, { name: 'M5.15 Estimate & Start Guard' });
    if (!projRes.ok) throw new Error('Failed to create project');
    const projectId = projRes.value.id;
    const pvId = setupFrozenProtocol(container, projectId);
    const records = setupRecordsWithFiles(container, projectId, 3);

    // Remove 1 of 3 files from disk (33.3% missing > 5%)
    const diskPath1 = path.resolve(getResolvedPdfRoot(), `pdfs/${projectId}/${records[1]!.id}.pdf`);
    fs.rmSync(diskPath1, { force: true });

    const prevRes = previewStage1Run(container, projectId, {
      protocolVersionId: pvId,
      stage: 'STAGE_2',
      targetScope: 'ALL_UNSCREENED',
      provider: 'GEMINI',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'LOW',
      serviceTier: 'standard',
      temperature: 1.0,
      maxOutputTokens: 4096,
    });
    expect(prevRes.ok).toBe(true);
    if (!prevRes.ok) return;

    // Missing file is left out of targetRecordCount and reported in missingPdfSkippedCount
    expect(prevRes.value.targetRecordCount).toBe(2);
    expect(prevRes.value.missingPdfSkippedCount).toBe(1);

    // Live Gemini Stage 2 run refuses to start when > 5% of target files are missing on disk
    const startRes = await startStage1Run(container, projectId, {
      protocolVersionId: pvId,
      stage: 'STAGE_2',
      runKind: 'PRODUCTION',
      targetScope: 'ALL_UNSCREENED',
      provider: 'GEMINI',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'LOW',
      serviceTier: 'standard',
      temperature: 1.0,
      maxOutputTokens: 4096,
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      confirmedEstimate: {
        estimatedCostUsd: prevRes.value.estimatedCostUsd,
        confirmationHash: prevRes.value.confirmationHash ?? '',
      },
    });
    expect(startRes.ok).toBe(false);
    if (!startRes.ok) {
      expect(startRes.error).toContain('missing on disk');
      expect(startRes.error).toContain('5%');
    }
  });
});
