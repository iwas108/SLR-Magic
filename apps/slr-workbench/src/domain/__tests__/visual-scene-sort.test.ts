import { describe, expect, it } from 'vitest';
import type { SceneModel } from '../visual/scene-model';
import { sortAnatomyScenes } from '../visual/scene-sort';

function makeMockScene(overrides: {
  recordId: string;
  citationKey: string;
  year?: number | null;
  qaTotal?: number | null;
  qaBand?: string | null;
  badgeQaBand?: string | null;
  reportedRings?: number;
}): SceneModel {
  const rCount = overrides.reportedRings === undefined ? 0 : overrides.reportedRings;
  return {
    recordId: overrides.recordId,
    shortId: overrides.recordId.slice(-8),
    citationKey: overrides.citationKey,
    title: overrides.citationKey,
    year: overrides.year === undefined ? 2025 : overrides.year,
    templateId: 'edge-dt-anatomy',
    templateVersion: '2.0.0',
    templateFileName: 'edge-dt-anatomy.v2.yaml',
    templateSha256: 'sha',
    codebookVersion: '2.3.0',
    codingId: 'cod-1',
    coderType: 'HUMAN',
    qaTotal: overrides.qaTotal === undefined ? null : overrides.qaTotal,
    qaBand: overrides.qaBand === undefined ? null : overrides.qaBand,
    nodes: [],
    links: [],
    rings: Array.from({ length: 6 }, (_, i) => ({
      id: `ring-${i}`,
      hostId: 'device-H1',
      dimension: `DIM_${i}`,
      status: i < rCount ? 'R' : 'N',
      style: i < rCount ? 'lit' : 'empty_socket',
      label: `DIM_${i}`,
      values: [],
    })),
    badges: overrides.badgeQaBand
      ? [{ id: 'badge-qa_band', field: 'qa_band', zone: 'digital_edge', label: 'QA', value: overrides.badgeQaBand, status: 'R', evidence: [] }]
      : [],
    completeness: [],
    companions: [],
    pulse: { active: false, periodMs: 2000, sourceMetricType: null, verbatimLabel: 'no measured loop time' },
  };
}

describe('sortAnatomyScenes', () => {
  const sHigh8 = makeMockScene({ recordId: 'r1', citationKey: 'Alpha2026', year: 2026, qaTotal: 8, qaBand: 'HIGH', reportedRings: 4 });
  const sHigh65 = makeMockScene({ recordId: 'r2', citationKey: 'Beta2024', year: 2024, qaTotal: 6.5, qaBand: 'HIGH', reportedRings: 6 });
  const sMod5 = makeMockScene({ recordId: 'r3', citationKey: 'Gamma2025', year: 2025, qaTotal: 5, qaBand: 'MODERATE', reportedRings: 2 });
  const sLow2 = makeMockScene({ recordId: 'r4', citationKey: 'Delta2023', year: 2023, qaTotal: 2, qaBand: 'LOW', reportedRings: 1 });
  const sBandOnlyHigh = makeMockScene({ recordId: 'r5', citationKey: 'Eps2022', year: null, qaTotal: null, qaBand: null, badgeQaBand: 'HIGH', reportedRings: 2 });
  const sBandOnlyLow = makeMockScene({ recordId: 'r6', citationKey: 'Zeta2021', year: 2021, qaTotal: null, qaBand: 'LOW', reportedRings: 2 });
  const sBandUnknown = makeMockScene({ recordId: 'r7', citationKey: 'Eta2020', year: null, qaTotal: null, qaBand: 'OTHER', reportedRings: 0 });
  const sUnassessed = makeMockScene({ recordId: 'r8', citationKey: 'Theta2019', year: 2019, qaTotal: null, qaBand: null, reportedRings: 0 });
  const sTie8 = makeMockScene({ recordId: 'r9', citationKey: 'Aardvark2026', year: 2026, qaTotal: 8, qaBand: 'HIGH', reportedRings: 4 });

  it('preserves original order for default sort', () => {
    const input = [sLow2, sHigh8, sUnassessed];
    const sorted = sortAnatomyScenes(input, 'default');
    expect(sorted.map((s) => s.recordId)).toEqual(['r4', 'r1', 'r8']);
    expect(sorted).not.toBe(input);
  });

  it('sorts by QA score descending with numeric scores first, band fallback, tiebreak, and unassessed last', () => {
    const sorted = sortAnatomyScenes(
      [sUnassessed, sBandUnknown, sLow2, sBandOnlyLow, sMod5, sHigh8, sBandOnlyHigh, sHigh65, sTie8],
      'qa_desc'
    );
    expect(sorted.map((s) => s.recordId)).toEqual([
      'r9', // 8.0 Aardvark
      'r1', // 8.0 Alpha
      'r2', // 6.5
      'r3', // 5.0
      'r4', // 2.0
      'r5', // null score, badge HIGH
      'r6', // null score, LOW
      'r7', // null score, unknown band (Eta)
      'r8', // null score, null band (Theta)
    ]);
  });

  it('sorts by QA score ascending while keeping unassessed studies at the end', () => {
    const sBandMod = makeMockScene({ recordId: 'r10', citationKey: 'Iota2022', qaTotal: null, qaBand: 'MODERATE' });
    const sorted = sortAnatomyScenes(
      [sUnassessed, sHigh8, sBandOnlyHigh, sBandMod, sLow2, sBandOnlyLow, sMod5],
      'qa_asc'
    );
    expect(sorted.map((s) => s.recordId)).toEqual([
      'r4', // 2.0
      'r3', // 5.0
      'r1', // 8.0
      'r6', // null score, LOW
      'r10', // null score, MODERATE
      'r5', // null score, HIGH
      'r8', // unassessed last
    ]);
    // Both ordering directions between band-only and unassessed
    expect(sortAnatomyScenes([sUnassessed, sBandOnlyHigh], 'qa_desc').map((s) => s.recordId)).toEqual(['r5', 'r8']);
    expect(sortAnatomyScenes([sBandOnlyHigh, sUnassessed], 'qa_desc').map((s) => s.recordId)).toEqual(['r5', 'r8']);
  });

  it('sorts by year descending with null years last and citationKey tiebreak', () => {
    const sorted = sortAnatomyScenes([sBandOnlyHigh, sLow2, sHigh8, sBandUnknown, sTie8], 'year_desc');
    expect(sorted.map((s) => s.recordId)).toEqual(['r9', 'r1', 'r4', 'r5', 'r7']);
  });

  it('sorts by reported vitals (R) descending with QA score tiebreak', () => {
    const sorted = sortAnatomyScenes([sLow2, sHigh8, sHigh65, sBandOnlyHigh, sMod5, sBandOnlyLow], 'vitals_desc');
    expect(sorted.map((s) => s.recordId)).toEqual([
      'r2', // 6 R
      'r1', // 4 R
      'r3', // 2 R, QA 5
      'r5', // 2 R, badge HIGH
      'r6', // 2 R, LOW
      'r4', // 1 R
    ]);
  });

  it('treats numeric QA score 0 as assessed (before null-score studies) in both directions', () => {
    const sZero = makeMockScene({ recordId: 'r0', citationKey: 'Zero2025', qaTotal: 0, qaBand: 'LOW' });
    expect(sortAnatomyScenes([sUnassessed, sBandOnlyHigh, sZero, sLow2], 'qa_desc').map((s) => s.recordId)).toEqual([
      'r4', // 2.0
      'r0', // 0.0 (numeric)
      'r5', // null score, badge HIGH
      'r8', // unassessed
    ]);
    expect(sortAnatomyScenes([sUnassessed, sBandOnlyHigh, sZero, sLow2], 'qa_asc').map((s) => s.recordId)).toEqual([
      'r0', // 0.0 (numeric lowest)
      'r4', // 2.0
      'r5', // null score, badge HIGH
      'r8', // unassessed
    ]);
    // Runtime legacy archive snapshot where qaTotal might be undefined
    const sUndef = { ...sUnassessed, recordId: 'r-undef', citationKey: 'Zzz2020', qaTotal: undefined as unknown as number | null };
    expect(sortAnatomyScenes([sUndef, sZero], 'qa_desc').map((s) => s.recordId)).toEqual(['r0', 'r-undef']);
  });
});
