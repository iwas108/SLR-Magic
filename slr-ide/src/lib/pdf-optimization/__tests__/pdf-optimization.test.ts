import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  classifyPdfImageObject,
  computeEffectivePdfLimits,
  computeOptimizationTargetBytes,
  computeResampledDimensions,
  evaluateOversizedWrongFileFlag,
  resolveRungTargetDpi,
  type DownsampleLadderRung,
} from '@/lib/pdf-optimization/pdf-optimization';
import { inspectPdfStructure } from '@/lib/pdf-optimization/pdf-structure-inspector';
import { runLosslessPdfPass } from '@/lib/pdf-optimization/pdf-image-optimizer';
import { validateDerivedPdf } from '@/lib/pdf-optimization/pdf-derivative-validator';
import { hasPdfMagicHeader } from '@/lib/services/pipeline/repo-stager';

describe('pdf-optimization domain rules', () => {
  it('computes effective limits with global defaults and optional per-project overrides', () => {
    const def = computeEffectivePdfLimits({});
    expect(def.maxSizeMb).toBe(50);
    expect(def.maxBytes).toBe(50 * 1024 * 1024);
    expect(def.maxPages).toBe(1000);
    expect(def.source).toBe('global');

    const globalCustom = computeEffectivePdfLimits({
      globalMaxSizeMb: '20',
      globalMaxPages: '400',
    });
    expect(globalCustom.maxSizeMb).toBe(20);
    expect(globalCustom.maxPages).toBe(400);
    expect(globalCustom.source).toBe('global');

    const projOverride = computeEffectivePdfLimits({
      globalMaxSizeMb: '50',
      globalMaxPages: '1000',
      projectMaxSizeMb: 12,
      projectMaxPages: null,
    });
    expect(projOverride.maxSizeMb).toBe(12);
    expect(projOverride.maxPages).toBe(1000);
    expect(projOverride.source).toBe('project_override');

    const fallbackInvalid = computeEffectivePdfLimits({
      globalMaxSizeMb: 'not-a-number',
      globalMaxPages: -5,
    });
    expect(fallbackInvalid.maxSizeMb).toBe(50);
    expect(fallbackInvalid.maxPages).toBe(1);
  });

  it('computes target bytes strictly below maxBytes', () => {
    const max50 = 50 * 1024 * 1024;
    const target50 = computeOptimizationTargetBytes(max50);
    expect(target50).toBeLessThan(max50);
    expect(target50).toBeGreaterThan(45 * 1024 * 1024);

    const max20 = 20 * 1024 * 1024;
    const target20 = computeOptimizationTargetBytes(max20);
    expect(target20).toBeLessThan(max20);
    expect(target20).toBeGreaterThan(18 * 1024 * 1024);
  });

  it('evaluates wrong-file and page-limit flags accurately', () => {
    const zero = evaluateOversizedWrongFileFlag({ pageCount: 0, maxPages: 1000 });
    expect(zero.flagged).toBe(true);
    expect(zero.hardBlocked).toBe(true);
    expect(zero.reasons).toContain('PDF_ZERO_PAGES');

    const overPages = evaluateOversizedWrongFileFlag({
      pageCount: 250,
      maxPages: 200,
      allowWrongFileOverride: true,
    });
    expect(overPages.flagged).toBe(true);
    expect(overPages.hardBlocked).toBe(true);
    expect(overPages.reasons).toContain('PDF_EXCEEDS_MAX_PAGES');

    const mismatch = evaluateOversizedWrongFileFlag({
      pageCount: 20,
      maxPages: 1000,
      fileCheckStatus: 'INVALID',
    });
    expect(mismatch.flagged).toBe(true);
    expect(mismatch.hardBlocked).toBe(false);

    const overridden = evaluateOversizedWrongFileFlag({
      pageCount: 20,
      maxPages: 1000,
      fileCheckStatus: 'INVALID',
      allowWrongFileOverride: true,
    });
    expect(overridden.flagged).toBe(false);
  });

  it('classifies PDF images, floors text/table rasters at 150 DPI, and resamples dimensions', () => {
    expect(
      classifyPdfImageObject({
        width: 120,
        height: 400,
        bitsPerComponent: 8,
        isImageMask: false,
        isIndexedColorSpace: false,
        sampledUniqueColors: 500,
        highContrastTransitionRatio: 0.05,
      })
    ).toBe('SKIP');

    expect(
      classifyPdfImageObject({
        width: 1000,
        height: 1000,
        bitsPerComponent: 1,
        isImageMask: false,
        isIndexedColorSpace: false,
        sampledUniqueColors: 2,
        highContrastTransitionRatio: 0.4,
      })
    ).toBe('LINE_ART');

    expect(
      classifyPdfImageObject({
        width: 1200,
        height: 800,
        bitsPerComponent: 8,
        isImageMask: false,
        isIndexedColorSpace: false,
        sampledUniqueColors: 200,
        highContrastTransitionRatio: 0.25,
      })
    ).toBe('TEXT_OR_TABLE_RASTER');

    const rung: DownsampleLadderRung = {
      id: '120_Q70',
      targetDpi: 120,
      jpegQuality: 70,
      textRasterMinDpi: 150,
    };
    expect(resolveRungTargetDpi('LINE_ART', rung)).toBeNull();
    expect(resolveRungTargetDpi('TEXT_OR_TABLE_RASTER', rung)).toBe(150);
    expect(resolveRungTargetDpi('PHOTO', rung)).toBe(120);

    const resized = computeResampledDimensions({
      pixelWidth: 2400,
      pixelHeight: 1600,
      effectiveDpi: 300,
      targetDpi: 150,
    });
    expect(resized.resized).toBe(true);
    expect(resized.width).toBe(1200);
    expect(resized.height).toBe(800);
  });
});

describe('hasPdfMagicHeader & structural derivative validation', () => {
  it('checks %PDF- magic bytes and validates lossless PDF derivatives', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-pdf-opt-test-'));
    try {
      const htmlPath = path.join(tmpDir, 'fake.pdf');
      fs.writeFileSync(htmlPath, '<!doctype html><html>Not a PDF</html>', 'utf8');
      expect(hasPdfMagicHeader(htmlPath)).toBe(false);

      const doc = await PDFDocument.create();
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const page = doc.addPage([600, 800]);
      page.drawText('Systematic Literature Review Proof Text', { x: 50, y: 720, size: 12, font });
      const origBytes = await doc.save();

      const origPath = path.join(tmpDir, 'orig.pdf');
      fs.writeFileSync(origPath, origBytes);
      expect(hasPdfMagicHeader(origPath)).toBe(true);

      const losslessBytes = await runLosslessPdfPass(origBytes);
      const derivedPath = path.join(tmpDir, 'derived.pdf');
      fs.writeFileSync(derivedPath, losslessBytes);

      const origStruct = await inspectPdfStructure(origBytes);
      const derivStruct = await inspectPdfStructure(losslessBytes);
      expect(origStruct.pageCount).toBe(1);
      expect(derivStruct.pageCount).toBe(1);
      expect(derivStruct.contentSha256).toBe(origStruct.contentSha256);

      const passVal = await validateDerivedPdf({
        originalPath: origPath,
        derivedPath,
        targetBytes: 5 * 1024 * 1024,
        maxPages: 1000,
        extractPagesFn: async () => ({
          extractionFailed: false,
          pages: [{ pageNumber: 1, textRaw: 'Systematic Literature Review Proof Text' }],
        }),
      });
      expect(passVal.passed).toBe(true);
      expect(passVal.pageCountEqual).toBe(true);
      expect(passVal.fontsEqual).toBe(true);
      expect(passVal.contentStreamsEqual).toBe(true);
      expect(passVal.extractedTextEqual).toBe(true);
      expect(passVal.underTargetBytes).toBe(true);

      const failTextVal = await validateDerivedPdf({
        originalPath: origPath,
        derivedPath,
        targetBytes: 5 * 1024 * 1024,
        maxPages: 1000,
        extractPagesFn: async (p) => ({
          extractionFailed: false,
          pages: [{ pageNumber: 1, textRaw: p === origPath ? 'Original text' : 'Altered text' }],
        }),
      });
      expect(failTextVal.passed).toBe(false);
      expect(failTextVal.extractedTextEqual).toBe(false);

      const failSizeVal = await validateDerivedPdf({
        originalPath: origPath,
        derivedPath,
        targetBytes: 10,
        maxPages: 1000,
        extractPagesFn: async () => ({
          extractionFailed: false,
          pages: [{ pageNumber: 1, textRaw: 'Systematic Literature Review Proof Text' }],
        }),
      });
      expect(failSizeVal.passed).toBe(false);
      expect(failSizeVal.underTargetBytes).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
