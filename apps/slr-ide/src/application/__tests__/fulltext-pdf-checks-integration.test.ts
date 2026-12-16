import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { recordFileCheckDecision, storeFullTextFile } from '../use-cases/fulltext-ingest';
import { attachManualFullText, getFullTextWorkbench } from '../use-cases/fulltext-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { listEligibleCanonicalRecordsForStage } from '../use-cases/run-stage-helper';
import { previewStage1Run, startStage1Run } from '../use-cases/run-use-cases';

const LONG_PADDING = 'Detailed telemetry on edge microcontroller hardware. '.repeat(20);

describe('Full-text PDF checks integration into application and Stage 2 gating', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let frozenProtocolId: string;
  let rec1Id: string;
  let rec2Id: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-checks-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });

    const projRes = createProject(container, { name: 'Checks Test Project', description: 'Testing checks' });
    if (!projRes.ok) throw new Error('Failed to create project');
    projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const frzRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!frzRes.ok) throw new Error('Failed to freeze protocol');
    frozenProtocolId = frzRes.value.id;

    const r1 = createManualRecord(container, projectId, {
      title: 'Edge Digital Twin for Greenhouse Irrigation Control on STM32',
      authors: 'Suranata, A.',
      year: '2025',
      doi: '10.1109/JPROC.2026.001',
      abstract: 'We present an executable state-estimation digital twin and MPC controller for greenhouse irrigation deployed on an STM32H743 microcontroller.',
    });
    const r2 = createManualRecord(container, projectId, {
      title: 'Thermal State Observer for Induction Motor on Raspberry Pi',
      authors: 'Patel, R.',
      year: '2025',
      doi: '10.1016/j.compag.2025.109',
      abstract: 'We design a thermal state observer for induction motors deployed on a Raspberry Pi 4 embedded computer for industrial condition monitoring.',
    });
    if (!r1.ok || !r2.ok) throw new Error('Failed to create records');
    rec1Id = r1.value.recordId!;
    rec2Id = r2.value.recordId!;

    // Run Stage 1 to mark them both as Stage 1 INCLUDE
    const s1Run = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      stage: 'STAGE_1',
      runKind: 'PILOT',
      targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'MEDIUM',
      concurrency: 2,
      minDelayMs: 0,
      budgetCapUsd: 0,
    });
    if (!s1Run.ok) throw new Error('Stage 1 run failed');
    await executeStage1RunStep(container, projectId, s1Run.value.id, 10);
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it(
    'stores file_check on upload, blocks INVALID from Stage 2, and allows CONFIRM to make file usable',
    { timeout: 30000 },
    async () => {
    // 1. Upload an INVALID corrupt PDF for rec1
    const invalidUpload = await attachManualFullText(container, projectId, {
      recordId: rec1Id,
      fileName: 'corrupt_stub.pdf',
      rawContent: '%PDF-1.4\nBROKEN_CORRUPT_STUB',
    });
    expect(invalidUpload.ok).toBe(true);
    if (!invalidUpload.ok) return;

    // Verify check is stored in file_checks table
    const storedCheck = container.fulltexts.findLatestCheckByFile(projectId, invalidUpload.value.file.id);
    expect(storedCheck).not.toBeNull();
    expect(storedCheck?.status).toBe('INVALID');
    expect(storedCheck?.reasonsJson).toContain('corrupt');

    // Verify workbench displays check status
    const wb = getFullTextWorkbench(container, projectId);
    expect(wb.ok).toBe(true);
    if (!wb.ok) return;
    const item1 = wb.value.items.find((i) => i.record.id === rec1Id);
    expect(item1?.fileCheck?.status).toBe('INVALID');

    // 2. Upload a valid real PDF file for rec2 (padded to >60KB to pass size check)
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const p1 = doc.addPage([600, 400]);
    p1.drawText('Title: Thermal State Observer for Induction Motor on Raspberry Pi.', { font, size: 12, x: 50, y: 350 });
    const p2 = doc.addPage([600, 400]);
    p2.drawText('Introduction, abstract, methodology and references. DOI: 10.1016/j.compag.2025.109. ' + LONG_PADDING, { font, size: 12, x: 50, y: 350 });
    for (let i = 0; i < 180; i++) {
      const px = doc.addPage([600, 400]);
      px.drawText(`Page ${i + 3}: Experimental measurements and telemetry data. ` + LONG_PADDING.repeat(5), { font, size: 10, x: 50, y: 350 });
    }
    const realPdfBytes = await doc.save();

    const validUpload = await attachManualFullText(container, projectId, {
      recordId: rec2Id,
      fileName: 'motor_paper.pdf',
      rawContent: Buffer.from(realPdfBytes).toString('latin1'),
    });
    expect(validUpload.ok).toBe(true);
    if (!validUpload.ok) return;
    expect(validUpload.value.fileCheck.status).toBe('OK');

    // 3. Stage 2 eligibility gate: rec1 (INVALID) MUST NOT be eligible for Stage 2
    const eligibleBeforeConfirm = listEligibleCanonicalRecordsForStage(container, projectId, 'STAGE_2');
    expect(eligibleBeforeConfirm.map((r) => r.id)).toEqual([rec2Id]);
    expect(eligibleBeforeConfirm.some((r) => r.id === rec1Id)).toBe(false);

    const prevS2Before = previewStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      stage: 'STAGE_2',
      targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK',
      modelId: 'mock-stage2-v2',
    });
    expect(prevS2Before.ok && prevS2Before.value.targetRecordCount).toBe(1);

    // 4. Human confirms rec1's file as correct
    const decisionRes = recordFileCheckDecision(container, projectId, {
      fileId: invalidUpload.value.file.id,
      action: 'CONFIRM',
      note: 'Inspected file manually, confirmed as usable.',
    });
    expect(decisionRes.ok).toBe(true);

    // Verify human decision is stored
    const storedDecision = container.fulltexts.findLatestDecisionByFile(projectId, invalidUpload.value.file.id);
    expect(storedDecision?.action).toBe('CONFIRM');

    // 5. Stage 2 eligibility gate: now rec1 IS eligible because human confirmed it
    const eligibleAfterConfirm = listEligibleCanonicalRecordsForStage(container, projectId, 'STAGE_2');
    expect(eligibleAfterConfirm.map((r) => r.id).sort()).toEqual([rec1Id, rec2Id].sort());

    const prevS2After = previewStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      stage: 'STAGE_2',
      targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK',
      modelId: 'mock-stage2-v2',
    });
    expect(prevS2After.ok && prevS2After.value.targetRecordCount).toBe(2);
  });

  it(
    'covers validation and error branches in storeFullTextFile and recordFileCheckDecision',
    { timeout: 30000 },
    async () => {
    const noProj = await storeFullTextFile(container, {
      projectId: 'non-existent-proj',
      recordId: rec1Id,
      fileName: 'f.pdf',
      relativePath: 'f.pdf',
      matchedBy: 'MANUAL',
      source: 'MANUAL',
      rawContent: '%PDF-1.4\ntest',
    });
    expect(noProj.ok).toBe(false);

    const noRec = await storeFullTextFile(container, {
      projectId,
      recordId: 'non-existent-rec',
      fileName: 'f.pdf',
      relativePath: 'f.pdf',
      matchedBy: 'MANUAL',
      source: 'MANUAL',
      rawContent: '%PDF-1.4\ntest',
    });
    expect(noRec.ok).toBe(false);

    const noContent = await storeFullTextFile(container, {
      projectId,
      recordId: rec1Id,
      fileName: 'f.pdf',
      relativePath: 'f.pdf',
      matchedBy: 'MANUAL',
      source: 'MANUAL',
    });
    expect(noContent.ok).toBe(false);

    const missingPath = await storeFullTextFile(container, {
      projectId,
      recordId: rec1Id,
      fileName: 'f.pdf',
      relativePath: 'f.pdf',
      matchedBy: 'MANUAL',
      source: 'MANUAL',
      filePath: path.join(tempDir, 'does-not-exist.pdf'),
    });
    expect(missingPath.ok).toBe(false);

    const uint8Upload = await storeFullTextFile(container, {
      projectId,
      recordId: rec1Id,
      fileName: 'u8.pdf',
      relativePath: 'u8.pdf',
      matchedBy: 'MANUAL',
      source: 'MANUAL',
      rawContent: new Uint8Array(Buffer.from('%PDF-1.4\nUint8ArrayContent')),
    });
    expect(uint8Upload.ok).toBe(true);

    const decNoProj = recordFileCheckDecision(container, 'bad-proj', {
      fileId: 'bad-file',
      action: 'CONFIRM',
    });
    expect(decNoProj.ok).toBe(false);

    const decNoFile = recordFileCheckDecision(container, projectId, {
      fileId: 'bad-file',
      action: 'CONFIRM',
    });
    expect(decNoFile.ok).toBe(false);
  });
});
