import { describe, expect, it } from 'vitest';
import { parseRfc4180Csv } from '@/domain/identification/csv-parser';
import { enrichCanonicalRecord, extractFirstAuthorSurname, matchExactDuplicate } from '@/domain/identification/dedupe-record-ops';
import { findFuzzyDuplicateCandidates, resolveHumanDedupeDecision } from '@/domain/identification/fuzzy-dedupe';
import { computePrismaIdentification } from '@/domain/identification/prisma-accounting';
import { parseBibtex, parseRis } from '@/domain/identification/ris-bibtex-parser';
import { assessPrismaSCompleteness, renderPrismaSearchLogCsv } from '@/domain/identification/search-log-export';
import { derivePrismaColumn, type CanonicalRecord, type ImportBatch, type SearchEntry } from '@/domain/identification/types';

function makeRec(partial: Partial<CanonicalRecord> & { id: string; title: string; titleNorm: string }): CanonicalRecord {
  return {
    projectId: 'p1',
    canonicalIntoId: null,
    primaryStudyRecordId: null,
    abstract: '',
    authors: '',
    year: 2025,
    doi: null,
    doiNorm: null,
    authorKeywords: '',
    indexTerms: '',
    venue: '',
    documentType: 'Article',
    dbRecordId: null,
    citationCount: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  };
}

describe('Stage 4 Identification Domain Parsers, Accounting & Dedupe', () => {
  it('deduplicates RIS AB/N2 and AU/A1, strips BibTeX braces cleanly, and auto-detects TSV/semicolon CSVs', () => {
    const ris = [
      'TY  - JOUR',
      'TI  - Smart Digital Twin',
      'AB  - Primary abstract.',
      'N2  - Primary abstract.',
      'AU  - Smith, J.',
      'A1  - Smith, J.',
      'ER  -',
    ].join('\n');
    const parsedRis = parseRis(ris);
    expect(parsedRis).toHaveLength(1);
    expect(parsedRis[0]?.abstract).toBe('Primary abstract.');
    expect(parsedRis[0]?.authors).toBe('Smith, J.');

    const bib = `@article{k1, title={{Edge} \\{Twin\\} Systems}, author={Doe, Jane}, year={2025}}`;
    const parsedBib = parseBibtex(bib);
    expect(parsedBib).toHaveLength(1);
    expect(parsedBib[0]?.title).toBe('Edge {Twin} Systems');

    const tsv = parseRfc4180Csv('Title\tYear\n"Study A"\t2024\n');
    expect(tsv.headers).toEqual(['Title', 'Year']);
    expect(tsv.rows[0]?.Title).toBe('Study A');

    const semi = parseRfc4180Csv('Title;Year\nStudy B;2025\n');
    expect(semi.headers).toEqual(['Title', 'Year']);
    expect(semi.rows[0]?.Year).toBe('2025');
  });

  it('computes derivePrismaColumn, multi-batch hitsReportedTotal, database otherRemoved, and PRISMA-S completeness', () => {
    expect(derivePrismaColumn('MANUAL', 'Scopus')).toBe('OTHER_METHODS');
    expect(derivePrismaColumn('S1', 'Google Scholar')).toBe('OTHER_METHODS');
    expect(derivePrismaColumn('S1', 'Scopus')).toBe('DATABASES');

    const s1: SearchEntry = {
      id: 's1',
      projectId: 'p1',
      sourceDb: 'Scopus',
      searchArm: 'S1',
      prismaColumn: 'DATABASES',
      platformInterface: 'Elsevier Scopus',
      searchDate: '2026-01-01',
      searchString: 'TITLE(twin)',
      filters: '',
      hitsReported: 100,
      notes: '',
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const sZero: SearchEntry = { ...s1, id: 's2', platformInterface: '', hitsReported: 0 };
    expect(assessPrismaSCompleteness(s1).complete).toBe(true);
    expect(assessPrismaSCompleteness(sZero)).toEqual({ complete: false, missingFields: ['platformInterface'] });

    const b1: ImportBatch = {
      id: 'b1', projectId: 'p1', searchId: 's1', format: 'SCOPUS_CSV', fileName: 'p1.csv', fileSha256: 'h1',
      rowsInFile: 1, rowsInvalid: 1, rowsDupWithinFile: 0, rowsDupExisting: 0, rowsInserted: 0,
      automationRemovedCount: 0, automationRemovedReason: '', otherRemovedCount: 0, otherRemovedReason: '',
      isLegacy: false, notes: '', createdAt: '2026-01-01T00:00:00.000Z',
    };
    const b2: ImportBatch = { ...b1, id: 'b2', fileName: 'p2.csv', fileSha256: 'h2', rowsInvalid: 0 };
    const report = computePrismaIdentification({
      searches: [s1, sZero],
      batches: [b1, b2],
      records: [],
      recordSources: [{ id: 'rs1', projectId: 'p1', batchId: 'b1', sourceRowId: 'sr1', recordId: null, status: 'INVALID', matchedBy: null, createdAt: '2026-01-01T00:00:00.000Z' }],
    });
    expect(report.databases[0]?.hitsReportedTotal).toBe(100);
    expect(report.otherRemoved.databaseTotal).toBe(1);
    const csv = renderPrismaSearchLogCsv([s1, sZero], [b1, b2]);
    expect(csv).toContain('s2');
  });

  it('supports short-title author+year exact/fuzzy dedupe, richer canonical enrichment, MERGE_A_INTO_B and SPLIT', () => {
    expect(extractFirstAuthorSurname('Smith, John; Doe, Jane')).toBe('smith');
    expect(extractFirstAuthorSurname('')).toBe('');
    expect(matchExactDuplicate(
      { doiNorm: null, titleNorm: 'digital twin', year: 2025, authors: 'Smith, John' },
      { doiNorm: null, titleNorm: 'digital twin', year: 2025, authors: 'Smith, J.' }
    )).toBe('TITLE_YEAR');

    const a = makeRec({ id: 'rA', title: 'Digital Twin', titleNorm: 'digital twin', authors: 'Smith, J.', abstract: 'Short', citationCount: 2 });
    const b = makeRec({ id: 'rB', title: 'Digital Twin', titleNorm: 'digital twin', authors: 'Smith, John', abstract: 'Much longer and richer abstract text for study', citationCount: 5 });

    expect(findFuzzyDuplicateCandidates([a, b], [], 0.72)).toHaveLength(1);
    const enriched = enrichCanonicalRecord(a, { ...b }, '2026-01-02T00:00:00.000Z');
    expect(enriched.changed).toBe(true);
    expect(enriched.record.citationCount).toBe(5);

    const mergeRes = resolveHumanDedupeDecision({
      projectId: 'p1', recordA: a, recordB: b, action: 'MERGE_A_INTO_B', reason: 'Keep B', nowIso: '2026-01-02T00:00:00.000Z', decisionId: 'd1',
    });
    expect(mergeRes.ok).toBe(true);
    if (!mergeRes.ok) return;
    expect(mergeRes.value.updatedRecordA?.canonicalIntoId).toBe('rB');

    const splitRes = resolveHumanDedupeDecision({
      projectId: 'p1',
      recordA: mergeRes.value.updatedRecordA!,
      recordB: mergeRes.value.updatedRecordB ?? b,
      action: 'SPLIT',
      reason: 'Undo merge',
      nowIso: '2026-01-03T00:00:00.000Z',
      decisionId: 'd2',
    });
    expect(splitRes.ok).toBe(true);
    if (splitRes.ok) expect(splitRes.value.updatedRecordA?.canonicalIntoId).toBeNull();
  });
});
