import { describe, expect, it } from 'vitest';
import { enrichCanonicalRecord } from '../identification/dedupe-engine';
import {
  computeTitleSimilarity,
  findFuzzyDuplicateCandidates,
  resolveHumanDedupeDecision,
} from '../identification/fuzzy-dedupe';
import {
  computePrismaIdentification,
  resolveRootCanonicalId,
} from '../identification/prisma-accounting';
import { renderPrismaSearchLogCsv } from '../identification/search-log-export';
import type { CanonicalRecord } from '../identification/types';

describe('Fuzzy deduplication, human resolution, and PRISMA edge cases', () => {
  it('computes fuzzy title similarity, detects candidates, and resolves human merge/split/keep-separate', () => {
    expect(computeTitleSimilarity('', 'abc')).toBe(0);
    expect(computeTitleSimilarity('a', 'b')).toBe(0);
    expect(computeTitleSimilarity('identical', 'identical')).toBe(1);
    expect(computeTitleSimilarity('abababab', 'abababac')).toBeGreaterThan(0.5);

    const nowIso = '2026-10-17T00:00:00.000Z';
    const recA: CanonicalRecord = {
      id: 'rec-a',
      projectId: 'proj-1',
      canonicalIntoId: null,
      title: 'Real-Time Digital Twin for Edge Battery Management Systems',
      titleNorm: 'realtimedigitaltwinforedgebatterymanagementsystems',
      abstract: '',
      authors: 'Author A',
      year: 2024,
      doi: null,
      doiNorm: null,
      authorKeywords: '',
      indexTerms: '',
      venue: '',
      documentType: '',
      dbRecordId: null,
      citationCount: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const recB: CanonicalRecord = {
      ...recA,
      id: 'rec-b',
      title: 'Real-Time Digital Twin for Edge Battery Management System',
      titleNorm: 'realtimedigitaltwinforedgebatterymanagementsystem',
      abstract: 'Has abstract',
    };
    const recDiffYear: CanonicalRecord = { ...recB, id: 'rec-yr', year: 2020 };
    const recDiffDoi: CanonicalRecord = {
      ...recB,
      id: 'rec-diff-doi',
      doi: '10.1000/b',
      doiNorm: '10.1000/b',
    };
    const recShort: CanonicalRecord = {
      ...recA,
      id: 'rec-short',
      titleNorm: 'veryshort',
    };
    const recLenMismatch: CanonicalRecord = {
      ...recA,
      id: 'rec-len-mismatch',
      titleNorm: 'twentycharactersexact',
    };

    const candidates = findFuzzyDuplicateCandidates(
      [
        { ...recA, doi: '10.1000/a', doiNorm: '10.1000/a' },
        recB,
        recDiffYear,
        { ...recDiffDoi, year: 2015 },
        recLenMismatch,
        recShort,
      ],
      []
    );
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.recordAId).toBe('rec-a');
    expect(candidates[0]!.recordBId).toBe('rec-b');

    expect(
      findFuzzyDuplicateCandidates(
        [{ ...recA, doi: '10.1000/a', doiNorm: '10.1000/a' }, recDiffDoi],
        []
      )
    ).toHaveLength(0);

    const candidatesAfterDecision = findFuzzyDuplicateCandidates(
      [recA, recB],
      [
        {
          id: 'dec-1',
          projectId: 'proj-1',
          recordAId: 'rec-b',
          recordBId: 'rec-a',
          similarityScore: 0.98,
          action: 'KEEP_SEPARATE',
          actor: 'HUMAN',
          reason: 'Separate conference vs journal reports',
          createdAt: nowIso,
        },
      ]
    );
    expect(candidatesAfterDecision).toHaveLength(0);

    const baseDec = {
      projectId: 'proj-1',
      recordA: recA,
      recordB: recB,
      action: 'KEEP_SEPARATE' as const,
      reason: 'ok',
      nowIso,
      decisionId: 'd1',
    };
    expect(
      resolveHumanDedupeDecision({ ...baseDec, projectId: 'wrong' }).ok
    ).toBe(false);
    expect(resolveHumanDedupeDecision({ ...baseDec, recordB: recA }).ok).toBe(
      false
    );
    expect(resolveHumanDedupeDecision({ ...baseDec, reason: '   ' }).ok).toBe(
      false
    );
    expect(
      resolveHumanDedupeDecision({
        ...baseDec,
        recordA: { ...recA, canonicalIntoId: 'other' },
        action: 'MERGE_B_INTO_A',
      }).ok
    ).toBe(false);
    expect(
      resolveHumanDedupeDecision({
        ...baseDec,
        recordA: { ...recA, doiNorm: '10.1000/a' },
        recordB: recDiffDoi,
        action: 'MERGE_B_INTO_A',
      }).ok
    ).toBe(false);

    const mergeRes = resolveHumanDedupeDecision({
      ...baseDec,
      action: 'MERGE_B_INTO_A',
      reason: 'Typo in singular/plural title',
      decisionId: 'd-merge',
    });
    expect(mergeRes.ok).toBe(true);
    if (!mergeRes.ok) return;
    expect(mergeRes.value.updatedRecordA?.abstract).toBe('Has abstract');
    expect(mergeRes.value.updatedRecordB?.canonicalIntoId).toBe('rec-a');

    const mergeNoEnrich = resolveHumanDedupeDecision({
      ...baseDec,
      recordA: { ...recA, abstract: 'Already has abstract' },
      action: 'MERGE_B_INTO_A',
      decisionId: 'd-merge-2',
    });
    expect(mergeNoEnrich.ok && mergeNoEnrich.value.updatedRecordA).toBeNull();

    expect(
      resolveHumanDedupeDecision({ ...baseDec, action: 'SPLIT' }).ok
    ).toBe(false);

    const splitRes = resolveHumanDedupeDecision({
      ...baseDec,
      recordB: mergeRes.value.updatedRecordB!,
      action: 'SPLIT',
      reason: 'Reversed merge after checking PDFs',
      decisionId: 'd-split',
    });
    expect(splitRes.ok).toBe(true);
    if (!splitRes.ok) return;
    expect(splitRes.value.updatedRecordB?.canonicalIntoId).toBeNull();

    expect(resolveHumanDedupeDecision(baseDec).ok).toBe(true);

    const recordMap = new Map<string, CanonicalRecord>([
      ['rec-a', recA],
      ['rec-b', mergeRes.value.updatedRecordB!],
      ['cycle-1', { ...recA, id: 'cycle-1', canonicalIntoId: 'cycle-2' }],
      ['cycle-2', { ...recA, id: 'cycle-2', canonicalIntoId: 'cycle-1' }],
    ]);
    expect(resolveRootCanonicalId('rec-b', recordMap)).toBe('rec-a');
    expect(resolveRootCanonicalId('cycle-1', recordMap)).toBe('cycle-1');

    const sOther = {
      id: 's-other',
      projectId: 'proj-1',
      sourceDb: 'Citation chasing' as const,
      searchArm: 'BACKWARD_CITATION' as const,
      prismaColumn: 'OTHER_METHODS' as const,
      platformInterface: '',
      searchDate: '2026-10-17',
      searchString: '',
      filters: '',
      hitsReported: null,
      notes: 'Fallback search note',
      createdAt: nowIso,
    };
    const makeBatch = (id: string, searchId: string, isLegacy: boolean) => ({
      id,
      projectId: 'proj-1',
      searchId,
      format: 'GENERIC_CSV' as const,
      fileName: 'f.csv',
      fileSha256: 'h',
      rowsInFile: 2,
      rowsInvalid: 0,
      rowsDupWithinFile: 0,
      rowsDupExisting: 0,
      rowsInserted: 2,
      automationRemovedCount: 0,
      automationRemovedReason: '',
      otherRemovedCount: 0,
      otherRemovedReason: '',
      isLegacy,
      notes: '',
      createdAt: nowIso,
    });
    const makeRs = (
      id: string,
      batchId: string,
      recordId: string,
      status: 'PRIMARY' | 'DUP_WITHIN_FILE' | 'DUP_EXISTING',
      matchedBy: 'DOI' | null = null
    ) => ({
      id,
      projectId: 'proj-1',
      batchId,
      sourceRowId: `sr-${id}`,
      recordId,
      status,
      matchedBy,
      createdAt: nowIso,
    });

    const prismaAfterMerge = computePrismaIdentification({
      searches: [sOther],
      batches: [
        makeBatch('b1', 'missing-search', true),
        makeBatch('b2', 'missing-search', false),
        makeBatch('b3', 's-other', false),
        makeBatch('b4', 's-other', false),
      ],
      records: [recA, mergeRes.value.updatedRecordB!, { ...recA, id: 'rec-orphan' }],
      recordSources: [
        makeRs('rs1', 'b1', 'rec-a', 'PRIMARY'),
        makeRs('rs2', 'b1', 'rec-b', 'PRIMARY'),
        makeRs('rs3', 'b1', 'non-existent', 'DUP_WITHIN_FILE'),
        makeRs('rs4', 'b1', 'rec-a', 'DUP_EXISTING', null),
        makeRs('rs5', 'non-existent-batch', 'rec-a', 'DUP_EXISTING', 'DOI'),
        makeRs('rs6', 'b3', 'rec-a', 'DUP_WITHIN_FILE', 'DOI'),
        makeRs('rs7', 'b3', 'rec-a', 'DUP_EXISTING', 'DOI'),
      ],
    });
    expect(prismaAfterMerge.duplicatesRemoved.postImportMerged).toBe(1);
    expect(prismaAfterMerge.duplicatesRemoved.dupWithinFile).toBe(2);
    expect(prismaAfterMerge.duplicatesRemoved.dupExisting).toBe(3);
    expect(prismaAfterMerge.hasLegacyBatches).toBe(true);
    expect(prismaAfterMerge.databaseOverlap['Unknown']).toBe(1);

    const fallbackCsv = renderPrismaSearchLogCsv(
      [sOther],
      [makeBatch('b1', 'missing-search', true), makeBatch('b3', 's-other', false)]
    );
    expect(fallbackCsv).toContain('Fallback search note');

    const incomingFields = {
      abstract: 'Has abstract',
      authors: 'Author A',
      year: 2024,
      doi: null,
      doiNorm: null,
      authorKeywords: '',
      indexTerms: '',
      venue: '',
      documentType: '',
      dbRecordId: null,
      citationCount: null,
    };
    expect(
      enrichCanonicalRecord({ ...recB, year: null }, incomingFields, nowIso)
        .changed
    ).toBe(true);
    expect(enrichCanonicalRecord(recB, incomingFields, nowIso).changed).toBe(
      false
    );
  });
});
