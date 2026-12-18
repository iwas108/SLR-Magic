import { describe, expect, it } from 'vitest';
import {
  extractTwinHostTierRoleSignature,
  matchExclusionQueries,
} from '@/domain/validation/independent-core-check';
import { planIndependentCoreReplacements } from '@/domain/validation/independent-core-replacement';

describe('Stage 14: Domain Coverage Branches (Independent Core Check & Replacement)', () => {
  it('handles blank queries, ambiguous matches, pilot matches, and unmatched queries in matchExclusionQueries', () => {
    const candidates = [
      { id: 'c1', shortId: 's1', authors: 'A', title: 'Shared Edge Twin', venue: 'V', doi: null, year: 2024 },
      { id: 'c2', shortId: 's2', authors: 'B', title: 'Shared Cloud Twin', venue: 'V', doi: null, year: 2024 },
    ];
    const pilotExcluded = [
      { id: 'p1', shortId: 'p1', authors: 'C', title: 'Pilot-Only Paper', venue: 'V', doi: null, year: 2023 },
    ];
    const res = matchExclusionQueries(candidates, ['   ', 'shared', 'pilot-only', 'nonexistent'], pilotExcluded);
    expect(res.ambiguousQueries).toHaveLength(1);
    expect(res.ambiguousQueries[0]?.matches).toHaveLength(2);
    expect(res.alreadyInPilot).toHaveLength(1);
    expect(res.unmatchedQueries).toEqual(['nonexistent']);
  });

  it('sorts known tiers, custom tiers lexicographically, and NR fallback in extractTwinHostTierRoleSignature', () => {
    expect(extractTwinHostTierRoleSignature({ fields: {} } as never)).toBe('NONE');
    const sig = extractTwinHostTierRoleSignature({
      fields: {
        hardware_units: {
          status: 'CODED',
          items: [
            { role: 'TWIN_HOST', tier: 'CUSTOM_Z' },
            { role: 'TWIN_HOST', tier: 'CUSTOM_A' },
            { role: 'TWIN_HOST', tier: '' },
            { role: 'SENSOR', tier: 'MCU' },
            { role: 'TWIN_HOST', tier: 'MCU' },
          ],
        },
      },
    } as never);
    expect(sig).toBe('MCU:TWIN_HOST; CUSTOM_A:TWIN_HOST; CUSTOM_Z:TWIN_HOST; NR:TWIN_HOST');
  });

  it('plans overflow replacements when base population is exhausted', () => {
    const res = planIndependentCoreReplacements({
      seed: 'seed-overflow-1',
      targetSize: 3,
      existingMembers: [{ recordId: 'r1', sampleOrder: 1 } as never],
      existingWithdrawals: [],
      existingReplacements: [],
      basePopulationRecordIds: ['r1', 'r2'],
      currentStage2IncludeIds: ['r2', 'r_overflow_1', 'r_overflow_2'],
      pilotExcludedRecordIds: [],
      manualExcludedRecordIds: [],
      ineligibilityReasonByRecordId: new Map(),
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.withdrawals).toHaveLength(1);
    expect(res.value.replacements).toHaveLength(3);
    expect(res.value.shortfall).toBe(0);
  });
});
