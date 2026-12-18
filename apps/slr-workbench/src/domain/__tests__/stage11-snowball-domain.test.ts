import { describe, expect, it } from 'vitest';
import {
  extractOpenAlexReferencedIds,
  parseOpenAlexWork,
  parseOpenAlexWorksList,
  reconstructOpenAlexAbstract,
} from '../snowballing/openalex-parser';
import {
  buildSecondSourceBatchPlans,
  buildSecondSourcePreview,
  mergeMetadataForDoi,
} from '../snowballing/second-source-engine';
import {
  parseSemanticScholarEdges,
  parseSemanticScholarPaper,
} from '../snowballing/second-source-parsers';
import { evaluateSnowballBatch } from '../snowballing/snowball-engine';
import { MISSING_BENCHMARK_STUDIES } from '../snowballing/missing-benchmarks';

describe('Stage 11 snowballing domain hardening', () => {
  it('reconstructs OpenAlex abstracts and parses works with & without DOI', () => {
    expect(reconstructOpenAlexAbstract(null)).toBeNull();
    expect(reconstructOpenAlexAbstract({ bad: 'not-arr' })).toBeNull();
    expect(reconstructOpenAlexAbstract({ Edge: [0], twin: [1], bad: ['x'] })).toBe('Edge twin');

    expect(parseOpenAlexWork(null)).toBeNull();
    expect(parseOpenAlexWork({ title: '   ' })).toBeNull();
    const withDoi = parseOpenAlexWork({
      doi: 'https://doi.org/10.1000/OA1',
      title: 'OpenAlex Paper',
      publication_year: 2024,
      authorships: [{ author: { display_name: 'Alice' } }, null],
      primary_location: { source: { display_name: 'IEEE IoT' } },
      type: 'article',
      language: 'en',
      abstract_inverted_index: { Fast: [0], inference: [1] },
    });
    expect(withDoi?.doi).toBe('10.1000/oa1');
    expect(withDoi?.metadata.abstract).toBe('Fast inference');
    expect(withDoi?.metadata.authors).toBe('Alice');
    expect(withDoi?.metadata.venue).toBe('IEEE IoT');

    const noDoi = parseOpenAlexWork({ title: 'No DOI OA', publication_year: 2023 });
    expect(noDoi?.doi).toMatch(/^nodoi:/);
    expect(parseOpenAlexWorksList(null)).toEqual([]);
    expect(parseOpenAlexWorksList({})).toEqual([]);
    expect(parseOpenAlexWorksList({ results: [null, { title: 'One' }] })).toHaveLength(1);

    expect(extractOpenAlexReferencedIds(null)).toEqual({ openAlexId: null, referencedWorkIds: [] });
    expect(extractOpenAlexReferencedIds({})).toEqual({ openAlexId: null, referencedWorkIds: [] });
    expect(extractOpenAlexReferencedIds({
      id: 'https://openalex.org/W100',
      referenced_works: ['https://openalex.org/W1', '', 42],
    })).toEqual({ openAlexId: 'W100', referencedWorkIds: ['W1'] });
  });

  it('preserves non-DOI S2 citations in edges, merges OpenAlex metadata, excludes MISSING_METADATA, and gates Edge-DT benchmarks', () => {
    expect(parseSemanticScholarPaper({ title: 'Only Title' })).toBeNull();
    expect(parseSemanticScholarPaper({ title: 'Only Title', year: 2022 }, { allowNoDoi: true })?.doi).toBe('nodoi:onlytitle:2022');
    const s2NoDoi = parseSemanticScholarEdges({ data: [{ citedPaper: { title: 'Non DOI Paper', year: 2021 } }] }, 'BACKWARD');
    expect(s2NoDoi).toHaveLength(1);

    const mergedOa = mergeMetadataForDoi({
      doi: '10.1/oa',
      s2: null,
      openAlex: { title: 'OA Title', abstract: 'OA Abs', venue: 'OA Venue', language: 'en', crossrefType: 'article' },
      crossref: { title: 'CR Title', crossrefType: 'journal-article', language: 'en' },
      fallbackYear: 2020,
    });
    expect(mergedOa.metadataSource).toBe('OPENALEX');
    expect(mergedOa.title).toBe('OA Title');

    const preview = buildSecondSourcePreview({
      fetchRunId: 'r1', fetchDate: '2026-12-17', createdAt: '2026-12-17T00:00:00Z',
      seeds: [{ recordId: 's1', title: 'Seed', doi: '10.1/seed' }],
      seedsSkippedNoDoiCount: 0,
      rawEdges: [
        { doi: 'nodoi:oa:2024', seedRecordId: 's1', seedDoi: '10.1/seed', source: 'OPENALEX', direction: 'BACKWARD', fallbackYear: 2024 },
        { doi: '10.1/missing', seedRecordId: 's1', seedDoi: '10.1/seed', source: 'OPENCITATIONS', direction: 'FORWARD', fallbackYear: null },
      ],
      s2MetadataByDoi: new Map(),
      openAlexMetadataByDoi: new Map([['nodoi:oa:2024', { title: 'OA No DOI', year: 2024, crossrefType: 'journal-article', language: 'en' }]]),
      crossrefMetadataByDoi: new Map(),
      seedErrorsBySeedId: new Map(),
      existingProjectRecords: [],
      enableProtocol8Filter: false,
    });
    expect(preview.enableProtocol8Filter).toBe(false);
    expect(preview.perSeed[0]?.openAlexBackward).toBe(1);
    const plans = buildSecondSourceBatchPlans(preview);
    expect(plans).toHaveLength(1);
    expect(plans[0]?.source).toBe('OPENALEX');
    expect(plans[0]?.rows[0]?.doi).toBe('');

    const bench = MISSING_BENCHMARK_STUDIES[0]!;
    const evalOff = evaluateSnowballBatch({
      seedRecordId: 's1', direction: 'BACKWARD',
      citations: [{ title: bench.title, doi: bench.doi, year: bench.year, authors: bench.authors, rawRow: {} }],
      existingProjectRecords: [], existingSnowballLinks: [],
      enableEdgeDtMissingBenchmarks: false,
    });
    expect(evalOff.evaluatedRows[0]?.matchedBenchmarkKey).toBeNull();
  });

  it('handles null year/title in batch plan and non-array container-title in Crossref', async () => {
    const { parseCrossrefWork } = await import('../snowballing/second-source-parsers');
    expect(parseCrossrefWork({ DOI: '10.1/c', title: ['T'], 'container-title': 'str' })?.venue).toBeNull();

    const p2 = buildSecondSourcePreview({
      fetchRunId: 'r2', fetchDate: '2026-12-17', createdAt: '2026-12-17T00:00:00Z',
      seeds: [{ recordId: 's1', title: 'Seed', doi: '10.1/seed' }],
      seedsSkippedNoDoiCount: 0,
      rawEdges: [{ doi: '10.1/rev', seedRecordId: 's1', seedDoi: '10.1/seed', source: 'OPENCITATIONS', direction: 'BACKWARD', fallbackYear: null }],
      s2MetadataByDoi: new Map(),
      crossrefMetadataByDoi: new Map([['10.1/rev', { crossrefType: 'book', language: 'en' }]]),
      seedErrorsBySeedId: new Map(),
      existingProjectRecords: [],
      enableProtocol8Filter: true,
    });
    const plans2 = buildSecondSourceBatchPlans(p2);
    expect(plans2[0]?.removedAutomationRows[0]?.year).toBe('');
    expect(plans2[0]?.removedAutomationRows[0]?.title).toBe('');
  });
});
