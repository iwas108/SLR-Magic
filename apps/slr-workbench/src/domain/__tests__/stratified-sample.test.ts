import { describe, it, expect } from 'vitest';
import { drawStratifiedRandomSample } from '../screening/stratified-sample';
import {
  mapCriterionKeyToExclusionCode,
  mapStage1KeyToExclusionCode,
  mapStage2KeyToExclusionCode,
  mapStage3KeyToQaCode,
} from '../screening/types';

describe('drawStratifiedRandomSample', () => {
  it('rejects empty seed or non-positive/non-integer targetSize', () => {
    const candidates = [{ id: 'rec-1', searchArm: 'S1' }];
    const emptySeed = drawStratifiedRandomSample({
      candidates,
      targetSize: 1,
      seed: '   ',
    });
    expect(emptySeed.ok).toBe(false);

    const zeroTarget = drawStratifiedRandomSample({
      candidates,
      targetSize: 0,
      seed: 'seed-1',
    });
    expect(zeroTarget.ok).toBe(false);

    const floatTarget = drawStratifiedRandomSample({
      candidates,
      targetSize: 1.5,
      seed: 'seed-1',
    });
    expect(floatTarget.ok).toBe(false);
  });

  it('returns empty sample when population is empty or only blank IDs', () => {
    const res = drawStratifiedRandomSample({
      candidates: [{ id: '   ', searchArm: 'S1' }],
      targetSize: 10,
      seed: 'seed-empty',
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.populationSize).toBe(0);
      expect(res.value.targetSize).toBe(0);
      expect(res.value.selectedRecordIds).toEqual([]);
      expect(res.value.strata).toEqual([]);
    }
  });

  it('caps targetSize at populationSize when N >= populationSize', () => {
    const candidates = [
      { id: 'rec-2', searchArm: 'S2' },
      { id: 'rec-1', searchArm: 'S1' },
      { id: 'rec-1', searchArm: 'S2' }, // duplicate id ignored
      { id: 'rec-3', searchArm: '' }, // normalized to UNASSIGNED
    ];
    const res = drawStratifiedRandomSample({
      candidates,
      targetSize: 50,
      seed: 'seed-cap',
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.populationSize).toBe(3);
      expect(res.value.targetSize).toBe(3);
      expect(res.value.selectedRecordIds).toEqual(['rec-1', 'rec-2', 'rec-3']);
      expect(res.value.strata).toEqual([
        { arm: 'S1', populationCount: 1, selectedCount: 1 },
        { arm: 'S2', populationCount: 1, selectedCount: 1 },
        { arm: 'UNASSIGNED', populationCount: 1, selectedCount: 1 },
      ]);
    }
  });

  it('is deterministic for the same seed and candidate set regardless of input order', () => {
    const candidatesA = Array.from({ length: 100 }, (_, i) => ({
      id: `rec-${String(i + 1).padStart(3, '0')}`,
      searchArm: i < 70 ? 'S1' : i < 90 ? 'S2' : 'BACKWARD_CITATION',
    }));
    const candidatesB = [...candidatesA].reverse();

    const resA = drawStratifiedRandomSample({
      candidates: candidatesA,
      targetSize: 25,
      seed: 'pilot-seed-2026',
    });
    const resB = drawStratifiedRandomSample({
      candidates: candidatesB,
      targetSize: 25,
      seed: 'pilot-seed-2026',
    });
    const resDifferentSeed = drawStratifiedRandomSample({
      candidates: candidatesA,
      targetSize: 25,
      seed: 'pilot-seed-2027',
    });

    expect(resA.ok && resB.ok && resDifferentSeed.ok).toBe(true);
    if (resA.ok && resB.ok && resDifferentSeed.ok) {
      expect(resA.value.selectedRecordIds).toEqual(resB.value.selectedRecordIds);
      expect(resA.value.strata).toEqual(resB.value.strata);
      expect(resA.value.selectedRecordIds).not.toEqual(resDifferentSeed.value.selectedRecordIds);
      // 70% of 25 = 17.5 -> 18 (largest remainder 0.5 with larger popCount 70 vs 10%)
      // 20% of 25 = 5.0 -> 5 (remainder 0)
      // 10% of 25 = 2.5 -> 2 (remainder 0.5, smaller popCount 10)
      expect(resA.value.strata).toEqual([
        { arm: 'BACKWARD_CITATION', populationCount: 10, selectedCount: 2 },
        { arm: 'S1', populationCount: 70, selectedCount: 18 },
        { arm: 'S2', populationCount: 20, selectedCount: 5 },
      ]);
    }
  });

  it('breaks remainder ties deterministically by populationCount DESC then arm ASC', () => {
    // 3 arms of equal size (10 each = 30 total), sample N = 4 -> exact quota = 40/30 = 1.333... each
    // Floor sum = 3, remaining = 1 -> goes to lexicographically first arm ('ARM_A')
    const equalArms = [
      ...Array.from({ length: 10 }, (_, i) => ({ id: `c-${i}`, searchArm: 'ARM_C' })),
      ...Array.from({ length: 10 }, (_, i) => ({ id: `a-${i}`, searchArm: 'ARM_A' })),
      ...Array.from({ length: 10 }, (_, i) => ({ id: `b-${i}`, searchArm: 'ARM_B' })),
    ];
    const res = drawStratifiedRandomSample({
      candidates: equalArms,
      targetSize: 4,
      seed: 'tie-break-seed',
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.strata).toEqual([
        { arm: 'ARM_A', populationCount: 10, selectedCount: 2 },
        { arm: 'ARM_B', populationCount: 10, selectedCount: 1 },
        { arm: 'ARM_C', populationCount: 10, selectedCount: 1 },
      ]);
    }

    // Also test a stratum receiving 0 when N is very small (N=1 across 3 arms of different sizes)
    const diffRemainderArms = [
      ...Array.from({ length: 5 }, (_, i) => ({ id: `s1-${i}`, searchArm: 'S1' })),
      ...Array.from({ length: 3 }, (_, i) => ({ id: `s2-${i}`, searchArm: 'S2' })),
      ...Array.from({ length: 2 }, (_, i) => ({ id: `s3-${i}`, searchArm: 'S3' })),
    ];
    const resSmall = drawStratifiedRandomSample({
      candidates: diffRemainderArms,
      targetSize: 1,
      seed: 'small-n-seed',
    });
    expect(resSmall.ok).toBe(true);
    if (resSmall.ok) {
      expect(resSmall.value.strata).toEqual([
        { arm: 'S1', populationCount: 5, selectedCount: 1 },
        { arm: 'S2', populationCount: 3, selectedCount: 0 },
        { arm: 'S3', populationCount: 2, selectedCount: 0 },
      ]);
    }
  });

  it('maps criterion keys to exclusion and QA codes accurately', () => {
    expect(mapStage1KeyToExclusionCode('EC1')).toBe('EC-1');
    expect(mapStage1KeyToExclusionCode('EC2')).toBe('EC-2');
    expect(mapStage1KeyToExclusionCode('EC3')).toBe('EC-3');
    expect(mapStage2KeyToExclusionCode('EC4')).toBe('EC-4');
    expect(mapStage3KeyToQaCode('QA8')).toBe('QA-8');
    expect(mapCriterionKeyToExclusionCode('EC1')).toBe('EC-1');
    expect(mapCriterionKeyToExclusionCode('EC9')).toBe('EC-9');
  });
});
