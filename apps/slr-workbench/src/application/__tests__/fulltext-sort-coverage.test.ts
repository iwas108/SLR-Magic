import { describe, expect, it } from 'vitest';
import {
  ALL_FULLTEXT_QUEUE_FILTERS,
  compareQueueItems,
  computeFullTextFilterCounts,
  getFullTextFilterCount,
  matchesFullTextQueueFilter,
} from '../use-cases/fulltext-sort';
import type { FullTextQueueItemDto } from '../use-cases/fulltext-dto';

function makeItem(partial: { record?: Record<string, unknown>; retrieval?: Record<string, unknown>; [key: string]: unknown } = {}): FullTextQueueItemDto {
  return {
    record: {
      id: 'rec1',
      projectId: 'p1',
      title: 'Title A',
      authors: 'Author One',
      year: 2024,
      source: 'manual',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      ...partial.record,
    },
    retrieval: {
      recordId: 'rec1',
      status: 'RETRIEVED',
      notRetrievedReason: null,
      latestEvent: null,
      activeFile: null,
      hygiene: {
        totalChars: 1000,
        pageCount: 5,
        garbledRatio: 0,
        isShortText: false,
        hasMissingPages: false,
        isLowQuality: false,
        flags: [],
      },
      ...partial.retrieval,
    },
    needsV2: false,
    ...partial,
  } as unknown as FullTextQueueItemDto;
}

describe('compareQueueItems full coverage', () => {
  it('compares by title, year, retrievalStatus, checkStatus, pages, extractorVersion, and textQuality', () => {
    // 1. Title
    const aTitle = makeItem({ record: { id: 'r1', title: 'AAA' } });
    const bTitle = makeItem({ record: { id: 'r2', title: 'ZZZ' } });
    expect(compareQueueItems(aTitle, bTitle, 'title', 'asc')).toBeLessThan(0);
    expect(compareQueueItems(aTitle, bTitle, 'title', 'desc')).toBeGreaterThan(0);

    // 2. Year (including missing year)
    const aYear = makeItem({ record: { id: 'r1', title: 'T', year: null } });
    const bYear = makeItem({ record: { id: 'r2', title: 'T', year: 2020 } });
    expect(compareQueueItems(aYear, bYear, 'year', 'asc')).toBeLessThan(0);
    expect(compareQueueItems(aYear, bYear, 'year', 'desc')).toBeGreaterThan(0);

    // 3. RetrievalStatus
    const aRet = makeItem({ retrieval: { status: 'RETRIEVED' } });
    const bSought = makeItem({ retrieval: { status: 'SOUGHT' } });
    const cNotRet = makeItem({ retrieval: { status: 'NOT_RETRIEVED' } });
    expect(compareQueueItems(aRet, bSought, 'retrievalStatus', 'asc')).toBeLessThan(0);
    expect(compareQueueItems(bSought, cNotRet, 'retrievalStatus', 'asc')).toBeLessThan(0);

    // 4. CheckStatus (CONFIRM, OK, NEEDS_REVIEW, INVALID / REJECT, unknown)
    const cConfirm = makeItem({ fileDecision: { id: 'd1', projectId: 'p1', fileId: 'f1', action: 'CONFIRM', createdAt: '' } });
    const cOk = makeItem({ fileCheck: { id: 'c1', projectId: 'p1', fileId: 'f1', status: 'OK', checkedAt: '', byteSize: 100, isReadable: true } });
    const cReview = makeItem({ fileCheck: { id: 'c2', projectId: 'p1', fileId: 'f2', status: 'NEEDS_REVIEW', checkedAt: '', byteSize: 100, isReadable: true } });
    const cInvalid = makeItem({ fileCheck: { id: 'c3', projectId: 'p1', fileId: 'f3', status: 'INVALID', checkedAt: '', byteSize: 0, isReadable: false } });
    const cOther = makeItem({});
    expect(compareQueueItems(cConfirm, cOk, 'checkStatus', 'asc')).toBeLessThan(0);
    expect(compareQueueItems(cOk, cReview, 'checkStatus', 'asc')).toBeLessThan(0);
    expect(compareQueueItems(cReview, cInvalid, 'checkStatus', 'asc')).toBeLessThan(0);
    expect(compareQueueItems(cInvalid, cOther, 'checkStatus', 'asc')).toBeLessThan(0);

    // 5. Pages
    const p1 = makeItem({ extractedPageCount: 5 });
    const p2 = makeItem({ extractedPageCount: 15 });
    expect(compareQueueItems(p1, p2, 'pages', 'asc')).toBeLessThan(0);
    expect(compareQueueItems(p1, p2, 'pages', 'desc')).toBeGreaterThan(0);

    // 6. ExtractorVersion (needsV2, noText, v1, v2+, other)
    const evNeedsV2 = makeItem({ needsV2: true });
    const evNoText = makeItem({ retrieval: { status: 'RETRIEVED' }, extractorVersion: undefined, extractedPageCount: 0 });
    const evV1 = makeItem({ extractorVersion: 1 });
    const evV2 = makeItem({ extractorVersion: 2 });
    const evOther = makeItem({ retrieval: { status: 'SOUGHT' }, extractorVersion: undefined });
    expect(compareQueueItems(evNoText, evNeedsV2, 'extractorVersion', 'asc')).toBeLessThan(0);
    expect(compareQueueItems(evNeedsV2, evV1, 'extractorVersion', 'asc')).toBeLessThan(0);
    expect(compareQueueItems(evV1, evV2, 'extractorVersion', 'asc')).toBeLessThan(0);
    expect(compareQueueItems(evV2, evOther, 'extractorVersion', 'asc')).toBeLessThan(0);

    // 7. TextQuality (GARBLED_TEXT, SHORT_FULLTEXT, clean RETRIEVED with hygiene, other)
    const tqGarbled = makeItem({ retrieval: { status: 'RETRIEVED', hygiene: { flags: ['GARBLED_TEXT'] } } });
    const tqShort = makeItem({ retrieval: { status: 'RETRIEVED', hygiene: { flags: ['SHORT_FULLTEXT'] } } });
    const tqClean = makeItem({ retrieval: { status: 'RETRIEVED', hygiene: { flags: [] } } });
    const tqOther = makeItem({ retrieval: { status: 'SOUGHT', hygiene: null } });
    expect(compareQueueItems(tqGarbled, tqShort, 'textQuality', 'asc')).toBeLessThan(0);
    expect(compareQueueItems(tqShort, tqClean, 'textQuality', 'asc')).toBeLessThan(0);
    expect(compareQueueItems(tqClean, tqOther, 'textQuality', 'asc')).toBeLessThan(0);

    // 8. Fallback to record.id comparison when cmp === 0
    const item1 = makeItem({ record: { id: 'recA', title: 'Same' } });
    const item2 = makeItem({ record: { id: 'recB', title: 'Same' } });
    expect(compareQueueItems(item1, item2, 'title', 'asc')).toBeLessThan(0);
  });

  it('computes consistent filterCounts for hygiene warnings, rejected/replaced exclusions, and confirmed warnings', () => {
    const unconfirmedHygiene = makeItem({
      record: { id: 'r-hyg-1', title: 'Hyg 1' },
      fileCheck: { id: 'c1', projectId: 'p1', fileId: 'f1', status: 'OK' },
      retrieval: { status: 'RETRIEVED', hygiene: { needsHumanReview: true, flags: ['SHORT_FULLTEXT'] } },
    });
    const confirmedHygiene = makeItem({
      record: { id: 'r-hyg-2', title: 'Hyg 2' },
      fileCheck: { id: 'c2', projectId: 'p1', fileId: 'f2', status: 'OK' },
      retrieval: { status: 'RETRIEVED', hygiene: { needsHumanReview: true, flags: ['GARBLED_TEXT'] } },
      fileDecision: { id: 'd2', projectId: 'p1', fileId: 'f2', action: 'CONFIRM', createdAt: '' },
    });
    const rejectedInvalid = makeItem({
      record: { id: 'r-hyg-3', title: 'Hyg 3' },
      fileCheck: { id: 'c3', projectId: 'p1', fileId: 'f3', status: 'INVALID' },
      retrieval: { status: 'SOUGHT', hygiene: null },
      fileDecision: { id: 'd3', projectId: 'p1', fileId: 'f3', action: 'REJECT', createdAt: '' },
    });
    const replacedReview = makeItem({
      record: { id: 'r-hyg-4', title: 'Hyg 4' },
      fileCheck: { id: 'c4', projectId: 'p1', fileId: 'f4', status: 'NEEDS_REVIEW' },
      retrieval: { status: 'SOUGHT', hygiene: null },
      fileDecision: { id: 'd4', projectId: 'p1', fileId: 'f4', action: 'REPLACE', createdAt: '' },
    });
    const allItems = [unconfirmedHygiene, confirmedHygiene, rejectedInvalid, replacedReview];
    const records = allItems.map((i) => i.record);
    const counts = computeFullTextFilterCounts({
      allItems,
      soughtRecords: records,
      attachedRecords: records,
    });
    expect(counts.hygieneFlagged).toBe(1);
    expect(counts.confirmedWithWarnings).toBe(1);
    expect(counts.checkNeedsReview).toBe(0);
    expect(counts.checkInvalid).toBe(0);

    const context = {
      soughtIdSet: new Set(records.map((r) => r.id)),
      attachedIdSet: new Set(records.map((r) => r.id)),
    };
    for (const filter of ALL_FULLTEXT_QUEUE_FILTERS) {
      const matching = allItems.filter((item) => matchesFullTextQueueFilter(item, filter, context));
      expect(getFullTextFilterCount(counts, filter)).toBe(matching.length);
    }
  });
});
