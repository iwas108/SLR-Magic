import { describe, expect, it } from 'vitest';
import {
  buildSecondSourceBatchPlans,
  buildSecondSourcePreview,
  mergeMetadataForDoi,
} from '../snowballing/second-source-engine';
import {
  classifyProtocol8DocumentType,
  classifyProtocol8Language,
  evaluateProtocol8Filter,
  formatProtocol8AutomationReason,
} from '../snowballing/second-source-filter';
import {
  extractDoiFromOpenCitationsField,
  parseCrossrefWork,
  parseOpenCitationsEdges,
  parseSemanticScholarEdges,
  parseSemanticScholarPaper,
  stripJatsXml,
} from '../snowballing/second-source-parsers';
import type { ProjectRecordMatchCandidate } from '../snowballing/snowball-matcher';

describe('second-source parsers, filters, merge, preview & batch plan', () => {
  it('parses OpenCitations DOI fields and edge arrays for both directions', () => {
    expect(extractDoiFromOpenCitationsField(null)).toBeNull();
    expect(extractDoiFromOpenCitationsField('omid:br/123 doi:10.1000/XYZ123 openalex:W1')).toBe('10.1000/xyz123');
    expect(extractDoiFromOpenCitationsField('https://doi.org/10.5555/DIRECT')).toBe('10.5555/direct');
    expect(extractDoiFromOpenCitationsField('omid:br/999')).toBeNull();

    expect(parseOpenCitationsEdges('not-array', 'BACKWARD')).toEqual([]);
    const rows = [
      null,
      { cited: 'doi:10.1000/A', citing: 'doi:10.1000/SEED', creation: '2021-05-01' },
      { cited: 'omid:br/1', citing: 42 },
      { cited: 'doi:10.1000/B', citing: 'doi:10.1000/SEED' },
    ];
    expect(parseOpenCitationsEdges(rows, 'BACKWARD')).toEqual([
      { doi: '10.1000/a', year: 2021 },
      { doi: '10.1000/b', year: null },
    ]);
    expect(parseOpenCitationsEdges(rows, 'FORWARD')).toEqual([
      { doi: '10.1000/seed', year: 2021 },
      { doi: '10.1000/seed', year: null },
    ]);
  });

  it('parses Semantic Scholar papers and citation edges', () => {
    expect(parseSemanticScholarPaper(null)).toBeNull();
    expect(parseSemanticScholarPaper({ title: 'No DOI' })).toBeNull();
    expect(
      parseSemanticScholarPaper({
        externalIds: { doi: '10.1000/S2' },
        title: '  Edge Study  ',
        authors: [null, { name: ' Ada Lovelace ' }, { name: '' }],
        year: '2022',
        venue: ' IEEE Access ',
        abstract: ' Abstract text ',
        publicationTypes: ['JournalArticle', 123],
      })
    ).toEqual({
      doi: '10.1000/s2',
      title: 'Edge Study',
      authors: 'Ada Lovelace',
      year: 2022,
      venue: 'IEEE Access',
      abstract: 'Abstract text',
      s2PublicationTypes: ['JournalArticle'],
    });
    expect(parseSemanticScholarPaper({ externalIds: { DOI: '10.1000/S2_EMPTY' }, title: '   ', authors: [] })?.title).toBeNull();
    expect(parseSemanticScholarEdges(null, 'BACKWARD')).toEqual([]);
    expect(parseSemanticScholarEdges({ data: 'bad' }, 'BACKWARD')).toEqual([]);
    const s2Payload = {
      data: [
        null,
        { citedPaper: { externalIds: { DOI: '10.1000/C1' }, title: 'Cited', year: 2020 } },
        { citingPaper: { externalIds: { DOI: '10.1000/F1' }, title: 'Citing', publicationTypes: null } },
      ],
    };
    expect(parseSemanticScholarEdges(s2Payload, 'BACKWARD').map((x) => x.doi)).toEqual(['10.1000/c1']);
    expect(parseSemanticScholarEdges(s2Payload, 'FORWARD').map((x) => x.doi)).toEqual(['10.1000/f1']);
  });

  it('parses Crossref works and strips JATS XML abstracts', () => {
    expect(stripJatsXml('<jats:p>Hello <jats:italic>world</jats:italic></jats:p>')).toBe('Hello world');
    expect(parseCrossrefWork(null)).toBeNull();
    expect(parseCrossrefWork({ message: { title: ['No DOI'] } })).toBeNull();
    expect(
      parseCrossrefWork({
        message: {
          DOI: '10.1000/CR1',
          title: ['  Crossref Title  '],
          'container-title': [' Journal of Systems '],
          author: [null, { family: 'Doe', given: 'Jane' }, { family: 'Single' }, { name: 'Consortium' }, {}],
          'published-online': undefined,
          issued: { 'date-parts': [[2023]] },
          abstract: '<jats:p>Stripped abstract.</jats:p>',
          type: 'journal-article',
          language: 'en',
        },
      })
    ).toEqual({
      doi: '10.1000/cr1',
      title: 'Crossref Title',
      authors: 'Doe, Jane; Single; Consortium',
      year: 2023,
      venue: 'Journal of Systems',
      abstract: 'Stripped abstract.',
      crossrefType: 'journal-article',
      language: 'en',
    });
    expect(parseCrossrefWork({ DOI: '10.1000/CR2', author: [], title: [], 'container-title': [], issued: { 'date-parts': [['bad']] } })?.year).toBeNull();
  });

  it('evaluates Protocol §8 document-type and language filters and reasons', () => {
    expect(classifyProtocol8DocumentType({ s2PublicationTypes: ['Review'] })).toMatchObject({ status: 'INELIGIBLE', normalizedType: 'review' });
    expect(classifyProtocol8DocumentType({ s2PublicationTypes: ['Conference'] })).toMatchObject({ status: 'ELIGIBLE', normalizedType: 'Conference paper' });
    expect(classifyProtocol8DocumentType({ s2PublicationTypes: ['JournalArticle'] })).toMatchObject({ status: 'ELIGIBLE', normalizedType: 'Article' });
    expect(classifyProtocol8DocumentType({ crossrefType: 'journal-article' })).toMatchObject({ status: 'ELIGIBLE', normalizedType: 'Article' });
    expect(classifyProtocol8DocumentType({ crossrefType: 'proceedings-article' })).toMatchObject({ status: 'ELIGIBLE', normalizedType: 'Conference paper' });
    expect(classifyProtocol8DocumentType({ crossrefType: 'book-chapter' })).toMatchObject({ status: 'INELIGIBLE', normalizedType: 'book-chapter' });
    expect(classifyProtocol8DocumentType({})).toEqual({ status: 'UNKNOWN', normalizedType: '', reason: null });

    expect(classifyProtocol8Language({ language: 'en-US' }).status).toBe('ELIGIBLE');
    expect(classifyProtocol8Language({ language: 'de' }).status).toBe('INELIGIBLE');
    expect(classifyProtocol8Language({ title: 'Исследование метода оптимизации' }).status).toBe('INELIGIBLE');
    expect(classifyProtocol8Language({ title: 'Edge offloading benchmark' }).status).toBe('ELIGIBLE');
    expect(classifyProtocol8Language({ title: '12345' }).status).toBe('ELIGIBLE');

    expect(formatProtocol8AutomationReason(2, 1)).toContain('document type and non-English');
    expect(formatProtocol8AutomationReason(2, 0)).toContain('ineligible document type');
    expect(formatProtocol8AutomationReason(0, 1)).toContain('non-English language');
    expect(formatProtocol8AutomationReason(0, 0)).toBe('');

    const langFail = evaluateProtocol8Filter({
      doi: '10.1/fr', title: 'Étude française', authors: null, year: 2024, venue: null,
      abstract: null, documentType: '', crossrefType: 'journal-article', s2PublicationTypes: [], language: 'fr', metadataSource: 'CROSSREF',
    });
    expect(langFail.removalKind).toBe('LANGUAGE');
  });

  it('merges S2 with Crossref fallback, builds accurate preview counts and batch plans', () => {
    const mergedS2 = mergeMetadataForDoi({
      doi: '10.1/a',
      s2: { title: 'S2 Title', abstract: null, s2PublicationTypes: ['JournalArticle'] },
      crossref: { title: 'CR Title', authors: 'Auth', abstract: 'CR Abs', year: 2021, venue: 'V', crossrefType: 'journal-article', language: 'en' },
      fallbackYear: 2020,
    });
    expect(mergedS2.metadataSource).toBe('SEMANTIC_SCHOLAR');
    expect(mergedS2.abstract).toBe('CR Abs');
    expect(mergeMetadataForDoi({ doi: '10.1/none', s2: null, crossref: null, fallbackYear: null }).metadataSource).toBe('NONE');

    const seeds = [{ recordId: 'seed1', title: 'Seed One', doi: '10.1/seed1' }];
    const existing: ProjectRecordMatchCandidate[] = [
      { id: 'seed1', title: 'Seed One', year: 2020, authors: 'A', doi: '10.1/seed1' },
      { id: 'rec-dup', title: 'Existing Paper', year: 2019, authors: 'B', doi: '10.1/dup' },
    ];
    const preview = buildSecondSourcePreview({
      fetchRunId: 'run1',
      fetchDate: '2026-11-27',
      createdAt: '2026-11-27T10:00:00Z',
      seeds,
      seedsSkippedNoDoiCount: 1,
      rawEdges: [
        { doi: '10.1/seed1', seedRecordId: 'seed1', seedDoi: '10.1/seed1', source: 'OPENCITATIONS', direction: 'BACKWARD', fallbackYear: 2020 },
        { doi: '10.1/new1', seedRecordId: 'seed1', seedDoi: '10.1/seed1', source: 'OPENCITATIONS', direction: 'BACKWARD', fallbackYear: 2021 },
        { doi: '10.1/new1', seedRecordId: 'seed1', seedDoi: '10.1/seed1', source: 'OPENCITATIONS', direction: 'BACKWARD', fallbackYear: 2021 },
        { doi: '10.1/new1', seedRecordId: 'seed1', seedDoi: '10.1/seed1', source: 'SEMANTIC_SCHOLAR', direction: 'BACKWARD', fallbackYear: 2021 },
        { doi: '10.1/new2', seedRecordId: 'seed1', seedDoi: '10.1/seed1', source: 'SEMANTIC_SCHOLAR', direction: 'FORWARD', fallbackYear: 2022 },
        { doi: '10.1/dup', seedRecordId: 'seed1', seedDoi: '10.1/seed1', source: 'OPENCITATIONS', direction: 'FORWARD', fallbackYear: 2019 },
        { doi: '10.1/review', seedRecordId: 'seed1', seedDoi: '10.1/seed1', source: 'OPENCITATIONS', direction: 'BACKWARD', fallbackYear: 2022 },
        { doi: '10.1/lang', seedRecordId: 'seed1', seedDoi: '10.1/seed1', source: 'OPENCITATIONS', direction: 'BACKWARD', fallbackYear: 2022 },
        { doi: '10.1/miss', seedRecordId: 'seed1', seedDoi: '10.1/seed1', source: 'SEMANTIC_SCHOLAR', direction: 'FORWARD', fallbackYear: null },
      ],
      s2MetadataByDoi: new Map([
        ['10.1/new1', { doi: '10.1/new1', title: 'New One', authors: 'A', year: 2021, venue: 'J1', abstract: 'Abs 1', s2PublicationTypes: ['JournalArticle'] }],
        ['10.1/review', { doi: '10.1/review', title: 'Survey', s2PublicationTypes: ['Review'] }],
      ]),
      crossrefMetadataByDoi: new Map([
        ['10.1/new2', { doi: '10.1/new2', title: 'New Two', authors: null, year: 2022, venue: null, abstract: null, crossrefType: 'proceedings-article', language: 'en' }],
        ['10.1/dup', { doi: '10.1/dup', title: 'Existing Paper', year: 2019, crossrefType: 'journal-article', language: 'en' }],
        ['10.1/lang', { doi: '10.1/lang', title: 'German Paper', crossrefType: 'journal-article', language: 'de' }],
      ]),
      seedErrorsBySeedId: new Map(),
      existingProjectRecords: existing,
    });

    expect(preview.totalUniqueDois).toBe(7);
    expect(preview.selfCitationsCount).toBe(1);
    expect(preview.newDoisCount).toBe(2);
    expect(preview.alreadyPresentCount).toBe(1);
    expect(preview.filteredDocTypeCount).toBe(1);
    expect(preview.filteredLanguageCount).toBe(1);
    expect(preview.missingMetadataCount).toBe(1);
    expect(preview.missingAbstractCount).toBe(2);
    expect(preview.perSeed[0]?.errors).toEqual([]);

    const plans = buildSecondSourceBatchPlans(preview);
    expect(plans.map((p) => `${p.source}:${p.direction}`)).toEqual([
      'OPENCITATIONS:BACKWARD',
      'OPENCITATIONS:FORWARD',
      'SEMANTIC_SCHOLAR:BACKWARD',
      'SEMANTIC_SCHOLAR:FORWARD',
    ]);
    const ocBack = plans[0]!;
    expect(ocBack.hitsReported).toBe(3);
    expect(ocBack.automationRemovedCount).toBe(2);
    expect(ocBack.rows).toHaveLength(1);
    expect(ocBack.seedRecordIdsByDoi.get('10.1/new1')).toEqual(['seed1']);

    const singlePlan = buildSecondSourceBatchPlans({ ...preview, items: [preview.items[0]!] });
    expect(singlePlan).toHaveLength(1);
  });
});
