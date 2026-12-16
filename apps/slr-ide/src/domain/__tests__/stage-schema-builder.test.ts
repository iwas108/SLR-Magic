import { describe, expect, it } from 'vitest';
import {
  buildDynamicStage1Schema,
  buildDynamicStage2Schema,
  buildDynamicStage3Schema,
  normalizeStageSchemaKey,
} from '../protocol/stage-schema-builder';
import { parseAndValidateStage1Response } from '../screening/stage1-validator';
import { parseAndValidateStage2Response, extractMaxQuoteWordsFromSchema } from '../screening/stage2-validator';
import { parseAndValidateStage3Response, extractMaxQuoteWordsFromStage3Schema } from '../screening/stage3-validator';
import { deriveStage1ScreeningResult } from '../screening/stage1-deriver';
import { deriveStage2ScreeningResult } from '../screening/stage2-deriver';
import { deriveStage3QualityResult } from '../screening/stage3-deriver';
import { parseQaRubricFromStage3Prompt } from '../protocol/qa-rubric-policy';

describe('domain/protocol/stage-schema-builder & dynamic screening', () => {
  it('normalizes criterion and QA keys cleanly', () => {
    expect(normalizeStageSchemaKey('EC-1')).toBe('EC1');
    expect(normalizeStageSchemaKey('CASP-12')).toBe('CASP12');
    expect(normalizeStageSchemaKey('  ')).toBe('ITEM');
    expect(normalizeStageSchemaKey('custom_crit')).toBe('CUSTOM_CRIT');
  });

  it('builds dynamic Stage 1/2/3 schemas for arbitrary disciplines and validates responses without Edge-DT fields', () => {
    const criteria = [
      { code: 'EC-1', stage: 'STAGE_1_2_BOTH' as const, title: 'Non-primary', excludeIf: 'Review' },
      { code: 'EC-2', stage: 'STAGE_1_TA' as const, title: 'Wrong population', excludeIf: 'Pediatric' },
      { code: 'EC-3', stage: 'STAGE_2_FT' as const, title: 'No comparator', excludeIf: 'Single arm' },
    ];
    const qaItems = [
      { code: 'CASP-1', title: 'Clear aim. Defined scope', rubric: 'Score 0, 1, or 2', minScore: 0, maxScore: 2, step: 1, fatal: true },
      { code: 'CASP-2', title: 'Appropriate design', rubric: 'Score 0, 1, or 2', options: ['2', '1', '0'] },
    ];

    const s1Schema = buildDynamicStage1Schema(criteria);
    const s2Schema = buildDynamicStage2Schema(criteria, 40);
    const s3Schema = buildDynamicStage3Schema(qaItems);

    expect(extractMaxQuoteWordsFromSchema(s2Schema)).toBe(40);
    expect(extractMaxQuoteWordsFromStage3Schema(s3Schema)).toBe(50);

    const s1Res = parseAndValidateStage1Response(
      JSON.stringify({
        criteria: {
          EC1: { reasoning: 'Empirical trial.', status: 'NOT_VIOLATED', quote: '' },
          EC2: { reasoning: 'Adult cohort.', status: 'NOT_VIOLATED', quote: '' },
        },
      }),
      { schema: s1Schema }
    );
    expect(s1Res.ok).toBe(true);
    if (s1Res.ok) {
      const derived = deriveStage1ScreeningResult({ payload: s1Res.value, title: 'Adult trial', abstract: 'Adult cohort' });
      expect(derived.decision).toBe('INCLUDE');
    }

    const s2Res = parseAndValidateStage2Response(
      JSON.stringify({
        criteria: {
          EC1: { reasoning: 'Primary RCT.', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
          EC3: { reasoning: 'Control arm reported.', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        },
      }),
      { schema: s2Schema }
    );
    expect(s2Res.ok).toBe(true);
    if (s2Res.ok) {
      const derived = deriveStage2ScreeningResult({ payload: s2Res.value, fullText: 'Control arm reported.' });
      expect(derived.decision).toBe('INCLUDE');
    }

    const s3Res = parseAndValidateStage3Response(
      JSON.stringify({
        items: {
          CASP1: { reasoning: 'Clear aim.', score: '2', quotes: [{ quote: 'Clear aim', location: 'Intro' }] },
          CASP2: { reasoning: 'RCT design.', score: '1', quotes: [{ quote: 'RCT design', location: 'Methods' }] },
        },
      }),
      { schema: s3Schema }
    );
    expect(s3Res.ok).toBe(true);
    if (s3Res.ok) {
      const derived = deriveStage3QualityResult({
        payload: s3Res.value,
        fullText: 'Clear aim. RCT design.',
        qaThresholds: { highMin: 3, moderateMin: 2 },
      });
      expect(derived.qaTotal).toBe(3);
      expect(derived.qaBand).toBe('HIGH');
    }
  });

  it('parses arbitrary QA rubric codes and titles with periods', () => {
    const prompt = '**CASP-1 Clear study aim. Cohort defined.** Score 0-2.\n\n**NOS-2 Selection bias.** Score 0-1.';
    const parsed = parseQaRubricFromStage3Prompt(prompt);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]!.code).toBe('CASP-1');
    expect(parsed[0]!.title).toBe('Clear study aim. Cohort defined');
    expect(parsed[1]!.code).toBe('NOS-2');
  });
});
