import { describe, expect, it } from 'vitest';
import {
  hasRecordDoi,
  matchesRecordSearchQuery,
  parseRecordSearchQuery,
  type SearchableRecordLike,
} from '../shared/record-search';

const sampleRecord: SearchableRecordLike = {
  id: '01JABCD98765432101Q5B3H52',
  title: 'Reliability-aware vibration measurement on edge microcontrollers',
  authors: 'Smith, Jane; Taylor, Kevin',
  doi: '10.1109/TII.2026.001',
  doiNorm: '10.1109/tii.2026.001',
  venue: 'IEEE Transactions on Industrial Informatics',
  year: 2026,
  dbRecordId: '2-s2.0-85123456',
};

describe('record-search domain helper', () => {
  describe('parseRecordSearchQuery', () => {
    it('handles empty and whitespace-only queries', () => {
      expect(parseRecordSearchQuery('')).toEqual({
        raw: '',
        normalized: '',
        isEmpty: true,
        isEmptyDoiQuery: false,
        idToken: null,
        doiToken: null,
        queueIndex: null,
        isExplicitQueueQuery: false,
        words: [],
      });
      expect(parseRecordSearchQuery('   \t\n ')).toMatchObject({
        isEmpty: true,
        words: [],
      });
    });

    it('detects empty DOI queries', () => {
      for (const q of ['doi:empty', 'EMPTY:DOI', ' has:no-doi ']) {
        expect(parseRecordSearchQuery(q)).toMatchObject({
          isEmpty: false,
          isEmptyDoiQuery: true,
          idToken: null,
          doiToken: null,
          queueIndex: null,
        });
      }
    });

    it('parses explicit queue queries, hash queue numbers, and zero-index edge cases', () => {
      expect(parseRecordSearchQuery('Paper #3')).toMatchObject({
        queueIndex: 3,
        isExplicitQueueQuery: true,
        idToken: null,
      });
      expect(parseRecordSearchQuery('paper 12')).toMatchObject({
        queueIndex: 12,
        isExplicitQueueQuery: true,
        idToken: null,
      });
      expect(parseRecordSearchQuery('#7')).toMatchObject({
        queueIndex: 7,
        isExplicitQueueQuery: false,
        idToken: '7',
      });
      expect(parseRecordSearchQuery('Paper #0')).toMatchObject({
        queueIndex: null,
        isExplicitQueueQuery: false,
        idToken: null,
      });
      expect(parseRecordSearchQuery('#0')).toMatchObject({
        queueIndex: null,
        isExplicitQueueQuery: false,
        idToken: '0',
      });
    });

    it('parses ID prefixes and bare empty prefix safely', () => {
      expect(parseRecordSearchQuery('1Q5B3H52').idToken).toBe('1q5b3h52');
      expect(parseRecordSearchQuery('#1Q5B3H52').idToken).toBe('1q5b3h52');
      expect(parseRecordSearchQuery('ID: 1Q5B3H52').idToken).toBe('1q5b3h52');
      expect(parseRecordSearchQuery('Paper ID: 1Q5B3H52').idToken).toBe('1q5b3h52');
      expect(parseRecordSearchQuery('Record ID: 1Q5B3H52').idToken).toBe('1q5b3h52');
      expect(parseRecordSearchQuery('ID:   ').idToken).toBeNull();
      expect(parseRecordSearchQuery('Smith 2026').idToken).toBeNull();
    });

    it('parses prefixed DOI URLs and bare doi: prefix', () => {
      expect(parseRecordSearchQuery('doi:10.1109/TII.2026.001').doiToken).toBe('10.1109/tii.2026.001');
      expect(parseRecordSearchQuery('https://doi.org/10.1109/TII.2026.001').doiToken).toBe(
        '10.1109/tii.2026.001'
      );
      expect(parseRecordSearchQuery('http://dx.doi.org/10.1109/TII.2026.001').doiToken).toBe(
        '10.1109/tii.2026.001'
      );
      expect(parseRecordSearchQuery('doi:').doiToken).toBeNull();
    });
  });

  describe('hasRecordDoi', () => {
    it('evaluates doiNorm and doi fields', () => {
      expect(hasRecordDoi({ doi: '10.1/a', doiNorm: '10.1/a' })).toBe(true);
      expect(hasRecordDoi({ doi: null, doiNorm: '10.1/a' })).toBe(true);
      expect(hasRecordDoi({ doi: '10.1/a', doiNorm: null })).toBe(true);
      expect(hasRecordDoi({ doi: '   ', doiNorm: '' })).toBe(false);
      expect(hasRecordDoi({ doi: null, doiNorm: null })).toBe(false);
    });
  });

  describe('matchesRecordSearchQuery', () => {
    it('matches empty queries and empty DOI filter queries', () => {
      expect(matchesRecordSearchQuery(sampleRecord, '')).toBe(true);
      expect(matchesRecordSearchQuery(sampleRecord, 'doi:empty')).toBe(false);
      expect(
        matchesRecordSearchQuery({ id: 'rec-no-doi', title: 'No DOI', doi: null, doiNorm: null }, 'doi:empty')
      ).toBe(true);
    });

    it('matches full ID, last-8 short ID, middle ID substring, prefixed IDs, and dbRecordId', () => {
      expect(matchesRecordSearchQuery(sampleRecord, '01JABCD98765432101Q5B3H52')).toBe(true);
      expect(matchesRecordSearchQuery(sampleRecord, '1Q5B3H52')).toBe(true);
      expect(matchesRecordSearchQuery(sampleRecord, ' 1q5b3h52 ')).toBe(true);
      expect(matchesRecordSearchQuery(sampleRecord, 'CD987654')).toBe(true);
      expect(matchesRecordSearchQuery(sampleRecord, '#1Q5B3H52')).toBe(true);
      expect(matchesRecordSearchQuery(sampleRecord, 'ID: 1Q5B3H52')).toBe(true);
      expect(matchesRecordSearchQuery(sampleRecord, 'Paper ID: 1Q5B3H52')).toBe(true);
      expect(matchesRecordSearchQuery(sampleRecord, 'Record ID: 1Q5B3H52')).toBe(true);
      expect(matchesRecordSearchQuery(sampleRecord, '2-s2.0-85123456')).toBe(true);
      expect(matchesRecordSearchQuery({ id: 'rec-1', title: 'Bare', dbRecordId: null }, '99999')).toBe(false);
    });

    it('handles queue number matching with and without queueNumber option', () => {
      expect(matchesRecordSearchQuery(sampleRecord, 'Paper #3', { queueNumber: 3 })).toBe(true);
      expect(matchesRecordSearchQuery(sampleRecord, 'Paper 3', { queueNumber: 4 })).toBe(false);
      expect(matchesRecordSearchQuery(sampleRecord, '#3', { queueNumber: 3 })).toBe(true);
      expect(matchesRecordSearchQuery(sampleRecord, '#3', { queueNumber: 4 })).toBe(false);
      expect(matchesRecordSearchQuery({ id: '3', title: 'Exact ID 3' }, '#3', { queueNumber: 4 })).toBe(true);
      // Without queueNumber option, #3 falls back to ID token '3'
      expect(matchesRecordSearchQuery(sampleRecord, '#3')).toBe(true);
    });

    it('matches prefixed DOIs against doi and doiNorm', () => {
      expect(matchesRecordSearchQuery(sampleRecord, 'doi:10.1109/TII.2026.001')).toBe(true);
      expect(matchesRecordSearchQuery(sampleRecord, 'https://doi.org/10.1109/TII.2026')).toBe(true);
      expect(
        matchesRecordSearchQuery(
          { id: 'rec-doi-raw', title: 'Raw DOI only', doi: '10.1000/RAW', doiNorm: null },
          'doi:10.1000/raw'
        )
      ).toBe(true);
      expect(
        matchesRecordSearchQuery(
          { id: 'rec-doi-norm', title: 'Norm DOI only', doi: null, doiNorm: '10.1000/norm' },
          'doi:10.1000/norm'
        )
      ).toBe(true);
      expect(
        matchesRecordSearchQuery(
          { id: 'rec-no-doi', title: 'No DOI', doi: null, doiNorm: null },
          'doi:10.1000/missing'
        )
      ).toBe(false);
    });

    it('matches multi-word cross-field queries and handles optional fields being null/undefined', () => {
      expect(matchesRecordSearchQuery(sampleRecord, 'Smith 2026')).toBe(true);
      expect(matchesRecordSearchQuery(sampleRecord, 'IEEE vibration')).toBe(true);
      expect(matchesRecordSearchQuery(sampleRecord, 'reliability-aware microcontroller')).toBe(true);
      expect(matchesRecordSearchQuery(sampleRecord, 'my_paper.pdf', { fileName: 'my_paper.pdf' })).toBe(true);
      expect(
        matchesRecordSearchQuery(
          { id: 'rec-min', title: 'Minimal record' },
          'minimal'
        )
      ).toBe(true);
      expect(
        matchesRecordSearchQuery(
          { id: 'rec-min', title: 'Minimal record', authors: null, doi: null, doiNorm: null, venue: null, year: null },
          'nonexistent_token'
        )
      ).toBe(false);
    });
  });
});
