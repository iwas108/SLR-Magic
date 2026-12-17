import { describe, expect, it } from 'vitest';
import { DEFAULT_JOURNEY_FILTERS } from '../screens/journey/journey-types';
import {
  countActiveJourneyFilters,
  criterionStatusVariant,
  decisionBadgeVariant,
  formatPageRange,
  formatTerminalDisplay,
  isNotRequiredQuote,
  qaBandVariant,
  qaScoreVariant,
  quoteMatchVariant,
  retrievalStatusVariant,
  rmnDimVariant,
  shortStageLabel,
  sourceRowStatusVariant,
  stage4StatusVariant,
  stageAnchorId,
} from '../screens/journey/journey-ui-helpers';

describe('M5.59 Record Journey UI helpers', () => {
  it('maps semantic badge variants for criteria, decisions, quotes, QA, retrieval, and Stage 4', () => {
    expect(criterionStatusVariant('MET')).toBe('include');
    expect(criterionStatusVariant('NOT_MET')).toBe('exclude');
    expect(criterionStatusVariant('UNCLEAR')).toBe('review');
    expect(criterionStatusVariant('NR')).toBe('neutral');

    expect(decisionBadgeVariant('INCLUDE')).toBe('include');
    expect(decisionBadgeVariant('EXCLUDE')).toBe('exclude');
    expect(decisionBadgeVariant('PENDING')).toBe('review');

    expect(quoteMatchVariant('EXACT')).toBe('include');
    expect(quoteMatchVariant('FUZZY')).toBe('review');
    expect(quoteMatchVariant('UNVERIFIED')).toBe('exclude');
    expect(quoteMatchVariant('NOT_REQUIRED')).toBe('neutral');

    expect(qaBandVariant('HIGH')).toBe('include');
    expect(qaBandVariant('MODERATE')).toBe('review');
    expect(qaBandVariant('LOW')).toBe('exclude');
    expect(qaBandVariant(null)).toBe('neutral');

    expect(qaScoreVariant('1')).toBe('include');
    expect(qaScoreVariant('0.5')).toBe('review');
    expect(qaScoreVariant('0')).toBe('exclude');

    expect(stage4StatusVariant('CODED')).toBe('include');
    expect(stage4StatusVariant('WITHHELD_D38')).toBe('review');
    expect(stage4StatusVariant('COMPANION_D23')).toBe('secondary');
    expect(stage4StatusVariant('NA')).toBe('neutral');

    expect(retrievalStatusVariant('RETRIEVED')).toBe('include');
    expect(retrievalStatusVariant('NOT_RETRIEVED')).toBe('exclude');
    expect(retrievalStatusVariant('SOUGHT')).toBe('review');

    expect(rmnDimVariant('R')).toBe('include');
    expect(rmnDimVariant('M')).toBe('review');
    expect(rmnDimVariant('N')).toBe('neutral');

    expect(sourceRowStatusVariant('PRIMARY')).toBe('include');
    expect(sourceRowStatusVariant('INVALID')).toBe('exclude');
    expect(sourceRowStatusVariant('REMOVED_AUTOMATION')).toBe('review');
  });

  it('detects empty not-required quotes and maps stage labels and anchor ids', () => {
    expect(isNotRequiredQuote({ text: '—', matchStatus: 'NOT_REQUIRED' })).toBe(true);
    expect(isNotRequiredQuote({ text: '', matchStatus: 'NOT_REQUIRED' })).toBe(true);
    expect(isNotRequiredQuote({ text: 'Verbatim text', matchStatus: 'EXACT' })).toBe(false);

    expect(shortStageLabel('DEDUP')).toBe('Dup');
    expect(shortStageLabel('RET')).toBe('Ret');
    expect(shortStageLabel('S2')).toBe('S2');
    expect(stageAnchorId('IN')).toBe('journey-proof-stage0');
    expect(stageAnchorId('S4')).toBe('journey-proof-stage4');
  });

  it('deduplicates trailing exclusion code in formatTerminalDisplay and formats counts', () => {
    expect(
      formatTerminalDisplay({
        terminalBucket: 'db_excluded_s2',
        terminalLabel: 'Stage 2 excluded (EC-7)',
        primaryReason: 'EC-7',
      })
    ).toEqual({ label: 'Stage 2 excluded', reasonChip: 'EC-7', variant: 'exclude' });

    expect(
      formatTerminalDisplay({
        terminalBucket: 's4_coded',
        terminalLabel: 'Stage 4 coded',
        primaryReason: 'NONE',
      })
    ).toEqual({ label: 'Stage 4 coded', reasonChip: null, variant: 'include' });

    expect(countActiveJourneyFilters(DEFAULT_JOURNEY_FILTERS)).toBe(0);
    expect(countActiveJourneyFilters({ ...DEFAULT_JOURNEY_FILTERS, qaBand: 'LOW', q: 'twin' })).toBe(2);

    expect(formatPageRange(1, 50, 0)).toBe('0 records');
    expect(formatPageRange(1, 50, 9198)).toBe('1–50 of 9,198');
    expect(formatPageRange(2, 50, 75)).toBe('51–75 of 75');
  });
});
