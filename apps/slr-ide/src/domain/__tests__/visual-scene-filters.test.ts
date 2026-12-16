import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ANATOMY_FILTERS,
  filterAnatomyScenes,
  getActiveAnatomyFilterChips,
  hasActiveAnatomyFilters,
} from '../visual/scene-filters';
import type { SceneModel } from '../visual/scene-model';

function makeScene(overrides: Partial<SceneModel> & { recordId: string }): SceneModel {
  return {
    recordId: overrides.recordId,
    shortId: overrides.shortId ?? overrides.recordId.toUpperCase(),
    citationKey: overrides.citationKey ?? `${overrides.recordId}-key`,
    title: overrides.title ?? `Study ${overrides.recordId}`,
    year: overrides.year ?? 2026,
    templateId: 'edge-dt-anatomy',
    templateVersion: '2.0.0',
    templateFileName: 'edge-dt-anatomy.v2.yaml',
    templateSha256: 'abc123',
    codebookVersion: '2.3.0',
    codingId: `cod-${overrides.recordId}`,
    coderType: 'HUMAN',
    qaTotal: overrides.qaTotal ?? null,
    qaBand: overrides.qaBand ?? null,
    nodes: overrides.nodes ?? [],
    links: overrides.links ?? [],
    rings: overrides.rings ?? [],
    badges: overrides.badges ?? [],
    completeness: overrides.completeness ?? [],
    companions: [],
    pulse: { active: false, periodMs: 2500, sourceMetricType: null, verbatimLabel: 'Not reported' },
    twinContext: overrides.twinContext,
  };
}

describe('visual/scene-filters', () => {
  const s1 = makeScene({
    recordId: 'r1',
    title: 'Greenhouse Edge Twin',
    citationKey: 'Alpha2026',
    shortId: 'R1-SHORT',
    qaBand: 'HIGH',
    nodes: [
      { id: 'asset-1', kind: 'asset', zone: 'physical', label: 'Greenhouse', shape: 'cube', style: 'solid', status: 'R', domainLabels: ['AGRI_CEA'], evidence: [] },
      { id: 'dev-1', kind: 'device', zone: 'digital_edge', label: 'Jetson', shape: 'cube', style: 'solid', status: 'R', tier: 'ACCEL', evidence: [] },
      { id: 'mod-1', kind: 'model', zone: 'digital_edge', label: 'Surrogate', style: 'solid', status: 'R', shape: 'cylinder', role: 'DEPLOYED', parentId: 'dev-1', evidence: [] },
    ],
    rings: [{ id: 'ring-lat', hostId: 'dev-1', dimension: 'LATENCY', status: 'R', style: 'lit', label: 'LATENCY', values: [] }],
    completeness: [{ part: 'physical_asset', label: 'Physical asset', status: 'R', statusText: 'reported' }],
    twinContext: {
      twinLabel: 'Greenhouse twin',
      testSetting: 'FIELD',
      controlParadigm: 'CLOSED_LOOP',
      optimisation: [],
      resourceBudgets: [],
      barriers: [],
      footprintItems: [],
      assetNatures: [],
      domainLabels: ['AGRI_CEA'],
      coreTriadR: true,
      accuracyOffTargetAfterOptimisation: false,
    },
  });

  const s2 = makeScene({
    recordId: 'r2',
    title: 'Factory Twin',
    citationKey: 'Beta2025',
    shortId: 'R2-SHORT',
    qaBand: null,
    badges: [{ id: 'b-qa', field: 'qa_band', label: 'QA', value: 'MODERATE', status: 'R', zone: 'digital_edge', evidence: [] }],
    nodes: [
      { id: 'dev-2', kind: 'device', zone: 'digital_edge', label: 'Host', shape: 'cube', style: 'solid', status: 'R', evidence: [] },
      { id: 'mod-2-cand', kind: 'model', zone: 'digital_edge', label: 'Candidate', style: 'ghost', status: 'M', shape: 'box', role: 'CANDIDATE', parentId: 'dev-2', evidence: [] },
      { id: 'mod-2', kind: 'model', zone: 'digital_edge', label: 'Physics', style: 'solid', status: 'R', shape: 'box', role: 'DEPLOYED', parentId: 'dev-2', evidence: [] },
    ],
    rings: [{ id: 'ring-lat', hostId: 'dev-2', dimension: 'LATENCY', status: 'N', style: 'empty_socket', label: 'LATENCY', values: [] }],
    completeness: [{ part: 'physical_asset', label: 'Physical asset', status: 'N', statusText: 'not reported' }],
  });

  const s3 = makeScene({
    recordId: 'r3',
    title: 'Unscored Twin',
    citationKey: 'Gamma2024',
    shortId: 'R3-SHORT',
    qaBand: null,
    nodes: [
      { id: 'mod-orphan', kind: 'model', zone: 'digital_edge', label: 'Orphan', style: 'solid', status: 'R', shape: 'sphere', role: 'DEPLOYED', evidence: [] },
    ],
  });

  it('filters by domain, qaBand (including badge fallback & missing), coreTriadOnly, cohort predicates, and query', () => {
    expect(filterAnatomyScenes([s1, s2, s3], DEFAULT_ANATOMY_FILTERS)).toHaveLength(3);
    expect(filterAnatomyScenes([s1, s2, s3], { ...DEFAULT_ANATOMY_FILTERS, domain: 'AGRI_CEA' }).map((s) => s.recordId)).toEqual(['r1']);
    expect(filterAnatomyScenes([s1, s2, s3], { ...DEFAULT_ANATOMY_FILTERS, qaBand: 'HIGH' }).map((s) => s.recordId)).toEqual(['r1']);
    expect(filterAnatomyScenes([s1, s2, s3], { ...DEFAULT_ANATOMY_FILTERS, qaBand: 'MODERATE' }).map((s) => s.recordId)).toEqual(['r2']);
    expect(filterAnatomyScenes([s1, s2, s3], { ...DEFAULT_ANATOMY_FILTERS, coreTriadOnly: true }).map((s) => s.recordId)).toEqual(['r1']);
    expect(filterAnatomyScenes([s1, s2], { ...DEFAULT_ANATOMY_FILTERS, partFilter: { part: 'physical_asset', status: 'N' } }).map((s) => s.recordId)).toEqual(['r2']);
    expect(filterAnatomyScenes([s1, s2], { ...DEFAULT_ANATOMY_FILTERS, dimensionFilter: { dimension: 'LATENCY', status: 'R' } }).map((s) => s.recordId)).toEqual(['r1']);
    expect(filterAnatomyScenes([s1, s2], { ...DEFAULT_ANATOMY_FILTERS, tierFunctionFilter: { tier: 'ACCEL', func: 'cylinder' } }).map((s) => s.recordId)).toEqual(['r1']);
    expect(filterAnatomyScenes([s1, s2], { ...DEFAULT_ANATOMY_FILTERS, tierFunctionFilter: { tier: 'ACCEL', func: 'box' } })).toEqual([]);
    expect(filterAnatomyScenes([s1, s2, s3], { ...DEFAULT_ANATOMY_FILTERS, tierFunctionFilter: { tier: 'NR', func: 'sphere' } }).map((s) => s.recordId)).toEqual(['r3']);
    expect(filterAnatomyScenes([s1, s2], { ...DEFAULT_ANATOMY_FILTERS, query: 'greenhouse' }).map((s) => s.recordId)).toEqual(['r1']);
    expect(filterAnatomyScenes([s1, s2], { ...DEFAULT_ANATOMY_FILTERS, query: 'beta2025' }).map((s) => s.recordId)).toEqual(['r2']);
    expect(filterAnatomyScenes([s1, s2], { ...DEFAULT_ANATOMY_FILTERS, query: 'r2-short' }).map((s) => s.recordId)).toEqual(['r2']);
    expect(filterAnatomyScenes([s1, s2], { ...DEFAULT_ANATOMY_FILTERS, query: 'nomatch' })).toEqual([]);
  });

  it('tracks active state and builds removable filter chips', () => {
    expect(hasActiveAnatomyFilters(DEFAULT_ANATOMY_FILTERS)).toBe(false);
    expect(getActiveAnatomyFilterChips(DEFAULT_ANATOMY_FILTERS)).toEqual([]);

    const full = {
      query: 'edge',
      domain: 'AGRI_CEA',
      qaBand: 'HIGH' as const,
      coreTriadOnly: true,
      partFilter: { part: 'physical_asset', status: 'R' as const },
      dimensionFilter: { dimension: 'LATENCY', status: 'R' as const },
      tierFunctionFilter: { tier: 'ACCEL', func: 'cylinder' },
    };
    expect(hasActiveAnatomyFilters(full)).toBe(true);
    expect(getActiveAnatomyFilterChips(full)).toHaveLength(6);
  });
});
