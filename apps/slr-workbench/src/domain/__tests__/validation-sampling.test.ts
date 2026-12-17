import { describe, expect, it } from 'vitest';
import {
  createMulberry32Prng,
  drawSeededRandomSample,
  filterPopulationForSample,
  hashSeedToUint32,
  type PopulationCandidate,
  resolveSampleDefaultStage,
} from '../validation/sampling';
import { isDisagreementLabel, isSampleType } from '../validation/types';

describe('domain/validation/sampling', () => {
  it('validates SampleType and DisagreementLabel type guards', () => {
    expect(isSampleType('STAGE1_EXCLUSION_AUDIT')).toBe(true);
    expect(isSampleType('UNKNOWN_TYPE')).toBe(false);
    expect(isDisagreementLabel('INTENDED_D1_D5')).toBe(true);
    expect(isDisagreementLabel('INVALID_LABEL')).toBe(false);
  });

  it('hashes seed deterministically and produces reproducible PRNG sequences', () => {
    const h1 = hashSeedToUint32('audit-seed-2026');
    const h2 = hashSeedToUint32('audit-seed-2026');
    const h3 = hashSeedToUint32('audit-seed-2027');
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);

    const prngA = createMulberry32Prng(h1);
    const prngB = createMulberry32Prng(h2);
    expect([prngA(), prngA(), prngA()]).toEqual([prngB(), prngB(), prngB()]);
  });

  it('rejects empty seed, invalid targetSize, empty population, and oversized targetSize', () => {
    const rEmptySeed = drawSeededRandomSample({
      populationRecordIds: ['r1', 'r2'],
      targetSize: 1,
      seed: '   ',
    });
    expect(rEmptySeed.ok).toBe(false);

    const rZeroSize = drawSeededRandomSample({
      populationRecordIds: ['r1', 'r2'],
      targetSize: 0,
      seed: 'seed-1',
    });
    expect(rZeroSize.ok).toBe(false);

    const rFloatSize = drawSeededRandomSample({
      populationRecordIds: ['r1', 'r2'],
      targetSize: 1.5,
      seed: 'seed-1',
    });
    expect(rFloatSize.ok).toBe(false);

    const rEmptyPop = drawSeededRandomSample({
      populationRecordIds: [],
      targetSize: 1,
      seed: 'seed-1',
    });
    expect(rEmptyPop.ok).toBe(false);

    const rOversized = drawSeededRandomSample({
      populationRecordIds: ['r1', 'r2'],
      targetSize: 3,
      seed: 'seed-1',
    });
    expect(rOversized.ok).toBe(false);
  });

  it('draws a deterministic deduplicated sample invariant to input order', () => {
    const pop1 = ['rec-05', 'rec-01', 'rec-03', 'rec-02', 'rec-04', 'rec-01'];
    const pop2 = ['rec-04', 'rec-03', 'rec-02', 'rec-01', 'rec-05'];

    const draw1 = drawSeededRandomSample({
      populationRecordIds: pop1,
      targetSize: 3,
      seed: '  repro-seed-42  ',
    });
    const draw2 = drawSeededRandomSample({
      populationRecordIds: pop2,
      targetSize: 3,
      seed: 'repro-seed-42',
    });

    expect(draw1.ok).toBe(true);
    expect(draw2.ok).toBe(true);
    if (draw1.ok && draw2.ok) {
      expect(draw1.value.seed).toBe('repro-seed-42');
      expect(draw1.value.populationSize).toBe(5);
      expect(draw1.value.selectedRecordIds).toHaveLength(3);
      expect(draw1.value.selectedRecordIds).toEqual(draw2.value.selectedRecordIds);
    }
  });

  it('resolves default stages and filters candidate populations for all sample types', () => {
    expect(resolveSampleDefaultStage('STAGE1_EXCLUSION_AUDIT')).toBe('STAGE_1');
    expect(resolveSampleDefaultStage('STAGE1_PILOT')).toBe('STAGE_1');
    expect(resolveSampleDefaultStage('REPEAT_RUN')).toBe('STAGE_1');
    expect(resolveSampleDefaultStage('INTRA_RATER')).toBe('STAGE_1');
    expect(resolveSampleDefaultStage('STAGE2_PILOT')).toBe('STAGE_2');
    expect(resolveSampleDefaultStage('STAGE3_4_PILOT')).toBe('STAGE_3');
    expect(resolveSampleDefaultStage('BLIND_CODING')).toBe('STAGE_4');

    const candidates: PopulationCandidate[] = [
      {
        recordId: 'r-dup',
        isCanonical: false,
        stage1AiDecision: 'EXCLUDE',
        stage1EffectiveDecision: 'EXCLUDE',
        stage2AiDecision: 'EXCLUDE',
        stage2EffectiveDecision: 'EXCLUDE',
        hasStage1HumanStandard: true,
        hasStage2HumanStandard: true,
      },
      {
        recordId: 'r-s1-exc',
        isCanonical: true,
        stage1AiDecision: 'EXCLUDE',
        stage1EffectiveDecision: 'EXCLUDE',
        stage2AiDecision: null,
        stage2EffectiveDecision: null,
        hasStage1HumanStandard: true,
        hasStage2HumanStandard: false,
      },
      {
        recordId: 'r-s2-inc',
        isCanonical: true,
        stage1AiDecision: 'INCLUDE',
        stage1EffectiveDecision: 'INCLUDE',
        stage2AiDecision: 'INCLUDE',
        stage2EffectiveDecision: 'INCLUDE',
        hasStage1HumanStandard: false,
        hasStage2HumanStandard: true,
      },
    ];

    expect(
      filterPopulationForSample('STAGE1_EXCLUSION_AUDIT', 'STAGE_1', candidates)
    ).toEqual(['r-s1-exc']);
    expect(
      filterPopulationForSample('STAGE1_PILOT', 'STAGE_1', candidates)
    ).toEqual(['r-s1-exc', 'r-s2-inc']);
    expect(
      filterPopulationForSample('STAGE2_PILOT', 'STAGE_2', candidates)
    ).toEqual(['r-s2-inc']);
    expect(
      filterPopulationForSample('STAGE3_4_PILOT', 'STAGE_3', candidates)
    ).toEqual(['r-s2-inc']);
    expect(
      filterPopulationForSample('BLIND_CODING', 'STAGE_4', candidates)
    ).toEqual(['r-s2-inc']);
    expect(
      filterPopulationForSample('REPEAT_RUN', 'STAGE_1', candidates)
    ).toEqual(['r-s1-exc', 'r-s2-inc']);
    expect(
      filterPopulationForSample('REPEAT_RUN', 'STAGE_2', candidates)
    ).toEqual(['r-s2-inc']);
    expect(
      filterPopulationForSample('INTRA_RATER', 'STAGE_1', candidates)
    ).toEqual(['r-s1-exc']);
    expect(
      filterPopulationForSample('INTRA_RATER', 'STAGE_2', candidates)
    ).toEqual(['r-s2-inc']);
  });
});
