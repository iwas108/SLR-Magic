import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  listOversizedFullTexts,
  prepareOversizedPdf,
  reviewDerivativeDecision,
} from '@/application/use-cases/fulltext-oversized-use-cases';
import { attachManualFullText } from '@/application/use-cases/fulltext-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { loadRecordPdfDocument } from '@/application/use-cases/run-pdf-loader';
import { PRE_SEND_MAX_BYTES } from '@/domain/fulltext/pdf-optimization';
import { createContainer, type AppContainer } from '@/infra/container';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';

describe('M5.33 wrong-file check, override, and floor-exhausted fallback', () => {
  let tempDir: string;
  let prevPdfRoot: string | undefined;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m533-wf-'));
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

  it('flags >1000-page wrong files without deleting them and supports override for mismatch flags', async () => {
    const project = createProject(container, { name: 'M5.33 Wrong File' });
    expect(project.ok).toBe(true);
    if (!project.ok) return;

    const rec = createManualRecord(container, project.value.id, {
      title: 'Proceedings volume',
      year: '2025',
    });
    expect(rec.ok).toBe(true);
    if (!rec.ok || !rec.value.recordId) return;
    const recordId = rec.value.recordId;

    const pdfBytes = await createSimpleTestPdf('Proceedings volume', 'Proceedings cover');
    const attached = await attachManualFullText(container, project.value.id, {
      recordId,
      fileName: 'proceedings.pdf',
      rawContent: Buffer.from(pdfBytes),
    });
    expect(attached.ok).toBe(true);
    if (!attached.ok) return;
    const attachedFile = attached.value.file;

    container.textsDb.prepare('DELETE FROM file_texts WHERE file_id = ?').run(attachedFile.id);
    container.sqlite.prepare('UPDATE files SET page_count = 1005 WHERE id = ?').run(attachedFile.id);
    const listRes = listOversizedFullTexts(container, project.value.id);
    expect(listRes.ok).toBe(true);
    if (!listRes.ok) return;
    expect(listRes.value[0]?.wrongFileFlag.flagged).toBe(true);
    expect(listRes.value[0]?.wrongFileFlag.hardBlocked).toBe(true);

    const prepWrong = await prepareOversizedPdf(container, project.value.id, { fileId: attachedFile.id });
    expect(prepWrong.ok).toBe(true);
    if (!prepWrong.ok) return;
    expect(prepWrong.value.status).toBe('WRONG_FILE');
    expect(fs.existsSync(path.join(tempDir, attachedFile.relativePath))).toBe(true);

    const loaded = loadRecordPdfDocument(
      { fulltexts: container.fulltexts, fileDerivatives: container.fileDerivatives },
      project.value.id,
      recordId
    );
    expect(loaded.exceedsLimits).toBe(true);
    expect(loaded.limitErrorCode).toBe('PDF_WRONG_FILE');

    container.sqlite.prepare('UPDATE files SET page_count = 12, size_bytes = ? WHERE id = ?').run(PRE_SEND_MAX_BYTES + 1024, attachedFile.id);
    container.fulltexts.insertFileCheck(project.value.id, {
      id: 'chk-mismatch',
      projectId: project.value.id,
      fileId: attachedFile.id,
      status: 'INVALID',
      reasonsJson: JSON.stringify(['TITLE_MISMATCH']),
      titleSimilarity: 0.1,
      matchedRule: 'TITLE_MISMATCH',
      settingsJson: '{}',
      settingsHash: 'sh',
      checkedAt: container.clock.nowIso(),
    });

    const flaggedPrep = await prepareOversizedPdf(container, project.value.id, { fileId: attachedFile.id });
    expect(flaggedPrep.ok).toBe(true);
    if (!flaggedPrep.ok) return;
    expect(flaggedPrep.value.status).toBe('WRONG_FILE');

    const derivedDir = path.join(tempDir, 'pdfs', project.value.id, 'derived');
    const overridePrep = await prepareOversizedPdf(container, project.value.id, {
      fileId: attachedFile.id,
      allowWrongFileOverride: true,
      optimizerFn: async (optIn) => {
        fs.mkdirSync(derivedDir, { recursive: true });
        const outPath = path.join(derivedDir, `${optIn.originalFileId}.150_Q80.pdf`);
        fs.writeFileSync(outPath, pdfBytes);
        return {
          status: 'PENDING_CONFIRMATION',
          method: 'NODE_IMAGE_DOWNSAMPLE',
          ladderRung: '150_Q80',
          derivedPath: outPath,
          derivedSha256: crypto.createHash('sha256').update(pdfBytes).digest('hex'),
          derivedSizeBytes: pdfBytes.byteLength,
          validation: {
            passed: true, pageCountEqual: true, fontsEqual: true, contentStreamsEqual: true,
            extractedTextEqual: true, underTargetBytes: true, originalPageCount: 12, derivedPageCount: 12,
            originalFontCount: 1, derivedFontCount: 1, originalContentSha256: 'abc', derivedContentSha256: 'abc', failureReason: null,
          },
          imageStats: { totalImages: 1, downsampledImages: 1, lineArtKeptLossless: 0, textTableFloored150Dpi: 0, skippedImages: 0, replacedImages: [] },
          toolVersions: { node: process.versions.node },
        };
      },
    });
    expect(overridePrep.ok).toBe(true);
    if (!overridePrep.ok) return;
    expect(overridePrep.value.status).toBe('PENDING_CONFIRMATION');
  });

  it('marks FLOOR_EXHAUSTED when uncompressible >50MiB PDF stays above 49MB and blocks model submission with PDF_LIMIT_EXCEEDED_AFTER_OPTIMIZATION', async () => {
    const project = createProject(container, { name: 'M5.33 Floor Exhausted' });
    expect(project.ok).toBe(true);
    if (!project.ok) return;
    const rec = createManualRecord(container, project.value.id, {
      title: 'Huge scanned PDF',
      year: '2025',
    });
    expect(rec.ok).toBe(true);
    if (!rec.ok || !rec.value.recordId) return;
    const recordId = rec.value.recordId;

    const smallPdf = await createSimpleTestPdf('Huge scanned PDF', 'Uncompressible content');
    const attached = await attachManualFullText(container, project.value.id, {
      recordId,
      fileName: 'huge.pdf',
      rawContent: Buffer.from(smallPdf),
    });
    expect(attached.ok).toBe(true);
    if (!attached.ok) return;
    const attachedFile = attached.value.file;

    container.sqlite.prepare('UPDATE files SET size_bytes = ? WHERE id = ?').run(PRE_SEND_MAX_BYTES + 2_000_000, attachedFile.id);
    const prep = await prepareOversizedPdf(container, project.value.id, {
      fileId: attachedFile.id,
      optimizerFn: async () => ({
        status: 'FLOOR_EXHAUSTED',
        method: 'NODE_IMAGE_DOWNSAMPLE',
        ladderRung: '120_Q70',
        derivedPath: null,
        derivedSha256: null,
        derivedSizeBytes: 50_500_000,
        validation: {
          passed: false, pageCountEqual: true, fontsEqual: true, contentStreamsEqual: true,
          extractedTextEqual: true, underTargetBytes: false, originalPageCount: 1, derivedPageCount: 1,
          originalFontCount: 1, derivedFontCount: 1, originalContentSha256: 'abc', derivedContentSha256: 'abc',
          failureReason: 'Derived PDF still exceeds 49,000,000 B at floor 120_Q70.',
        },
        imageStats: { totalImages: 1, downsampledImages: 1, lineArtKeptLossless: 0, textTableFloored150Dpi: 0, skippedImages: 0, replacedImages: [] },
        toolVersions: { node: process.versions.node },
      }),
    });
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;
    expect(prep.value.status).toBe('FLOOR_EXHAUSTED');

    const loaded = loadRecordPdfDocument(
      { fulltexts: container.fulltexts, fileDerivatives: container.fileDerivatives },
      project.value.id,
      recordId
    );
    expect(loaded.exceedsLimits).toBe(true);
    expect(loaded.limitErrorCode).toBe('PDF_LIMIT_EXCEEDED_AFTER_OPTIMIZATION');
  });

  it('handles NOT_FOUND, CONFLICT, FAILED_VALIDATION, and missing-on-disk error branches', async () => {
    expect(listOversizedFullTexts(container, 'missing-proj').ok).toBe(false);
    expect((await prepareOversizedPdf(container, 'missing-proj', { fileId: 'x' })).ok).toBe(false);
    expect(reviewDerivativeDecision(container, 'missing-proj', 'd', { action: 'CONFIRM' }).ok).toBe(false);

    const project = createProject(container, { name: 'M5.33 Error Branches' });
    if (!project.ok) throw new Error('project failed');
    const pid = project.value.id;

    expect((await prepareOversizedPdf(container, pid, { fileId: 'missing-file' })).ok).toBe(false);
    expect(reviewDerivativeDecision(container, pid, 'missing-deriv', { action: 'CONFIRM' }).ok).toBe(false);

    const rec = createManualRecord(container, pid, { title: 'Failed Val Paper', year: '2025' });
    if (!rec.ok || !rec.value.recordId) throw new Error('rec failed');
    const pdf = await createSimpleTestPdf('Failed Val Paper', 'Text');
    const attached = await attachManualFullText(container, pid, {
      recordId: rec.value.recordId,
      fileName: 'failval.pdf',
      rawContent: Buffer.from(pdf),
    });
    if (!attached.ok) throw new Error('attach failed');

    const failPrep = await prepareOversizedPdf(container, pid, {
      fileId: attached.value.file.id,
      optimizerFn: async () => ({
        status: 'FAILED_VALIDATION',
        method: 'NODE_IMAGE_DOWNSAMPLE',
        ladderRung: '200_Q85',
        derivedPath: null,
        derivedSha256: null,
        derivedSizeBytes: null,
        validation: {
          passed: false, pageCountEqual: false, fontsEqual: true, contentStreamsEqual: true,
          extractedTextEqual: true, underTargetBytes: true, originalPageCount: 2, derivedPageCount: 1,
          originalFontCount: 1, derivedFontCount: 1, originalContentSha256: 'a', derivedContentSha256: 'a',
          failureReason: 'Page count mismatch',
        },
        imageStats: { totalImages: 0, downsampledImages: 0, lineArtKeptLossless: 0, textTableFloored150Dpi: 0, skippedImages: 0, replacedImages: [] },
        toolVersions: { node: process.versions.node },
      }),
    });
    expect(failPrep.ok).toBe(true);
    if (!failPrep.ok) return;
    expect(failPrep.value.status).toBe('FAILED_VALIDATION');

    const conflictConfirm = reviewDerivativeDecision(container, pid, failPrep.value.id, { action: 'CONFIRM' });
    expect(conflictConfirm.ok).toBe(false);
    if (!conflictConfirm.ok) expect(conflictConfirm.code).toBe('CONFLICT');

    // Optimizer not configured -> CONFLICT
    const noOptPrep = await prepareOversizedPdf(
      { ...container, optimizeOversizedPdf: undefined },
      pid,
      { fileId: attached.value.file.id }
    );
    expect(noOptPrep.ok).toBe(false);

    // 0-page file with >50MiB -> PDF_EXTRACTION_FAILED in loadRecordPdfDocument
    container.textsDb.prepare('DELETE FROM file_texts WHERE file_id = ?').run(attached.value.file.id);
    container.sqlite.prepare('UPDATE files SET page_count = 0, size_bytes = ? WHERE id = ?').run(PRE_SEND_MAX_BYTES + 100, attached.value.file.id);
    const zeroPageLoad = loadRecordPdfDocument(
      { fulltexts: container.fulltexts, fileDerivatives: container.fileDerivatives },
      pid,
      rec.value.recordId
    );
    expect(zeroPageLoad.exceedsLimits).toBe(true);
    expect(zeroPageLoad.limitErrorCode).toBe('PDF_EXTRACTION_FAILED');

    // Deleted file -> NOT_FOUND in prepareOversizedPdf
    container.sqlite.prepare('UPDATE files SET deleted_at = ? WHERE id = ?').run(container.clock.nowIso(), attached.value.file.id);
    const deletedPrep = await prepareOversizedPdf(container, pid, { fileId: attached.value.file.id });
    expect(deletedPrep.ok).toBe(false);
  });
});
