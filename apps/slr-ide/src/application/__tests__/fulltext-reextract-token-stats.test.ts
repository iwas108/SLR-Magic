import { describe, expect, it } from 'vitest';
import {
  computeTextTokenStats,
  buildFileTokenReport,
} from '../use-cases/fulltext-reextract-types';
import {
  previewReextractFullTextsV2,
  reextractFullTextsV2,
  type FulltextReextractDeps,
} from '../use-cases/fulltext-reextract-use-cases';

describe('computeTextTokenStats and buildFileTokenReport', () => {
  it('computes token counts, hyphen de-wrapping, and long tokens correctly', () => {
    // Normal text with hyphenation across lines
    const pages = [
      { pageNumber: 1, textRaw: 'This is a de-\nwrapped word and simple text.' },
      { pageNumber: 2, textRaw: 'Here is a superlongpseudorandomtokenwhichismorethantwentyletters long.' },
    ];
    const stats = computeTextTokenStats(pages);
    expect(stats.wordTokenCount).toBeGreaterThan(0);
    expect(stats.longTokenCount).toBe(1);

    // Empty text / no tokens
    const emptyStats = computeTextTokenStats([{ textRaw: '   \n   ' }, { textRaw: '' }]);
    expect(emptyStats.wordTokenCount).toBe(0);
    expect(emptyStats.longTokenCount).toBe(0);
  });

  it('builds file token report and detects outliers for token drop and long tokens', () => {
    const v1Pages = [
      {
        pageNumber: 1,
        textRaw: 'word '.repeat(100),
      },
    ];

    // v2 with >5% drop in tokens
    const v2PagesDrop = [
      {
        pageNumber: 1,
        textRaw: 'word '.repeat(80),
      },
    ];
    const reportDrop = buildFileTokenReport('f1', 'test.pdf', v1Pages, v2PagesDrop);
    expect(reportDrop.isOutlier).toBe(true);
    expect(reportDrop.outlierReasons).toContain('fewer_tokens_gt_5pct');

    // v2 with >3 long tokens
    const longToken = 'abcdefghijklmnopqrstuvwxyz123';
    const v2PagesLong = [
      {
        pageNumber: 1,
        textRaw: `${'word '.repeat(100)} ${longToken} ${longToken} ${longToken} ${longToken}`,
      },
    ];
    const reportLong = buildFileTokenReport('f2', 'test2.pdf', v1Pages, v2PagesLong);
    expect(reportLong.isOutlier).toBe(true);
    expect(reportLong.outlierReasons).toContain('long_tokens_gt_3');

    // Normal non-outlier report
    const v2PagesNormal = [
      {
        pageNumber: 1,
        textRaw: 'word '.repeat(100),
      },
    ];
    const reportNormal = buildFileTokenReport('f3', 'test3.pdf', v1Pages, v2PagesNormal);
    expect(reportNormal.isOutlier).toBe(false);
    expect(reportNormal.outlierReasons).toHaveLength(0);
  });

  it('covers reextract use-case branches: missing listFileIdsWithV2Text, no extractPdfPages, and cancel', async () => {
    const mockDeps = {
      fulltexts: {
        listFiles: () => [
          { id: 'f1', recordId: 'r1', fileName: 'test1.pdf', relativePath: 'pdfs/test1.pdf' },
          { id: 'f2', recordId: 'r2', fileName: 'test2.pdf', relativePath: 'pdfs/test2.pdf' },
        ],
        listFileTextsByFile: () => [],
      },
    } as unknown as FulltextReextractDeps;

    const preview = await previewReextractFullTextsV2(mockDeps, 'p1');
    expect(preview.ok).toBe(true);
    if (preview.ok) {
      expect(preview.value.totalAttachedFiles).toBe(2);
      expect(preview.value.filesNeedingV2).toBe(2);
    }

    // reextract without extractPdfPages
    let progressCalls = 0;
    const res = await reextractFullTextsV2(mockDeps, 'p1', {
      offset: 0,
      limit: 1,
      onProgress: () => {
        progressCalls += 1;
      },
      shouldCancel: () => false,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.failedCount).toBe(1);
      expect(res.value.failures[0]?.reason).toBe('extraction error');
    }
    expect(progressCalls).toBe(1);

    // Cancelled reextract
    const resCancel = await reextractFullTextsV2(mockDeps, 'p1', {
      shouldCancel: () => true,
    });
    expect(resCancel.ok).toBe(true);
    if (resCancel.ok) {
      expect(resCancel.value.reextractedCount).toBe(0);
      expect(resCancel.value.failedCount).toBe(0);
      expect(resCancel.value.skippedCount).toBe(0);
    }
  });
});
