import { describe, expect, it } from 'vitest';
import { isValidDoi, normalizeDoi } from '../identification/normalizer';
import { matchesFullTextSearchQuery } from '../fulltext/retrieval-matching';

describe('M5.23 Domain: DOI Validation & Retrieval Matching Queries', () => {
  describe('isValidDoi', () => {
    it('accepts standard DOIs', () => {
      expect(isValidDoi('10.1016/j.compag.2026.109000')).toBe(true);
      expect(isValidDoi('10.1000/182')).toBe(true);
      expect(isValidDoi('10.12345/abc.def')).toBe(true);
      expect(isValidDoi('10.123456789/suffix-with-9-digit-prefix')).toBe(true);
    });

    it('accepts older legacy DOIs with SICI characters, brackets, angle brackets, and hashes', () => {
      // Review item 3: Older Wiley SICI DOIs, brackets, #, etc.
      expect(isValidDoi('10.1002/(sici)1097-0142(19970101)79:1<1::aid-cncr1>3.0.co;2-u')).toBe(true);
      expect(isValidDoi('10.1000/182[#]foo')).toBe(true);
      expect(isValidDoi('10.1000/182<foo>bar')).toBe(true);
      expect(isValidDoi('10.1007/s00123-014-0456_7')).toBe(true);
    });

    it('validates normalized DOIs with url / doi: prefixes stripped', () => {
      const raw1 = 'https://doi.org/10.1016/j.compag.2026.109000';
      const norm1 = normalizeDoi(raw1);
      expect(norm1).toBe('10.1016/j.compag.2026.109000');
      expect(isValidDoi(norm1!)).toBe(true);

      const raw2 = 'http://dx.doi.org/10.1002/(sici)1097-0142(19970101)79:1<1::aid-cncr1>3.0.co;2-u';
      const norm2 = normalizeDoi(raw2);
      expect(isValidDoi(norm2!)).toBe(true);
    });

    it('rejects invalid or malformed DOIs', () => {
      expect(isValidDoi('')).toBe(false);
      expect(isValidDoi('   ')).toBe(false);
      expect(isValidDoi(null as unknown as string)).toBe(false);
      expect(isValidDoi(undefined as unknown as string)).toBe(false);
      expect(isValidDoi('not-a-doi')).toBe(false);
      expect(isValidDoi('11.1016/j.compag.2026')).toBe(false);
      // Registrant < 4 digits
      expect(isValidDoi('10.123/abc')).toBe(false);
      // Registrant > 9 digits
      expect(isValidDoi('10.1234567890/abc')).toBe(false);
      // Missing slash or suffix
      expect(isValidDoi('10.1016')).toBe(false);
      expect(isValidDoi('10.1016/')).toBe(false);
      // Contains whitespace
      expect(isValidDoi('10.1016/abc def')).toBe(false);
      expect(isValidDoi('10.1016 /abcdef')).toBe(false);
    });
  });

  describe('matchesFullTextSearchQuery: doi:empty, empty:doi, has:no-doi', () => {
    const recordWithDoi = {
      id: 'rec_with_doi',
      title: 'Machine learning for crop disease detection',
      doi: '10.1016/j.compag.2026.109000',
      doiNorm: '10.1016/j.compag.2026.109000',
      authors: 'Smith, J.',
    };

    const recordWithoutDoi = {
      id: 'rec_without_doi',
      title: 'Deep learning in greenhouse management',
      doi: null,
      doiNorm: null,
      authors: 'Doe, A.',
    };

    const recordWithEmptyDoiString = {
      id: 'rec_empty_str_doi',
      title: 'Autonomous tractors in agriculture',
      doi: '   ',
      doiNorm: '',
      authors: 'Johnson, B.',
    };

    it('matches empty DOI items with doi:empty', () => {
      expect(matchesFullTextSearchQuery(recordWithoutDoi, null, 'doi:empty')).toBe(true);
      expect(matchesFullTextSearchQuery(recordWithEmptyDoiString, null, 'doi:empty')).toBe(true);
      expect(matchesFullTextSearchQuery(recordWithDoi, null, 'doi:empty')).toBe(false);
    });

    it('matches empty DOI items with alias queries empty:doi and has:no-doi', () => {
      expect(matchesFullTextSearchQuery(recordWithoutDoi, null, 'empty:doi')).toBe(true);
      expect(matchesFullTextSearchQuery(recordWithoutDoi, null, 'has:no-doi')).toBe(true);
      expect(matchesFullTextSearchQuery(recordWithDoi, null, 'empty:doi')).toBe(false);
      expect(matchesFullTextSearchQuery(recordWithDoi, null, 'has:no-doi')).toBe(false);
    });

    it('matches specific DOI when query is doi:<value>', () => {
      expect(matchesFullTextSearchQuery(recordWithDoi, null, 'doi:10.1016/j.compag.2026.109000')).toBe(true);
      expect(matchesFullTextSearchQuery(recordWithoutDoi, null, 'doi:10.1016/j.compag.2026.109000')).toBe(false);
    });

    it('matches general keyword search across title and authors', () => {
      expect(matchesFullTextSearchQuery(recordWithDoi, null, 'machine learning')).toBe(true);
      expect(matchesFullTextSearchQuery(recordWithoutDoi, null, 'greenhouse')).toBe(true);
      expect(matchesFullTextSearchQuery(recordWithDoi, null, 'notfound')).toBe(false);
    });
  });
});
