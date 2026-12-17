import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { deriveCodingVariablesV2 } from '@/domain/coding/derive-v2';
import type { CodingDerivedVariables, Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { computeCohortSummary, formatCohortPartStatus } from '@/domain/visual/cohort';
import { listGhostParts } from '@/domain/visual/completeness';
import { buildSceneModel } from '@/domain/visual/scene-model';
import { parseAnatomyTemplateYaml } from '@/domain/visual/template-schema';

function loadRepoFile(relPath: string): string {
  const direct = path.resolve(process.cwd(), relPath);
  const full = fs.existsSync(direct) ? direct : path.resolve(process.cwd(), '..', relPath);
  return fs.readFileSync(full, 'utf8');
}

const templateRes = parseAnatomyTemplateYaml(loadRepoFile('templates/edge-dt-anatomy.v1.yaml'));
if (!templateRes.ok) throw new Error(templateRes.error);
const TEMPLATE = templateRes.value;
const CODEBOOK = JSON.parse(loadRepoFile('docs/codebook_v2_draft.json')) as CodebookDef;

function makeSceneFromPayload(
  payload: Stage4Payload,
  overrides?: {
    recordId?: string;
    qaBand?: string | null;
    companionRecordIds?: string[];
    derived?: Partial<CodingDerivedVariables>;
  }
) {
  const derived = {
    ...deriveCodingVariablesV2(payload, CODEBOOK),
    ...(overrides?.derived ?? {}),
  };
  return buildSceneModel({
    recordId: overrides?.recordId ?? 'rec-00000001',
    shortId: '00000001',
    citationKey: 'Smith2026',
    title: 'Edge Twin Study',
    year: 2026,
    codingId: 'cod-1',
    coderType: 'HUMAN',
    codebookVersion: '2.3.0',
    payload,
    derived,
    qaBand: overrides?.qaBand !== undefined ? overrides.qaBand : 'HIGH',
    companionRecordIds: overrides?.companionRecordIds ?? [],
    template: TEMPLATE,
    templateFileName: 'edge-dt-anatomy.v1.yaml',
    templateSha256: 'sha256-tpl',
  });
}

describe('M5.52a SceneModel truth, completeness, pulse, and cohort rules', () => {
  it('maps coded fields to primitives with verbatim evidence, deduplicates HIL rack, and respects pulse rules', () => {
    const payload: Stage4Payload = {
      evidence: [
        { id: 'E1', quote: 'Real EV motor drive on bench.', location: 'Sec 3.1' },
        { id: 'E2', quote: 'STM32H7 MCU executes the twin.', location: 'Sec 3.2' },
        { id: 'E3', quote: 'dSPACE HIL simulator emulates load.', location: 'Sec 3.2' },
        { id: 'E4', quote: 'EKF state estimator updated online.', location: 'Sec 4.1' },
        { id: 'E5', quote: 'CAN bus at 500 kbps.', location: 'Sec 3.3' },
        { id: 'E6', quote: 'Cycle time 2.5 ms measured.', location: 'Table II' },
        { id: 'E7', quote: 'Memory 128 kB on PC host.', location: 'Table II' },
        { id: 'E8', quote: 'Dimensions 80x50 mm.', location: 'Sec 3.1' },
        { id: 'E9', quote: 'Continuous 48 h test.', location: 'Sec 5.1' },
      ],
      fields: {
        physical_twin_type: { codes: ['PARTLY_EMULATED'], evidence_ids: ['E1'] },
        domain: { codes: ['ENERGY', 'MOBILITY'], evidence_ids: ['E1'] },
        hardware_units: {
          status: 'CODED',
          items: [
            { unit_id: 'H1', model_verbatim: 'STM32H743', tier: 'MCU', role: 'TWIN_HOST', evidence_ids: ['E2'] },
            { unit_id: 'H2', model_verbatim: 'dSPACE SCALEXIO', tier: 'RT_SIM', role: 'PLANT_EMULATOR', evidence_ids: ['E3'] },
            { unit_id: 'H3', model_verbatim: 'ADC Sensor', tier: 'MCU', role: 'SENSING', evidence_ids: ['E2'] },
            { unit_id: 'H4', model_verbatim: 'Cloud Server', tier: 'CLOUD', role: 'NON_TWIN_COMPUTE', evidence_ids: ['E5'] },
          ],
        },
        models: {
          status: 'CODED',
          items: [
            { name_verbatim: 'EKF', family: 'ESTIMATOR', function: 'STATE_ESTIMATION', role: 'DEPLOYED', device_ref: 'H1', model_update: 'UPDATED_ON_EDGE', evidence_ids: ['E4'] },
            { name_verbatim: 'YOLO', family: 'NN_CNN', function: 'PERCEPTION', role: 'SUPPORTING', device_ref: 'H4', model_update: 'STATIC', evidence_ids: ['E4'] },
            { name_verbatim: 'Baseline MLP', family: 'NN_MLP', function: 'FORECAST', role: 'BASELINE', device_ref: 'NA', model_update: 'STATIC', evidence_ids: ['E4'] },
          ],
        },
        topology: { codes: ['EDGE_CLOUD'], evidence_ids: ['E5'] },
        protocols: { status: 'CODED', items: [{ name_verbatim: 'CAN', layer: 'LINK', evidence_ids: ['E5'] }] },
        actuation: { codes: ['AUTO'], evidence_ids: ['E1'] },
        runtime_measurements: {
          status: 'CODED',
          items: [
            { dimension: 'LATENCY', metric_type: 'LAT_CYCLE', metric_verbatim: 'Control cycle', value: '2.5', unit: 'ms', statistic: 'MEAN', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', deployed: true, location: 'Table II', evidence_ids: ['E6'] },
            { dimension: 'LATENCY', metric_type: 'LAT_E2E', metric_verbatim: 'E2E', value: '5', unit: 'ms', statistic: 'MAX', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', deployed: false, location: 'Table II', evidence_ids: ['E6'] },
            { dimension: 'MEMORY', metric_type: 'MEM_RAM', metric_verbatim: 'RAM', value: '128', unit: 'kB', statistic: 'MAX', scope: 'DEVICE', measured_on: 'HOST', phase: 'RUNTIME', device_ref: 'H4', location: 'Table II', evidence_ids: ['E7'] },
          ],
        },
        power_source: { codes: ['VEHICLE'], evidence_ids: ['E1'] },
        test_setting: { codes: ['HIL'], evidence_ids: ['E3'] },
        data_model: { codes: ['BINARY_SCHEMA'], evidence_ids: ['E5'] },
        physical_footprint: { status: 'CODED', items: [{ kind: 'SIZE', value: '80x50', unit: 'mm', device_ref: 'H1', location: 'Sec 3.1', evidence_ids: ['E8'] }] },
        trial_duration: { status: 'CODED', value: '48', unit: 'h', single_run: false, location: 'Sec 5.1', evidence_ids: ['E9'] },
      },
    };

    const scene = makeSceneFromPayload(payload, { companionRecordIds: ['comp-12345678'] });
    const asset = scene.nodes.find((n) => n.id === 'asset-main');
    expect(asset?.style).toBe('split');
    expect(asset?.shape).toBe('vehicle'); // MOBILITY > ENERGY in YAML priority
    expect(asset?.domainLabels).toEqual(['ENERGY', 'MOBILITY']);
    // HIL rack deduplicated because H2 has role PLANT_EMULATOR
    expect(scene.nodes.some((n) => n.id === 'asset-hil-rack')).toBe(false);
    // BASELINE omitted, SUPPORTING dimmed, DEPLOYED lit with loop
    expect(scene.nodes.filter((n) => n.kind === 'model')).toHaveLength(2);
    expect(scene.nodes.find((n) => n.label === 'EKF')?.hasUpdateLoop).toBe(true);
    expect(scene.nodes.find((n) => n.label === 'YOLO')?.dimmed).toBe(true);
    // Outer band for CLOUD non-plant-emulator
    expect(scene.nodes.find((n) => n.id === 'device-H4')?.band).toBe('outer');
    // Rings: LATENCY=R, MEMORY=M (with reasons), ENERGY/THERMAL/NETWORK/COMPUTE_UTIL=N
    expect(scene.rings.find((r) => r.dimension === 'LATENCY')?.status).toBe('R');
    expect(scene.rings.find((r) => r.dimension === 'MEMORY')?.status).toBe('M');
    expect(scene.rings.find((r) => r.dimension === 'MEMORY')?.values[0]?.reasons).toContain('MEASURED_ON_HOST');
    expect(scene.rings.find((r) => r.dimension === 'ENERGY')?.label).toBe('ENERGY: not reported');
    // Pulse from 2.5 ms LAT_CYCLE R
    expect(scene.pulse.active).toBe(true);
    expect(scene.pulse.sourceMetricType).toBe('LAT_CYCLE');
    expect(scene.pulse.verbatimLabel).toBe('2.5 ms');
    // Badges including trial_duration and companion
    expect(scene.badges.find((b) => b.field === 'trial_duration')?.value).toBe('48 h');
    expect(scene.badges.find((b) => b.field === 'companion_record_ids')?.value).toBe('12345678');
    // Completeness: 4 N rings are ghost parts; no banned wording
    expect(listGhostParts(scene.completeness)).toEqual([
      'vitals.ENERGY',
      'vitals.THERMAL',
      'vitals.NETWORK',
      'vitals.COMPUTE_UTIL',
    ]);
    for (const c of scene.completeness) {
      expect(c.statusText).not.toMatch(/missing|bad/i);
    }
  });

  it('handles NR/ghost fallbacks, unassigned model socket, standalone HIL rack, and non-scalar/Hz pulse', () => {
    const payload: Stage4Payload = {
      evidence: [{ id: 'E1', quote: 'Unassigned model.', location: 'Sec 2' }],
      fields: {
        physical_twin_type: { codes: ['NR'], evidence_ids: [] },
        domain: { codes: ['CIVIL'], evidence_ids: [] },
        hardware_units: {
          status: 'CODED',
          items: [
            { unit_id: '', model_verbatim: 'NR', tier: 'NR', role: 'NR', evidence_ids: [] },
            { unit_id: 'H2', model_verbatim: 'OPAL-RT', tier: 'RT_SIM', role: 'TWIN_HOST', evidence_ids: [] },
          ],
        },
        models: {
          status: 'CODED',
          items: [
            { name_verbatim: 'NN', family: 'NN_MLP', function: 'FORECAST', role: 'DEPLOYED', device_ref: 'NR', model_update: 'STATIC', evidence_ids: ['E1'] },
          ],
        },
        topology: { codes: ['FOG_CENTRED'], evidence_ids: [] },
        actuation: { codes: ['ADVISORY'], evidence_ids: [] },
        runtime_measurements: {
          status: 'CODED',
          items: [
            { dimension: 'LATENCY', metric_type: 'LAT_CYCLE', metric_verbatim: 'Range', value: '58-60', unit: 'µs', statistic: 'RANGE', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H2', location: 'Sec 4', evidence_ids: [] },
          ],
        },
        power_source: { codes: ['NR'], evidence_ids: [] },
        test_setting: { codes: ['HIL'], evidence_ids: [] },
        data_model: { codes: ['NR'], evidence_ids: [] },
        trial_duration: { status: 'CODED', value: '', unit: '', single_run: true, location: 'Sec 4', evidence_ids: [] },
      },
    };

    const scene = makeSceneFromPayload(payload, { qaBand: null });
    expect(scene.nodes.find((n) => n.id === 'asset-main')?.shape).toBe('building'); // CIVIL -> building
    expect(scene.nodes.find((n) => n.id === 'asset-main')?.style).toBe('ghost');
    expect(scene.nodes.some((n) => n.id === 'asset-hil-rack')).toBe(true); // hil_flag true, no PLANT_EMULATOR
    expect(scene.nodes.find((n) => n.id === 'device-H2')?.band).toBe('outer'); // RT_SIM TWIN_HOST in outer band
    expect(scene.nodes.find((n) => n.id === 'device-unassigned')?.label).toBe('device not reported');
    expect(scene.nodes.find((n) => n.id === 'model-1')?.parentId).toBe('device-unassigned');
    expect(scene.links.some((l) => l.to === 'device-H2' && l.zone === 'digital_outer')).toBe(true);
    expect(scene.nodes.some((n) => n.id === 'person-operator')).toBe(true);
    expect(scene.badges.find((b) => b.field === 'trial_duration')?.value).toBe('Single run');
    expect(scene.badges.find((b) => b.field === 'qa_band')?.status).toBe('N');
  });

  it('handles empty coding, HUMAN actuation, NR topology/actuation, AGRI_CEA/AGRI_OTHER, and Hz pulse rejection', () => {
    const emptyPayload: Stage4Payload = {
      evidence: [],
      fields: {
        domain: { codes: ['AGRI_OTHER'], evidence_ids: [] },
        topology: { codes: ['NR'], evidence_ids: [] },
        actuation: { codes: ['HUMAN'], evidence_ids: [] },
        runtime_measurements: {
          status: 'CODED',
          items: [
            { dimension: 'LATENCY', metric_type: 'LAT_CYCLE', value: '100', unit: 'Hz', statistic: 'MEAN', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', location: 'Sec 4', evidence_ids: [] },
          ],
        },
        hardware_units: {
          status: 'CODED',
          items: [{ unit_id: 'H1', model_verbatim: 'RPi 4', tier: 'SBC', role: 'TWIN_HOST', evidence_ids: [] }],
        },
        trial_duration: { status: 'NR', value: '', unit: '', single_run: false, location: '', evidence_ids: [] },
      },
    };
    const scene = makeSceneFromPayload(emptyPayload);
    expect(scene.nodes.find((n) => n.id === 'asset-main')?.shape).toBe('box'); // AGRI_OTHER -> box, never greenhouse
    expect(scene.nodes.some((n) => n.id === 'band-nr')).toBe(true);
    expect(scene.links.some((l) => l.id === 'link-person-asset')).toBe(true);
    expect(scene.pulse.active).toBe(false); // Hz not inverted
    expect(scene.pulse.verbatimLabel).toBe('100 Hz');
    expect(scene.badges.find((b) => b.field === 'trial_duration')?.status).toBe('N');

    const minimalScene = makeSceneFromPayload({ evidence: [], fields: {} });
    expect(minimalScene.nodes.some((n) => n.id === 'host-unassigned')).toBe(true);
    expect(minimalScene.links.some((l) => l.id === 'link-actuation-nr')).toBe(true);
    expect(minimalScene.pulse.verbatimLabel).toBe('no measured loop time');

    const cohort = computeCohortSummary([scene, minimalScene]);
    expect(cohort.totalStudies).toBe(2);
    expect(cohort.rmnCounts.find((d) => d.dimension === 'LATENCY')).toEqual({ dimension: 'LATENCY', R: 1, M: 0, N: 1 });
    expect(formatCohortPartStatus('R')).toBe('reported');
    expect(formatCohortPartStatus('M')).toBe('mentioned (not R)');
    expect(formatCohortPartStatus('N')).toBe('not reported');
  });
});
