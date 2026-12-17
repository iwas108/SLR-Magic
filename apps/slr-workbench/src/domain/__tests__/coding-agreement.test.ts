import { describe, expect, it } from 'vitest';
import {
  computeCategoricalKappaBootstrapCi95,
  computeCohenKappaCategorical,
  computeJaccardSimilarity,
  computeMultiChoiceAgreement,
  generateAgreementReportCsv,
} from '../coding/agreement';
import { validateCodingPayload } from '../coding/validate';
import type { Stage4FieldMeasurement, Stage4Payload } from '../coding/types';
import { estimateStageRunCost } from '../screening/prompt-and-cost';

describe('domain/coding/agreement', () => {
  it('computes Cohen kappa for single-choice categorical fields', () => {
    // Empty
    expect(computeCohenKappaCategorical([]).kappa).toBe(1);

    // Perfect agreement
    const perfect = [
      { raterA: 'DT_SELF', raterB: 'DT_SELF' },
      { raterA: 'DT_FUNCTIONAL', raterB: 'DT_FUNCTIONAL' },
    ];
    const perfectRes = computeCohenKappaCategorical(perfect);
    expect(perfectRes.kappa).toBe(1);
    expect(perfectRes.percentAgreement).toBe(1);

    // Disagreement
    const pairs = [
      { raterA: 'DT_SELF', raterB: 'DT_SELF' },
      { raterA: 'DT_SELF', raterB: 'DT_SELF' },
      { raterA: 'DT_FUNCTIONAL', raterB: 'DT_SELF' },
      { raterA: 'DT_FUNCTIONAL', raterB: 'DT_FUNCTIONAL' },
    ];
    const res = computeCohenKappaCategorical(pairs);
    expect(res.n).toBe(4);
    expect(res.percentAgreement).toBe(0.75);
    expect(res.kappa).toBeGreaterThan(0.4);
    expect(res.ci95Lower).toBeLessThanOrEqual(0.75);
    expect(res.ci95Upper).toBeGreaterThanOrEqual(0.75);

    // Pe === 1
    const uniform = [
      { raterA: 'SAME', raterB: 'SAME' },
      { raterA: 'SAME', raterB: 'SAME' },
    ];
    expect(computeCohenKappaCategorical(uniform).kappa).toBe(1);

    // Asymmetric categories
    const asymmetric = [
      { raterA: 'CAT_A', raterB: 'CAT_B' },
      { raterA: 'CAT_C', raterB: 'CAT_C' },
    ];
    expect(computeCohenKappaCategorical(asymmetric).kappa).toBeDefined();
  });

  it('computes bootstrap 95% CI for Cohen kappa with 1,000 resamples and stored seed', () => {
    const pairs = [
      { raterA: 'DT_SELF', raterB: 'DT_SELF' },
      { raterA: 'DT_SELF', raterB: 'DT_SELF' },
      { raterA: 'DT_FUNCTIONAL', raterB: 'DT_SELF' },
      { raterA: 'DT_FUNCTIONAL', raterB: 'DT_FUNCTIONAL' },
      { raterA: 'DT_SELF', raterB: 'DT_FUNCTIONAL' },
      { raterA: 'DT_FUNCTIONAL', raterB: 'DT_FUNCTIONAL' },
    ];
    const bootstrapRes = computeCategoricalKappaBootstrapCi95(pairs, 1000, 'test-seed');
    expect(bootstrapRes).not.toBeNull();
    expect(bootstrapRes?.lower).toBeDefined();
    expect(bootstrapRes?.upper).toBeDefined();
    expect(bootstrapRes!.lower).toBeLessThanOrEqual(bootstrapRes!.upper);
    expect(computeCategoricalKappaBootstrapCi95([])).toBeNull();
  });

  it('computes Jaccard similarity', () => {
    expect(computeJaccardSimilarity(new Set(), new Set())).toBe(1);
    expect(computeJaccardSimilarity(new Set(['A', 'B']), new Set(['A', 'B']))).toBe(1);
    expect(computeJaccardSimilarity(new Set(['A']), new Set(['B']))).toBe(0);
    expect(computeJaccardSimilarity(new Set(['A', 'B']), new Set(['B', 'C']))).toBe(0.3333);
  });

  it('computes multi-choice agreement metrics', () => {
    expect(computeMultiChoiceAgreement([], ['A', 'B']).n).toBe(0);

    const pairs = [
      { raterA: ['MANUF', 'ENERGY'], raterB: ['MANUF', 'ENERGY'] },
      { raterA: ['MANUF'], raterB: ['MANUF', 'CITY'] },
      { raterA: ['ENERGY'], raterB: ['CIVIL'] },
    ];
    const res = computeMultiChoiceAgreement(pairs, ['MANUF', 'ENERGY', 'CITY', 'CIVIL']);
    expect(res.n).toBe(3);
    expect(res.meanJaccard).toBeGreaterThan(0);
    expect(res.perCodeKappa['MANUF']).toBeDefined();
    expect(res.averageKappa).toBeDefined();
    expect(computeMultiChoiceAgreement(pairs, []).averageKappa).toBe(1);
  });

  it('generates an agreement report CSV with agreement_measure column', () => {
    const csv = generateAgreementReportCsv([
      {
        fieldId: 'twin_label',
        fieldType: 'single_choice',
        n: 10,
        percentAgreement: 0.9,
        percentAgreementCi95: { lower: 0.8, upper: 0.95 },
        kappa: 0.85,
        kappaCi95: { lower: 0.7, upper: 0.9 },
        flagLowAgreement: false,
        agreementMeasure: 'COHEN_KAPPA',
      },
      {
        fieldId: 'domain',
        fieldType: 'multi_choice',
        n: 10,
        percentAgreement: 0.6,
        kappa: 0.45,
        meanJaccard: 0.55,
        flagLowAgreement: true,
        agreementMeasure: 'JACCARD_AND_MACRO_KAPPA',
      },
      {
        fieldId: 'twin_label_default',
        fieldType: 'single_choice',
        n: 5,
        percentAgreement: 1.0,
        kappa: 1.0,
        flagLowAgreement: false,
      },
      {
        fieldId: 'domain_default',
        fieldType: 'multi_choice',
        n: 5,
        percentAgreement: 0.8,
        kappa: 0.7,
        flagLowAgreement: false,
      },
      {
        fieldId: 'trial_duration_default',
        fieldType: 'measurement',
        n: 5,
        percentAgreement: 0.9,
        kappa: 0.8,
        flagLowAgreement: false,
      },
      {
        fieldId: 'runtime_measurements_default',
        fieldType: 'item_list',
        n: 5,
        percentAgreement: 0.95,
        kappa: 0.9,
        flagLowAgreement: false,
      },
    ]);

    expect(csv).toContain('field_id,field_type,n,percent_agreement,wilson_ci95_lower,wilson_ci95_upper,cohen_kappa,kappa_bootstrap_ci95_lower,kappa_bootstrap_ci95_upper,mean_jaccard,flag_low_agreement,agreement_measure');
    expect(csv).toContain('"twin_label","single_choice",10,90.0,0.8000,0.9500,0.8500,0.7000,0.9000,,OK,"COHEN_KAPPA"');
    expect(csv).toContain('"domain","multi_choice",10,60.0,,,0.4500,,,0.5500,FLAG_KAPPA_UNDER_0_6,"JACCARD_AND_MACRO_KAPPA"');
    expect(csv).toContain('"Normalized duration match (seconds)"');
    expect(csv).toContain('"Unit-level paired attribute match"');
  });

  it('estimates Stage 4 cost using Stage 2 input density and Stage 4 streaming worst case when no Stage 4 usage exists', () => {
    const est = estimateStageRunCost({
      stage: 'STAGE_4',
      recordCount: 5,
      totalPdfPages: 50,
      systemPrompt: 'Stage 4 system prompt',
      pricing: {
        modelId: 'gemini-4-argon',
        inputUsdPerMtok: 1.0,
        outputUsdPerMtok: 5.0,
        cachedInputUsdPerMtok: 0.1,
        updatedAt: '2026-10-21T00:00:00Z',
      },
      stage2PastUsage: {
        callCount: 20,
        meanInputTokens: 8000,
        meanOutputTokens: 1200,
        meanThinkingTokens: 0,
        inputTokensPerPage: 750,
      },
    });
    expect(est.estimateSource).toBe('PAST_USAGE');
    expect(est.estimateSourceLabel).toBe('from Stage 2 input density and Stage 4 streaming worst case');
    expect(est.assumedPdfTokensPerPage).toBe(750);
    // Not Stage 2's 1200 output tokens: uses D33 two-segment worst case (65536 * 2 = 131072)
    expect(est.outputAllowanceTokens).toBe(131072);
  });

  it('covers validation fallback branches for measurement status and quote word checking', () => {
    const resValue = validateCodingPayload({
      payload: {
        evidence: [],
        fields: {
          trial_duration: { value: '24', unit: 'h' } as unknown as Stage4FieldMeasurement,
        },
      },
      codebook: { fields: [{ id: 'trial_duration', type: 'measurement' }] },
      maxQuoteWords: 10,
    });
    expect(resValue.validation.flags.some((f) => f.rule === 'EVIDENCE_REQUIRED')).toBe(true);

    const resNr = validateCodingPayload({
      payload: { evidence: [], fields: { trial_duration: {} } as unknown as Record<string, Stage4FieldMeasurement> },
      codebook: { fields: [{ id: 'trial_duration', type: 'measurement' }] },
    });
    expect(resNr.validation.flags).toEqual([]);

    const resNoQuote = validateCodingPayload({
      payload: {
        evidence: [{ id: 'E1', quote: undefined as unknown as string, location: 'p. 1' }],
        fields: {},
      },
      codebook: { fields: [] },
      maxQuoteWords: 5,
    });
    expect(resNoQuote.validation.flags).toEqual([]);

    const resNoEv = validateCodingPayload({
      payload: { fields: {} } as unknown as Stage4Payload,
      codebook: { fields: [] },
      maxQuoteWords: 5,
    });
    expect(resNoEv.validation.flags).toEqual([]);
  });
});
