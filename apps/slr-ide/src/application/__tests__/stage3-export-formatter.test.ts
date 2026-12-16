import { describe, expect, it } from 'vitest';
import {
  formatStage3DecisionRow,
  getStage3DecisionsCsvHeaders,
  parseStage3Item,
} from '../use-cases/stage3-decisions-export-formatter';

describe('Stage 3 Decisions Export Formatter Unit Tests', () => {
  it('returns valid headers including all QA items and sensitivity columns', () => {
    const headers = getStage3DecisionsCsvHeaders();
    expect(headers).toContain('qa1_model_score');
    expect(headers).toContain('qa8_human_score');
    expect(headers).toContain('verification_status');
    expect(headers).toContain('sensitivity_analysis_exclude_low_quality');
    expect(headers).toContain('sensitivity_include');
  });

  describe('parseStage3Item', () => {
    it('handles matchingChecks where all are NOT_REQUIRED', () => {
      const res = parseStage3Item(
        { QA1: { score: 1.0, quotes: [], reasoning: 'None needed' } },
        null,
        [{ criterionCode: 'QA-1', matchType: 'NOT_REQUIRED', quoteVerified: true }],
        'QA1'
      );
      expect(res.quoteVerifiedCell).toBe('not_required');
      expect(res.matchType).toBe('NOT_REQUIRED');
      expect(res.modelScore).toBe('1');
      expect(res.humanScore).toBe('');
      expect(res.agreement).toBe('');
    });

    it('handles matchingChecks where all pass', () => {
      const res = parseStage3Item(
        { QA2: { score: 1.0, quotes: [{ quote: 'exact text' }], reasoning: 'Good' } },
        { QA2: 1.0 },
        [{ criterionCode: 'QA-2', matchType: 'EXACT', quoteVerified: true }],
        'QA2'
      );
      expect(res.quoteVerifiedCell).toBe('true');
      expect(res.matchType).toBe('EXACT');
      expect(res.agreement).toBe('true');
    });

    it('handles matchingChecks where a check fails verification', () => {
      const res = parseStage3Item(
        { QA3: { score: 0.5, quotes: [{ quote: 'hallucinated text' }] } },
        { QA3: 0.0 },
        [{ criterionCode: 'QA-3', matchType: 'UNVERIFIED', quoteVerified: false }],
        'QA3'
      );
      expect(res.quoteVerifiedCell).toBe('false');
      expect(res.matchType).toBe('UNVERIFIED');
      expect(res.agreement).toBe('false');
    });

    it('handles quote present without matchingChecks', () => {
      const res = parseStage3Item(
        { QA4: { score: 1.0, quotes: [{ quote: 'some quote' }] } },
        null,
        [],
        'QA4'
      );
      expect(res.quoteVerifiedCell).toBe('false');
      expect(res.matchType).toBe('UNVERIFIED');
    });

    it('handles score 0 without quotes as not_required', () => {
      const res = parseStage3Item(
        { QA5: { score: 0, quotes: [] } },
        null,
        [],
        'QA5'
      );
      expect(res.quoteVerifiedCell).toBe('not_required');
      expect(res.matchType).toBe('NOT_REQUIRED');
    });
  });

  describe('formatStage3DecisionRow', () => {
    it('formats row with verified human scores and LOW quality sensitivity', () => {
      const row = formatStage3DecisionRow({
        record_id: 'rec-1',
        title: 'Building Study',
        year: '2024',
        doi: '10.1016/j.1',
        venue: 'Energy',
        tags_str: '',
        human_qa_total: 2.5,
        model_qa_total: 6.0,
        effective_qa_band: 'LOW',
        effective_qa_total: 2.5,
        human_qa_scores_json: JSON.stringify({ QA1: 0, QA2: 0 }),
        payload_json: JSON.stringify({
          items: { QA1: { score: 1.0, quotes: [{ quote: 'q1' }], reasoning: 'r1' } },
        }),
        quote_checks_json: JSON.stringify([
          { criterionCode: 'QA-1', quote: 'q1', matchType: 'EXACT', quoteVerified: true },
        ]),
      });

      expect(row).toContain('VERIFIED');
      expect(row).toContain(',true,false,'); // sensitivityExclude = true, sensitivityInclude = false
      expect(row).toContain('Building Study');
    });

    it('formats row awaiting verification and HIGH quality sensitivity', () => {
      const row = formatStage3DecisionRow({
        record_id: 'rec-2',
        title: 'High Quality Study',
        year: '2023',
        model_qa_total: 7.0,
        human_qa_total: null,
        effective_qa_band: 'HIGH',
        effective_qa_total: 7.0,
      });

      expect(row).toContain('AWAITING_VERIFICATION');
      expect(row).toContain(',false,true,'); // sensitivityExclude = false, sensitivityInclude = true
    });

    it('formats unscreened row with missing totals and empty band', () => {
      const row = formatStage3DecisionRow({
        record_id: 'rec-3',
        title: 'Unscreened Study',
        year: '2022',
        model_qa_total: null,
        human_qa_total: null,
        effective_qa_band: null,
      });

      expect(row).toContain('UNSCREENED');
      expect(row).toContain(',,,'); // empty sensitivity flags
    });
  });
});
