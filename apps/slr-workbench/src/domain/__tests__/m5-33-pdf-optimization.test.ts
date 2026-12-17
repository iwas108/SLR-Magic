import { describe, expect, it } from 'vitest';
import {
  classifyPdfImageObject,
  computeResampledDimensions,
  DOWNSAMPLE_LADDER,
  evaluateOversizedWrongFileFlag,
  OPTIMIZATION_TARGET_BYTES,
  PRE_SEND_MAX_BYTES,
  PRE_SEND_MAX_PAGES,
  resolveRungTargetDpi,
} from '@/domain/fulltext/pdf-optimization';
import { generateMethodsLogJson } from '@/domain/reporting/replication-bundle';

describe('M5.33 domain pdf-optimization', () => {
  it('exposes agreed byte, page, and ladder constants', () => {
    expect(PRE_SEND_MAX_BYTES).toBe(52_428_800);
    expect(PRE_SEND_MAX_PAGES).toBe(1000);
    expect(OPTIMIZATION_TARGET_BYTES).toBe(49_000_000);
    expect(DOWNSAMPLE_LADDER.map((r) => r.id)).toEqual([
      '200_Q85',
      '150_Q80',
      '150_Q75',
      '120_Q70',
    ]);
  });

  it('evaluates wrong-file flags across zero pages, >1000 pages, mismatch signals, and overrides', () => {
    expect(evaluateOversizedWrongFileFlag({ pageCount: 0 })).toEqual({
      flagged: true,
      hardBlocked: true,
      reasons: ['PDF_ZERO_PAGES'],
    });
    expect(evaluateOversizedWrongFileFlag({ pageCount: 1005 })).toEqual({
      flagged: true,
      hardBlocked: true,
      reasons: ['PDF_EXCEEDS_1000_PAGES'],
    });
    expect(
      evaluateOversizedWrongFileFlag({
        pageCount: 25,
        fileCheckStatus: 'INVALID',
        fileCheckReasons: ['TITLE_MISMATCH'],
        hasManualConfirm: false,
      })
    ).toEqual({
      flagged: true,
      hardBlocked: false,
      reasons: ['PDF_CHECK_FLAGGED_MISMATCH'],
    });
    expect(
      evaluateOversizedWrongFileFlag({
        pageCount: 25,
        fileCheckReasons: ['TOC_DETECTED'],
        allowWrongFileOverride: true,
      })
    ).toEqual({
      flagged: false,
      hardBlocked: false,
      reasons: ['PDF_CHECK_FLAGGED_MISMATCH'],
    });
    expect(
      evaluateOversizedWrongFileFlag({
        pageCount: 25,
        fileCheckReasons: ['WRONG_FILE'],
        hasManualConfirm: true,
      })
    ).toEqual({
      flagged: false,
      hardBlocked: false,
      reasons: [],
    });
  });

  it('classifies PDF images into SKIP, LINE_ART, TEXT_OR_TABLE_RASTER, and PHOTO', () => {
    expect(
      classifyPdfImageObject({
        width: 100,
        height: 400,
        bitsPerComponent: 8,
        isImageMask: false,
        isIndexedColorSpace: false,
        sampledUniqueColors: 200,
        highContrastTransitionRatio: 0.01,
      })
    ).toBe('SKIP');
    expect(
      classifyPdfImageObject({
        width: 400,
        height: 100,
        bitsPerComponent: 8,
        isImageMask: false,
        isIndexedColorSpace: false,
        sampledUniqueColors: 200,
        highContrastTransitionRatio: 0.01,
      })
    ).toBe('SKIP');
    expect(
      classifyPdfImageObject({
        width: 600,
        height: 600,
        bitsPerComponent: 8,
        isImageMask: true,
        isIndexedColorSpace: false,
        sampledUniqueColors: 200,
        highContrastTransitionRatio: 0.01,
      })
    ).toBe('SKIP');
    expect(
      classifyPdfImageObject({
        width: 600,
        height: 600,
        bitsPerComponent: 1,
        isImageMask: false,
        isIndexedColorSpace: false,
        sampledUniqueColors: 2,
        highContrastTransitionRatio: 0.25,
      })
    ).toBe('LINE_ART');
    expect(
      classifyPdfImageObject({
        width: 600,
        height: 600,
        bitsPerComponent: 8,
        isImageMask: false,
        isIndexedColorSpace: true,
        sampledUniqueColors: 120,
        highContrastTransitionRatio: 0.05,
      })
    ).toBe('LINE_ART');
    expect(
      classifyPdfImageObject({
        width: 600,
        height: 600,
        bitsPerComponent: 8,
        isImageMask: false,
        isIndexedColorSpace: false,
        sampledUniqueColors: 32,
        highContrastTransitionRatio: 0.05,
      })
    ).toBe('LINE_ART');
    expect(
      classifyPdfImageObject({
        width: 1200,
        height: 900,
        bitsPerComponent: 8,
        isImageMask: false,
        isIndexedColorSpace: false,
        sampledUniqueColors: 512,
        highContrastTransitionRatio: 0.22,
      })
    ).toBe('TEXT_OR_TABLE_RASTER');
    expect(
      classifyPdfImageObject({
        width: 1200,
        height: 900,
        bitsPerComponent: 8,
        isImageMask: false,
        isIndexedColorSpace: false,
        sampledUniqueColors: 2000,
        highContrastTransitionRatio: 0.04,
      })
    ).toBe('PHOTO');
  });

  it('resolves target DPI per image class and ladder rung (flooring text/table at 150 DPI)', () => {
    const floorRung = DOWNSAMPLE_LADDER[3]!; // 120_Q70
    expect(resolveRungTargetDpi('SKIP', floorRung)).toBeNull();
    expect(resolveRungTargetDpi('LINE_ART', floorRung)).toBeNull();
    expect(resolveRungTargetDpi('TEXT_OR_TABLE_RASTER', floorRung)).toBe(150);
    expect(resolveRungTargetDpi('PHOTO', floorRung)).toBe(120);
  });

  it('computes resampled dimensions only when effective DPI exceeds target DPI', () => {
    expect(
      computeResampledDimensions({
        pixelWidth: 800,
        pixelHeight: 600,
        effectiveDpi: 150,
        targetDpi: 200,
      })
    ).toEqual({
      width: 800,
      height: 600,
      targetEffectiveDpi: 150,
      resized: false,
    });
    expect(
      computeResampledDimensions({
        pixelWidth: 800,
        pixelHeight: 600,
        effectiveDpi: 0,
        targetDpi: 200,
      })
    ).toEqual({
      width: 800,
      height: 600,
      targetEffectiveDpi: 0,
      resized: false,
    });
    const down = computeResampledDimensions({
      pixelWidth: 2400,
      pixelHeight: 1800,
      effectiveDpi: 300,
      targetDpi: 150,
    });
    expect(down).toEqual({
      width: 1200,
      height: 900,
      targetEffectiveDpi: 150,
      resized: true,
    });
    const heightOnlyDown = computeResampledDimensions({
      pixelWidth: 1,
      pixelHeight: 2400,
      effectiveDpi: 300,
      targetDpi: 150,
    });
    expect(heightOnlyDown).toEqual({
      width: 1,
      height: 1200,
      targetEffectiveDpi: 300,
      resized: true,
    });
  });

  it('includes pdfOptimizations in methods_log.json when supplied', () => {
    const json = generateMethodsLogJson(
      [],
      [],
      [
        {
          derivativeId: 'd1',
          recordId: 'r1',
          originalFileId: 'f1',
          originalSha256: 'orig',
          derivedSha256: 'deriv',
          originalSizeBytes: 60_000_000,
          derivedSizeBytes: 25_000_000,
          pageCount: 12,
          method: 'NODE_IMAGE_DOWNSAMPLE',
          ladderRung: '200_Q85',
          status: 'CONFIRMED',
          toolVersions: { node: '22.0.0' },
          validation: { passed: true },
          confirmedBy: 'researcher',
          confirmedAt: '2026-11-16T00:00:00.000Z',
          usedInRunIds: ['run-1'],
          quoteVerificationSource: 'ORIGINAL_EXTRACTED_TEXT',
        },
      ]
    );
    const parsed = JSON.parse(json) as { pdfOptimizations?: Array<{ derivativeId: string }> };
    expect(parsed.pdfOptimizations).toHaveLength(1);
    expect(parsed.pdfOptimizations?.[0]?.derivativeId).toBe('d1');
  });
});
