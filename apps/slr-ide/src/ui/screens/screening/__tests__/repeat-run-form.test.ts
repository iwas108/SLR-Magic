import { describe, expect, it } from 'vitest';
import { resolveEffectiveMaxRecords } from '../useNewRunForm';

describe('Repeat-run form effectiveMaxRecords calculation (M5.8)', () => {
  it('computes 5% rounded up whatever value was in the field before', () => {
    // Researcher scenario: 7,158 primary records -> 5% is 357.9 -> rounded up is 358
    expect(resolveEffectiveMaxRecords('REPEAT_SAMPLE', '', 7158)).toBe(358);
    expect(resolveEffectiveMaxRecords('REPEAT_SAMPLE', '10', 7158)).toBe(358);
    expect(resolveEffectiveMaxRecords('REPEAT_SAMPLE', '50', 7158)).toBe(358);
    expect(resolveEffectiveMaxRecords('REPEAT_SAMPLE', '999', 7158)).toBe(358);

    // Edge cases:
    // 20 records -> 5% is 1.0 -> 1
    expect(resolveEffectiveMaxRecords('REPEAT_SAMPLE', '10', 20)).toBe(1);
    // 21 records -> 5% is 1.05 -> rounded up is 2
    expect(resolveEffectiveMaxRecords('REPEAT_SAMPLE', '10', 21)).toBe(2);
    expect(resolveEffectiveMaxRecords('REPEAT_SAMPLE', '999', 21)).toBe(2);
    // 1 record -> 5% is 0.05 -> rounded up is 1
    expect(resolveEffectiveMaxRecords('REPEAT_SAMPLE', '10', 1)).toBe(1);
    // 0 records -> undefined
    expect(resolveEffectiveMaxRecords('REPEAT_SAMPLE', '10', 0)).toBeUndefined();
  });

  it('preserves user input for RANDOM_SAMPLE and CUSTOM_LIMIT', () => {
    expect(resolveEffectiveMaxRecords('RANDOM_SAMPLE', '10', 7158)).toBe(10);
    expect(resolveEffectiveMaxRecords('RANDOM_SAMPLE', '25', 7158)).toBe(25);
    expect(resolveEffectiveMaxRecords('CUSTOM_LIMIT', '100', 7158)).toBe(100);
  });

  it('returns undefined for ALL_UNSCREENED and BENCHMARK_ONLY', () => {
    expect(resolveEffectiveMaxRecords('ALL_UNSCREENED', '10', 7158)).toBeUndefined();
    expect(resolveEffectiveMaxRecords('BENCHMARK_ONLY', '10', 7158)).toBeUndefined();
  });
});
