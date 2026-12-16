import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CodingUseCases as Stage4RunnerUseCases } from '@/application/use-cases/coding-use-cases';
import {
  prepareOversizedPdf,
  reviewDerivativeDecision,
} from '@/application/use-cases/fulltext-oversized-use-cases';
import { attachManualFullText } from '@/application/use-cases/fulltext-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { exportMethodsLog, getPrismaFlowDiagram } from '@/application/use-cases/reporting-use-cases';
import { getRecordSourceDetail } from '@/application/use-cases/review-source-use-cases';
import { getStage1ReviewWorkbench, submitHumanStage1Decision } from '@/application/use-cases/review-use-cases';
import { getLatestRunCallDetailForRecord } from '@/application/use-cases/run-call-detail-use-cases';
import { executeStage1RunStep } from '@/application/use-cases/run-executor-use-cases';
import { loadRecordPdfDocument } from '@/application/use-cases/run-pdf-loader';
import { previewStage1Run } from '@/application/use-cases/run-preview-use-cases';
import { startStage1Run } from '@/application/use-cases/run-use-cases';
import { PRE_SEND_MAX_BYTES } from '@/domain/fulltext/pdf-optimization';
import { createContainer, type AppContainer } from '@/infra/container';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';

function insertHumanStage1Include(container: AppContainer, projectId: string, recordId: string) {
  container.screening.insertHumanDecision(projectId, {
    id: `hd-s1-${recordId}`,
    projectId,
    recordId,
    stage: 'STAGE_1',
    mode: 'STANDARD',
    sampleId: null,
    decision: 'INCLUDE',
    primaryCode: 'NONE',
    allCodes: [],
    qaScoresJson: null,
    qaTotal: null,
    qaBand: null,
    rationale: 'Human S1 include',
    protocolVersionId: null,
    createdAt: container.clock.nowIso(),
  });
}

describe('M5.33 derivative provenance, NOT_ASSESSED_ONLY runs, Stages 2-4, and manual assessment', () => {
  let tempDir: string;
  let prevPdfRoot: string | undefined;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m533-prov-'));
    prevPdfRoot = process.env.SLR_PDF_ROOT;
    process.env.SLR_PDF_ROOT = tempDir;
    container = await createContainer({
      dbPath: ':memory:',
      textsDbPath: ':memory:',
      isWorker: false,
    });
  });

  afterEach(() => {
    container.close();
    if (prevPdfRoot === undefined) delete process.env.SLR_PDF_ROOT;
    else process.env.SLR_PDF_ROOT = prevPdfRoot;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('refuses unconfirmed/rejected derivatives, uses confirmed derivative across Stages 2-4 with dual SHA-256 provenance, and supports manual Stage 2 assessment', async () => {
    const p = createProject(container, { name: 'M5.33 Provenance' });
    if (!p.ok) throw new Error('project failed');
    const projectId = p.value.id;
    const seeded = seedProtocolFromDocs(container, projectId);
    if (!seeded.ok) throw new Error('seed failed');
    const frozen = freezeProtocol(container, projectId, seeded.value.id);
    if (!frozen.ok) throw new Error('freeze failed');
    const protocol = frozen.value;

    const rOversized = createManualRecord(container, projectId, { title: 'Oversized Paper', abstract: 'Abs 1', year: '2025', searchArm: 'S1' });
    const rManual = createManualRecord(container, projectId, { title: 'Floor Exhausted Paper', abstract: 'Abs 2', year: '2025', searchArm: 'S1' });
    const rNormal = createManualRecord(container, projectId, { title: 'Normal Paper', abstract: 'Abs 3', year: '2025', searchArm: 'S1' });
    if (!rOversized.ok || !rManual.ok || !rNormal.ok) throw new Error('record failed');
    const recOversizedId = rOversized.value.recordId!;
    const recManualId = rManual.value.recordId!;
    const recNormalId = rNormal.value.recordId!;

    for (const rid of [recOversizedId, recManualId, recNormalId]) {
      insertHumanStage1Include(container, projectId, rid);
    }

    const origPdf = await createSimpleTestPdf('Oversized Paper', 'Empirical runtime latency study.');
    const derivedPdf = await createSimpleTestPdf('Oversized Paper', 'Empirical runtime latency study.');
    const derivedSha = crypto.createHash('sha256').update(derivedPdf).digest('hex');

    const attach1 = await attachManualFullText(container, projectId, { recordId: recOversizedId, fileName: 'oversized.pdf', rawContent: origPdf });
    const attach2 = await attachManualFullText(container, projectId, { recordId: recManualId, fileName: 'manual.pdf', rawContent: origPdf });
    const attach3 = await attachManualFullText(container, projectId, { recordId: recNormalId, fileName: 'normal.pdf', rawContent: origPdf });
    if (!attach1.ok || !attach2.ok || !attach3.ok) throw new Error('attach failed');

    for (const f of [attach1.value.file, attach2.value.file, attach3.value.file]) {
      container.fulltexts.insertFileCheckDecision(projectId, {
        id: `fcd-${f.id}`, projectId, fileId: f.id, action: 'CONFIRM',
        note: 'Confirmed fixture', actor: 'researcher', createdAt: container.clock.nowIso(),
      });
    }

    // Mark attach1 and attach2 > 50 MiB in metadata
    container.sqlite.prepare('UPDATE files SET size_bytes = ? WHERE id IN (?, ?)').run(
      PRE_SEND_MAX_BYTES + 5_000_000,
      attach1.value.file.id,
      attach2.value.file.id
    );

    // 1. Initial Stage 2 run: rNormal assessed, rOversized & rManual -> NOT_ASSESSED (PDF_LIMIT_EXCEEDED)
    const run1 = await startStage1Run(container, projectId, {
      stage: 'STAGE_2', protocolVersionId: protocol.id, runKind: 'PRODUCTION',
      provider: 'MOCK', modelId: 'mock-gemini-pro', thinkingLevel: 'MEDIUM', targetScope: 'ALL_UNSCREENED',
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 0,
    });
    expect(run1.ok).toBe(true);
    if (!run1.ok) return;
    await executeStage1RunStep({ ...container, sleep: async () => {} }, projectId, run1.value.id, 10);

    // 2. Prepare derivative for attach1 -> PENDING_CONFIRMATION (must still be refused!)
    const derivedDir = path.join(tempDir, 'pdfs', projectId, 'derived');
    const prep1 = await prepareOversizedPdf(container, projectId, {
      fileId: attach1.value.file.id,
      optimizerFn: async (optIn) => {
        fs.mkdirSync(derivedDir, { recursive: true });
        const outPath = path.join(derivedDir, `${optIn.originalFileId}.200_Q85.pdf`);
        fs.writeFileSync(outPath, derivedPdf);
        return {
          status: 'PENDING_CONFIRMATION', method: 'NODE_IMAGE_DOWNSAMPLE', ladderRung: '200_Q85',
          derivedPath: outPath, derivedSha256: derivedSha, derivedSizeBytes: derivedPdf.byteLength,
          validation: {
            passed: true, pageCountEqual: true, fontsEqual: true, contentStreamsEqual: true,
            extractedTextEqual: true, underTargetBytes: true, originalPageCount: 2, derivedPageCount: 2,
            originalFontCount: 1, derivedFontCount: 1, originalContentSha256: 'c1', derivedContentSha256: 'c1', failureReason: null,
          },
          imageStats: { totalImages: 1, downsampledImages: 1, lineArtKeptLossless: 0, textTableFloored150Dpi: 0, skippedImages: 0, replacedImages: [] },
          toolVersions: { node: process.versions.node },
        };
      },
    });
    expect(prep1.ok).toBe(true);
    if (!prep1.ok) return;
    expect(prep1.value.status).toBe('PENDING_CONFIRMATION');

    const unconfirmedLoad = loadRecordPdfDocument({ fulltexts: container.fulltexts, fileDerivatives: container.fileDerivatives }, projectId, recOversizedId);
    expect(unconfirmedLoad.exceedsLimits).toBe(true);

    // Reject and verify file deleted & still refused
    const rej = reviewDerivativeDecision(container, projectId, prep1.value.id, { action: 'REJECT', reason: 'Blurry figure' });
    expect(rej.ok).toBe(true);
    expect(fs.existsSync(path.join(tempDir, prep1.value.derivedRelPath!))).toBe(false);

    // Re-prepare & Confirm
    const prep2 = await prepareOversizedPdf(container, projectId, {
      fileId: attach1.value.file.id,
      optimizerFn: async (optIn) => {
        fs.mkdirSync(derivedDir, { recursive: true });
        const outPath = path.join(derivedDir, `${optIn.originalFileId}.150_Q80.pdf`);
        fs.writeFileSync(outPath, derivedPdf);
        return {
          status: 'PENDING_CONFIRMATION', method: 'NODE_IMAGE_DOWNSAMPLE', ladderRung: '150_Q80',
          derivedPath: outPath, derivedSha256: derivedSha, derivedSizeBytes: derivedPdf.byteLength,
          validation: {
            passed: true, pageCountEqual: true, fontsEqual: true, contentStreamsEqual: true,
            extractedTextEqual: true, underTargetBytes: true, originalPageCount: 2, derivedPageCount: 2,
            originalFontCount: 1, derivedFontCount: 1, originalContentSha256: 'c1', derivedContentSha256: 'c1', failureReason: null,
          },
          imageStats: { totalImages: 1, downsampledImages: 1, lineArtKeptLossless: 0, textTableFloored150Dpi: 0, skippedImages: 0, replacedImages: [] },
          toolVersions: { node: process.versions.node },
        };
      },
    });
    expect(prep2.ok).toBe(true);
    if (!prep2.ok) return;
    const conf = reviewDerivativeDecision(container, projectId, prep2.value.id, { action: 'CONFIRM', actor: 'researcher' });
    expect(conf.ok).toBe(true);

    const confirmedLoad = loadRecordPdfDocument({ fulltexts: container.fulltexts, fileDerivatives: container.fileDerivatives }, projectId, recOversizedId);
    expect(confirmedLoad.exceedsLimits).toBe(false);
    expect(confirmedLoad.pdfDocument?.derivativeId).toBe(prep2.value.id);
    expect(confirmedLoad.pdfDocument?.originalFileSha256).toBe(attach1.value.file.fileSha256);
    expect(confirmedLoad.pdfDocument?.uploadedFileSha256).toBe(derivedSha);

    // 3. Preview & Run NOT_ASSESSED_ONLY (should target rOversized & rManual, NOT rNormal!)
    const prev = previewStage1Run(container, projectId, {
      stage: 'STAGE_2', protocolVersionId: protocol.id, provider: 'MOCK',
      modelId: 'mock-gemini-pro', thinkingLevel: 'MEDIUM', targetScope: 'NOT_ASSESSED_ONLY',
    });
    expect(prev.ok).toBe(true);
    if (prev.ok) expect(prev.value.targetRecordCount).toBe(2);

    const run2 = await startStage1Run(container, projectId, {
      stage: 'STAGE_2', protocolVersionId: protocol.id, runKind: 'PRODUCTION',
      provider: 'MOCK', modelId: 'mock-gemini-pro', thinkingLevel: 'MEDIUM', targetScope: 'NOT_ASSESSED_ONLY',
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 0,
    });
    expect(run2.ok).toBe(true);
    if (!run2.ok) return;
    await executeStage1RunStep({ ...container, sleep: async () => {} }, projectId, run2.value.id, 10);

    const callDetail = getLatestRunCallDetailForRecord(container, projectId, run2.value.id, recOversizedId);
    expect(callDetail.ok).toBe(true);
    if (callDetail.ok) {
      expect(callDetail.value.derivativeId).toBe(prep2.value.id);
      expect(callDetail.value.originalFileSha256).toBe(attach1.value.file.fileSha256);
      expect(callDetail.value.uploadedFileSha256).toBe(derivedSha);
    }

    // methods_log.json includes pdfOptimizations
    const methodsRes = exportMethodsLog(container, projectId);
    expect(methodsRes.ok).toBe(true);
    if (methodsRes.ok) {
      const parsed = JSON.parse(methodsRes.value.json) as { pdfOptimizations?: Array<{ derivativeId: string; status: string }> };
      expect(parsed.pdfOptimizations?.some((o) => o.derivativeId === prep2.value.id && o.status === 'CONFIRMED')).toBe(true);
    }

    // 4. Addition 1: Manual human Stage 2 decision on NOT_ASSESSED recManualId in Review + PRISMA counts it!
    const wbBefore = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_2' });
    expect(wbBefore.ok).toBe(true);
    if (wbBefore.ok) {
      const manualItem = wbBefore.value.items.find((i) => i.record.id === recManualId);
      expect(manualItem).toBeDefined();
      expect(manualItem?.status.outcomeStatus).toBe('NOT_ASSESSED');
    }
    const reviewSrc = getRecordSourceDetail(container, projectId, recManualId, { stage: 'STAGE_2' });
    expect(reviewSrc.ok).toBe(true);
    if (reviewSrc.ok) {
      expect(reviewSrc.value.activeFile?.id).toBe(attach2.value.file.id); // original PDF shown in Review
    }

    const prismaBefore = getPrismaFlowDiagram(container, projectId, protocol.id);
    expect(prismaBefore.ok).toBe(true);
    if (!prismaBefore.ok) return;
    expect(prismaBefore.value.metrics.awaitingStage2Assessment).toBeGreaterThanOrEqual(1);

    const manualSave = submitHumanStage1Decision(container, projectId, {
      recordId: recManualId,
      stage: 'STAGE_2',
      decision: 'EXCLUDE',
      exclusionCodes: ['EC-4'],
      rationale: 'Manually assessed original oversized PDF: wrong study design.',
      mode: 'STANDARD',
    });
    expect(manualSave.ok).toBe(true);

    const prismaAfter = getPrismaFlowDiagram(container, projectId, protocol.id);
    expect(prismaAfter.ok).toBe(true);
    if (prismaAfter.ok) {
      expect(prismaAfter.value.metrics.awaitingStage2Assessment).toBe(prismaBefore.value.metrics.awaitingStage2Assessment - 1);
      expect(prismaAfter.value.metrics.fulltextReportsExcluded).toBe(prismaBefore.value.metrics.fulltextReportsExcluded + 1);
    }

    // 5. Stage 4 picks up confirmed derivative for recOversizedId without STAGE4_PDF_LIMIT_EXCEEDED
    const s4Runner = new Stage4RunnerUseCases(container);
    const s4Res = await s4Runner.executeStage4Run({
      projectId,
      protocolVersionId: protocol.id,
      provider: 'MOCK',
      modelId: 'mock-gemini-pro',
      thinkingLevel: 'MEDIUM',
      recordIds: [recOversizedId],
    });
    expect(s4Res.errorCount).toBe(0);
  });
});
