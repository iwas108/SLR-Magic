import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { writeWorkerHeartbeat } from '@/worker';
import { recordFileCheckDecision, storeFullTextFile } from '../use-cases/fulltext-ingest';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import {
  findLatestEligibleFileByRecord,
  loadRecordFullTextContext,
  loadRecordPdfDocument,
} from '../use-cases/run-stage-helper';
import { previewStage1Run, startStage1Run } from '../use-cases/run-use-cases';
import { makeHumanDecision } from './helpers/m5-6-1-test-helpers';

describe('M5.6.1 B5: Latest eligible file page count in startStage1Run, previewStage1Run, and executor', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let protocolVersionId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m561-b5-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });

    const pRes = createProject(container, {
      name: 'M5.6.1 B5 Project',
      description: 'Page-count tests',
    });
    if (!pRes.ok) throw new Error('Failed to create project');
    projectId = pRes.value.id;

    const sRes = seedProtocolFromDocs(container, projectId);
    if (!sRes.ok) throw new Error('Failed to seed protocol');
    const fRes = freezeProtocol(container, projectId, sRes.value.id);
    if (!fRes.ok) throw new Error('Failed to freeze protocol');
    protocolVersionId = fRes.value.id;
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('B5: startStage1Run, previewStage1Run, and executor all use the latest eligible file (ignoring rejected or invalid later files)', async () => {
    const rRes = createManualRecord(container, projectId, {
      title: 'Edge Digital Twin for Precision Irrigation on Microcontroller',
      authors: 'Suranata, A.',
      year: '2025',
      doi: '10.1109/DT.2025.900',
      abstract: 'An executable edge digital twin deployed on an STM32 microcontroller.',
    });
    if (!rRes.ok || !rRes.value.recordId) throw new Error('Failed to create record');
    const recId = rRes.value.recordId;

    container.screening.insertHumanDecision(projectId, makeHumanDecision({
      id: 'hd-s1-inc',
      projectId,
      protocolVersionId,
      recordId: recId,
      stage: 'STAGE_1',
      decision: 'INCLUDE',
      mode: 'STANDARD',
      createdAt: '2026-10-28T10:00:00.000Z',
    }));

    const pages12 = Array.from({ length: 12 }, (_, idx) => ({
      pageNumber: idx + 1,
      textRaw: `Edge Digital Twin for Precision Irrigation on Microcontroller page ${idx + 1}. ` + 'methodology abstract references '.repeat(30),
    }));
    const validIngest = await storeFullTextFile(container, {
      projectId,
      recordId: recId,
      fileName: 'eligible_12pages.pdf',
      relativePath: 'pdfs/eligible_12pages.pdf',
      matchedBy: 'MANUAL',
      source: 'MANUAL',
      rawContent: '%PDF-1.4\n' + 'Edge Digital Twin for Precision Irrigation on Microcontroller\n'.repeat(1200),
      preExtracted: {
        pageCount: 12,
        metadataDoi: '10.1109/DT.2025.900',
        pages: pages12,
      },
    });
    expect(validIngest.ok).toBe(true);
    if (!validIngest.ok) return;
    expect(validIngest.value.fileCheck?.status).toBe('OK');

    const preview12Only = previewStage1Run(container, projectId, {
      protocolVersionId,
      stage: 'STAGE_2',
      targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK',
      modelId: 'mock-stage2-v2',
      thinkingLevel: 'LOW',
    });
    expect(preview12Only.ok).toBe(true);
    if (!preview12Only.ok) return;

    const pages99 = Array.from({ length: 99 }, (_, idx) => ({
      pageNumber: idx + 1,
      textRaw: `Wrong paper page ${idx + 1}. ` + 'some text '.repeat(40),
    }));
    const rejectedIngest = await storeFullTextFile(container, {
      projectId,
      recordId: recId,
      fileName: 'wrong_99pages.pdf',
      relativePath: 'pdfs/wrong_99pages.pdf',
      matchedBy: 'MANUAL',
      source: 'MANUAL',
      rawContent: '%PDF-1.4\n' + 'Edge Digital Twin for Precision Irrigation on Microcontroller\n'.repeat(1200),
      preExtracted: {
        pageCount: 99,
        metadataDoi: '10.1109/DT.2025.900',
        pages: pages99,
      },
    });
    expect(rejectedIngest.ok).toBe(true);
    if (!rejectedIngest.ok) return;

    const rejectRes = recordFileCheckDecision(container, projectId, {
      fileId: rejectedIngest.value.file.id,
      action: 'REJECT',
      note: 'Rejected 99-page supplement',
    });
    expect(rejectRes.ok).toBe(true);

    const eligibleFile = findLatestEligibleFileByRecord(container, projectId, recId);
    expect(eligibleFile?.id).toBe(validIngest.value.file.id);
    expect(eligibleFile?.pageCount).toBe(12);

    const loadedDoc = loadRecordPdfDocument(container, projectId, recId);
    expect(loadedDoc.isEligible).toBe(true);
    expect(loadedDoc.pageCount).toBe(12);
    const loadedCtx = loadRecordFullTextContext(container, projectId, recId);
    expect(loadedCtx.needsCheck).toBe(false);
    expect(loadedCtx.fullText).toContain('Edge Digital Twin for Precision Irrigation');

    const previewAfterReject = previewStage1Run(container, projectId, {
      protocolVersionId,
      stage: 'STAGE_2',
      targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK',
      modelId: 'mock-stage2-v2',
      thinkingLevel: 'LOW',
    });
    expect(previewAfterReject.ok).toBe(true);
    if (!previewAfterReject.ok) return;
    expect(previewAfterReject.value.estimatedInputTokens).toBe(preview12Only.value.estimatedInputTokens);

    const defaultModel = container.screening.listModelSpecs()[0]!;
    container.screening.insertApiModelsSnapshot([
      {
        modelId: defaultModel.modelId,
        name: `models/${defaultModel.modelId}`,
        displayName: defaultModel.modelId,
        description: 'Seeded model',
        supportedGenerationMethods: ['generateContent'],
        inputTokenLimit: 1048576,
        outputTokenLimit: 65536,
      },
    ]);
    writeWorkerHeartbeat(container, {
      pid: process.pid,
      startedAt: container.clock.nowIso(),
      geminiKeyAvailable: true,
    });

    const geminiPreview = previewStage1Run(container, projectId, {
      protocolVersionId,
      stage: 'STAGE_2',
      targetScope: 'ALL_UNSCREENED',
      provider: 'GEMINI',
      modelId: defaultModel.modelId,
      thinkingLevel: 'LOW',
      temperature: 1.0,
      serviceTier: 'standard',
      maxOutputTokens: 4096,
    });
    expect(geminiPreview.ok).toBe(true);
    if (!geminiPreview.ok || !geminiPreview.value.confirmationHash) return;
    expect(geminiPreview.value.estimatedInputTokens).toBe(preview12Only.value.estimatedInputTokens);
    expect(geminiPreview.value.estimatedCostUsd).toBeGreaterThan(0);

    const started = await startStage1Run(container, projectId, {
      protocolVersionId,
      stage: 'STAGE_2',
      runKind: 'PILOT',
      targetScope: 'ALL_UNSCREENED',
      provider: 'GEMINI',
      modelId: defaultModel.modelId,
      thinkingLevel: 'LOW',
      temperature: 1.0,
      serviceTier: 'standard',
      maxOutputTokens: 4096,
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      departureReason: 'Testing B5 page count in startStage1Run',
      confirmedEstimate: {
        estimatedCostUsd: geminiPreview.value.estimatedCostUsd,
        confirmationHash: geminiPreview.value.confirmationHash,
      },
    });
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const runStartedEvent = container.auditEvents
      .listByProject(projectId)
      .find((e) => e.eventType === 'RUN_STARTED' && e.entityId === started.value.id);
    expect(runStartedEvent).toBeDefined();
    const payload = JSON.parse(runStartedEvent!.payloadJson) as { estimatedCostUsd: number };
    expect(payload.estimatedCostUsd).toBe(geminiPreview.value.estimatedCostUsd);
  });
});
