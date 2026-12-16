import { describe, expect, it } from 'vitest';
import { generateMethodsLogJson } from '../reporting/replication-bundle';
import { appendIndependentCoreValidationRows } from '../reporting/validation-results-independent-core';
import type { IndependentCoreCheckState, SampleRecord } from '../validation/types';

function mkSample(overrides?: Partial<SampleRecord>): SampleRecord {
  return {
    id: 'smp-1',
    projectId: 'p1',
    sampleType: 'STAGE4_INDEPENDENT_CORE',
    stage: 'STAGE_4',
    seed: 'stage4-independent-core-snowball',
    targetSize: 5,
    populationSize: 18,
    poolScope: 'OTHER_METHODS_ONLY',
    poolFrozenAt: '2026-11-29T10:00:00Z',
    createdAt: '2026-11-29T10:00:00Z',
    ...overrides,
  };
}

function mkBaseCheck(overrides?: Partial<IndependentCoreCheckState>): IndependentCoreCheckState {
  return {
    sample: null,
    defaultSeed: 'stage4-independent-core-snowball',
    pilotExcludedCount: 0,
    pilotExcludedRecords: [],
    manualExcludedRecords: [],
    excludedQueries: [],
    eligibleCandidates: [],
    members: [],
    activeCount: 5,
    withdrawnCount: 0,
    ineligibleActiveCount: 0,
    report: null,
    ...overrides,
  };
}

describe('validation-results-independent-core and methods_log D38 audit helpers', () => {
  it('handles null check, blind-locked active sample, unblinded metrics with null/numeric kappa, and superseded audit rows', () => {
    const collected: Array<Record<string, unknown>> = [];
    const addRow = (row: Record<string, unknown>) => collected.push(row);

    appendIndependentCoreValidationRows(null, addRow);
    expect(collected).toHaveLength(0);

    appendIndependentCoreValidationRows(
      mkBaseCheck({
        sample: mkSample({ poolScope: null, poolFrozenAt: null }),
        isBlindComplete: false,
      }),
      addRow
    );
    expect(collected[0]?.metric).toBe('Blind Lock Pending');
    expect(String(collected[0]?.cohort)).toContain('ALL_STAGE2_INCLUDES');

    collected.length = 0;
    appendIndependentCoreValidationRows(
      mkBaseCheck({
        sample: mkSample({ id: 'smp-active' }),
        poolFrozenAt: '2026-11-29T11:00:00Z',
        populationSha256: 'abc123',
        isBlindComplete: true,
        report: {
          totalSamplePapers: 5,
          pairedPapers: 5,
          pendingBlindPapers: 0,
          isBlindComplete: true,
          metrics: [
            {
              metricId: 'status_LATENCY',
              metricLabel: 'R/M/N: LATENCY',
              category: 'RMN_DIMENSION',
              n: 5,
              agreedCount: 5,
              agreementRate: 1,
              cohensKappa: 1,
              disagreementsCount: 0,
              status: 'VERIFIED',
            },
            {
              metricId: 'twin_host_tier_role',
              metricLabel: 'Hardware host tier + role',
              category: 'HARDWARE_HOST',
              n: 5,
              agreedCount: 4,
              agreementRate: 0.8,
              cohensKappa: null,
              disagreementsCount: 1,
              status: 'NEEDS_REVIEW',
            },
          ],
          disagreements: [],
        },
        supersededSamples: [
          {
            id: 'smp-old',
            seed: 'stage4-independent-core',
            targetSize: 5,
            populationSize: 86,
            poolScope: null,
            createdAt: '2026-11-25T00:00:00Z',
            supersededAt: '2026-11-29T09:00:00Z',
            supersededByDecision: null,
            supersededReason: null,
            activeCount: 5,
            withdrawnCount: 4,
            pairedPapers: 5,
            members: [],
          },
          {
            id: 'smp-old-d38',
            seed: 'stage4-independent-core',
            targetSize: 5,
            populationSize: 86,
            poolScope: 'ALL_STAGE2_INCLUDES',
            createdAt: '2026-11-25T00:00:00Z',
            supersededAt: '2026-11-29T09:00:00Z',
            supersededByDecision: 'D38',
            supersededReason: 'Exposed during R audit',
            activeCount: 5,
            withdrawnCount: 4,
            pairedPapers: 5,
            members: [],
          },
        ],
      }),
      addRow
    );

    expect(collected).toHaveLength(4);
    expect(String(collected[0]?.notes)).not.toContain('Kappa');
    expect(String(collected[1]?.notes)).not.toContain('Kappa');
    expect(collected[2]?.metric).toBe('Superseded sample (archived)');
    expect(collected[3]?.metric).toBe('Superseded sample (D38)');
    expect(String(collected[3]?.notes)).toContain('Exposed during R audit');

    collected.length = 0;
    appendIndependentCoreValidationRows(
      mkBaseCheck({
        sample: mkSample(),
        isBlindComplete: true,
        report: null,
      }),
      addRow
    );
    expect(collected).toHaveLength(0);
  });

  it('includes independentCoreCheckAudit in methods_log.json only when provided', () => {
    const withoutAudit = JSON.parse(generateMethodsLogJson([], [], undefined, null));
    expect(withoutAudit.independentCoreCheckAudit).toBeUndefined();

    const withAudit = JSON.parse(
      generateMethodsLogJson([], [], undefined, {
        preDrawBlindLockActive: true,
        preDrawBlindLockedCount: 14,
        activeSample: null,
        supersededSamples: [],
      })
    );
    expect(withAudit.independentCoreCheckAudit.preDrawBlindLockedCount).toBe(14);
  });
});
