import { describe, expect, it } from 'vitest';
import { computeStudyAnatomyDiff } from '../visual/scene-diff';
import type { SceneModel } from '../visual/scene-model';

function makeDiffScene(overrides: Partial<SceneModel> & { recordId: string }): SceneModel {
  return {
    recordId: overrides.recordId,
    shortId: overrides.shortId ?? overrides.recordId,
    citationKey: overrides.citationKey ?? overrides.recordId,
    title: overrides.title ?? `Study ${overrides.recordId}`,
    year: 2026,
    templateId: 'edge-dt-anatomy',
    templateVersion: '2.0.0',
    templateFileName: 'edge-dt-anatomy.v2.yaml',
    templateSha256: 'sha',
    codebookVersion: '2.3.0',
    codingId: `cod-${overrides.recordId}`,
    coderType: 'HUMAN',
    qaTotal: overrides.qaTotal !== undefined ? overrides.qaTotal : 6,
    qaBand: overrides.qaBand !== undefined ? overrides.qaBand : 'HIGH',
    nodes: overrides.nodes ?? [],
    links: [],
    rings: overrides.rings ?? [],
    badges: overrides.badges ?? [],
    completeness: overrides.completeness ?? [],
    companions: [],
    pulse: { active: false, periodMs: 2500, sourceMetricType: null, verbatimLabel: 'Not reported' },
    twinContext: overrides.twinContext,
  };
}

describe('visual/scene-diff', () => {
  it('computes QA delta, upgraded/downgraded/same vitals, set diffs, context rows, and completeness', () => {
    const left = makeDiffScene({
      recordId: 's1',
      qaTotal: 4,
      qaBand: 'MODERATE',
      nodes: [
        { id: 'd1', kind: 'device', zone: 'digital_edge', label: 'MCU', shape: 'box', style: 'solid', status: 'R', tier: 'MCU', evidence: [] },
        { id: 'd2', kind: 'device', zone: 'digital_edge', label: 'Host', shape: 'box', style: 'solid', status: 'R', evidence: [] },
        { id: 'm1', kind: 'model', zone: 'digital_edge', label: 'M1', shape: 'cylinder', sublabel: 'PHYSICS', style: 'solid', status: 'R', evidence: [] },
      ],
      rings: [
        {
          id: 'ring-lat', hostId: 'd1', dimension: 'LATENCY', status: 'M', style: 'translucent', label: 'LATENCY',
          values: [{ value: '10', unit: 'ms', rmn: 'M', reasons: [], evidence: { field: 'runtime_metrics', quote: '10 ms', location: 'S3' } }],
        },
        { id: 'ring-mem', hostId: 'd1', dimension: 'MEMORY', status: 'R', style: 'lit', label: 'MEMORY', values: [] },
      ],
      badges: [
        { id: 'b1', field: 'topology', zone: 'bridge', label: 'Topo', value: 'EDGE_ONLY', status: 'R', evidence: [{ field: 'topology', quote: 'edge only', location: 'S2' }] },
      ],
      completeness: [
        { part: 'physical_asset', label: 'Physical asset', status: 'R', statusText: 'reported' },
        { part: 'actuation', label: 'Actuation', status: 'N', statusText: 'not reported' },
      ],
      twinContext: {
        twinLabel: 'Left Twin',
        optimisation: ['QUANTISATION'],
        controlParadigm: 'ADVISORY',
        resourceBudgets: [],
        barriers: [{ id: 'bar-1', code: 'COMPUTE', zone: 'digital_edge', evidence: [] }],
        footprintItems: [],
        assetNatures: [],
        testSetting: 'LAB_BENCH',
        domainLabels: ['AGRI_CEA'],
        coreTriadR: false,
        accuracyOffTargetAfterOptimisation: false,
      },
    });

    const right = makeDiffScene({
      recordId: 's2',
      qaTotal: 8,
      qaBand: 'HIGH',
      nodes: [
        { id: 'd1', kind: 'device', zone: 'digital_edge', label: 'MCU', shape: 'box', style: 'solid', status: 'R', tier: 'MCU', evidence: [] },
        { id: 'd3', kind: 'device', zone: 'digital_edge', label: 'Jetson', shape: 'box', style: 'solid', status: 'R', tier: 'ACCEL', evidence: [] },
        { id: 'm2', kind: 'model', zone: 'digital_edge', label: 'M2', shape: 'sphere', sublabel: 'NN_CNN', style: 'solid', status: 'R', evidence: [] },
      ],
      rings: [
        {
          id: 'ring-lat', hostId: 'd1', dimension: 'LATENCY', status: 'R', style: 'lit', label: 'LATENCY',
          values: [{ value: '4', unit: 'ms', rmn: 'R', reasons: [], evidence: { field: 'runtime_metrics', quote: '4 ms', location: 'S4' } }],
        },
        { id: 'ring-mem', hostId: 'd1', dimension: 'MEMORY', status: 'N', style: 'empty_socket', label: 'MEMORY', values: [] },
        { id: 'ring-eng', hostId: 'd1', dimension: 'ENERGY', status: 'M', style: 'translucent', label: 'ENERGY', values: [] },
      ],
      badges: [
        { id: 'b1', field: 'topology', zone: 'bridge', label: 'Topo', value: 'EDGE_FOG', status: 'R', evidence: [] },
      ],
      completeness: [
        { part: 'physical_asset', label: 'Physical asset', status: 'R', statusText: 'reported' },
      ],
      twinContext: {
        twinLabel: 'Right Twin',
        optimisation: [],
        controlParadigm: 'CLOSED_LOOP',
        resourceBudgets: [],
        barriers: [],
        footprintItems: [],
        assetNatures: [],
        testSetting: 'FIELD',
        domainLabels: ['ENERGY'],
        coreTriadR: true,
        accuracyOffTargetAfterOptimisation: false,
      },
    });

    const diff = computeStudyAnatomyDiff(left, right);
    expect(diff.qaDelta).toEqual({
      leftTotal: 4,
      rightTotal: 8,
      delta: 4,
      leftBand: 'MODERATE',
      rightBand: 'HIGH',
      bandChanged: true,
    });
    expect(diff.summary).toEqual({
      upgradedVitals: 2,
      downgradedVitals: 1,
      differingContextFields: 6,
      sharedHardwareTiers: 1,
    });
    expect(diff.hardwareTiers).toEqual({
      shared: ['MCU'],
      leftOnly: ['NR'],
      rightOnly: ['ACCEL'],
    });
    expect(diff.modelFunctions.leftOnly).toEqual(['cylinder']);
    expect(diff.modelFamilies.rightOnly).toEqual(['NN_CNN']);
    expect(diff.completenessDeltas.map((c) => c.differs)).toEqual([false, false]);
  });

  it('handles missing QA totals, missing twinContext, and identical vitals', () => {
    const a = makeDiffScene({
      recordId: 'a',
      qaTotal: null,
      qaBand: null,
      rings: [
        { id: 'r1', hostId: 'd1', dimension: 'LATENCY', status: 'R', style: 'lit', label: 'LATENCY', values: [] },
        { id: 'r2', hostId: 'd1', dimension: 'NETWORK', status: 'M', style: 'translucent', label: 'NETWORK', values: [] },
      ],
      completeness: [{ part: 'physical_asset', label: 'Physical asset', status: 'R', statusText: 'reported' }],
      twinContext: {
        twinLabel: 'A', optimisation: [], controlParadigm: 'NR', resourceBudgets: [], barriers: [],
        footprintItems: [], assetNatures: [], testSetting: 'NR', domainLabels: [], coreTriadR: true, accuracyOffTargetAfterOptimisation: false,
      },
    });
    const b = makeDiffScene({
      recordId: 'b',
      qaTotal: 7,
      qaBand: 'HIGH',
      rings: [{ id: 'r1', hostId: 'd1', dimension: 'LATENCY', status: 'R', style: 'lit', label: 'LATENCY', values: [] }],
      completeness: [{ part: 'physical_asset', label: 'Physical asset', status: 'N', statusText: 'not reported' }],
    });

    const diff = computeStudyAnatomyDiff(a, b);
    expect(diff.qaDelta.delta).toBeNull();
    expect(diff.vitalDeltas[0]!.change).toBe('same');
    expect(diff.vitalDeltas[1]!.change).toBe('downgraded');
    expect(diff.completenessDeltas[0]!.differs).toBe(true);
    expect(diff.contextRows.some((c) => c.key === 'core_triad_r' && c.differs)).toBe(true);
    expect(computeStudyAnatomyDiff(b, b).contextRows.every((c) => !c.differs)).toBe(true);
  });
});
