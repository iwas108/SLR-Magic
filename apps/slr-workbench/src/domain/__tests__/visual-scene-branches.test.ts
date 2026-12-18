import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { computeCohortSummary } from '@/domain/visual/cohort';
import { computeStudyCompleteness } from '@/domain/visual/completeness';
import {
  getEntryEvidence,
  getMultiCodes,
  getSingleCode,
} from '@/domain/visual/scene-builders';
import { buildSceneModel } from '@/domain/visual/scene-model';
import { resolveEvidenceRefs, resolveVitalHostId } from '@/domain/visual/scene-vitals';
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
void CODEBOOK;

describe('M5.52a visual domain branch coverage', () => {
  it('covers helper edge cases (getSingleCode, getMultiCodes, getEntryEvidence, resolveEvidenceRefs, resolveVitalHostId)', () => {
    expect(getSingleCode(undefined)).toBe('NR');
    expect(getSingleCode({ codes: ['  '], evidence_ids: [] })).toBe('NR');
    expect(getSingleCode({ status: 'NR', items: [] })).toBe('NR');
    expect(getMultiCodes(undefined)).toEqual([]);
    expect(getEntryEvidence({ status: 'CODED', items: [] }, new Map(), 'f')).toEqual([]);
    expect(getEntryEvidence({ status: 'CODED', value: '1', location: 'Sec 1', evidence_ids: ['E1'] }, new Map([['E1', { id: 'E1', quote: 'q', location: '' }]]), 'f')).toEqual([
      { quote: 'q', location: 'Sec 1', field: 'f' },
    ]);
    expect(resolveEvidenceRefs(undefined, new Map([['E1', { id: 'E1', quote: 'q', location: '' }]]), 'f')).toEqual([]);
    expect(resolveEvidenceRefs(['MISSING', 'E1'], new Map([['E1', { id: 'E1', quote: 'q', location: '' }]]), 'f', 2)).toEqual([
      { quote: 'q', location: 'Not stated', field: 'f', itemIndex: 2 },
    ]);

    // Multiple edge hosts + non-edge fallback + empty unit_id + missing tier/unit_id
    expect(resolveVitalHostId([
      { unit_id: 'H1', tier: 'SBC', role: 'TWIN_HOST', evidence_ids: [] },
      { unit_id: 'H2', tier: 'MCU', role: 'TWIN_HOST', evidence_ids: [] },
    ], TEMPLATE)).toBe('device-H2');
    expect(resolveVitalHostId([{ unit_id: '', tier: 'CLOUD', role: 'TWIN_HOST', evidence_ids: [] }], TEMPLATE)).toBe('host-unassigned');
    expect(resolveVitalHostId([{ role: 'TWIN_HOST', evidence_ids: [] }], TEMPLATE)).toBe('host-unassigned');
  });

  it('covers remaining asset, device, model, pulse, completeness, badge, and cohort branches', () => {
    const customTemplate = {
      ...TEMPLATE,
      asset: {
        ...TEMPLATE.asset,
        shape_by_multi: { ...TEMPLATE.asset.shape_by_multi, priority: ['MANUF'], map: {} },
        attachments: [{ when: { hil_flag: true }, node: { kind: 'device' as const, shape: 'rt_rack', label: 'HIL' } }],
      },
      badges: [...TEMPLATE.badges, { field: 'power_source' }, { field: 'footprint_status' }],
      ideal_body: { ...TEMPLATE.ideal_body, parts: [...TEMPLATE.ideal_body.parts, 'unknown_custom_part', 'vitals.MISSING_DIM'] },
    };

    const payload: Stage4Payload = {
      evidence: [],
      fields: {
        physical_twin_type: { codes: ['UNKNOWN_CODE'], evidence_ids: [] },
        domain: { codes: ['MANUF', 'UNMAPPED_DOM'], evidence_ids: [] },
        hardware_units: {
          status: 'CODED',
          items: [
            { unit_id: 'H1', model_verbatim: '', tier: 'SBC', role: 'TWIN_HOST', evidence_ids: [] },
            { unit_id: 'H9', evidence_ids: [] },
            { evidence_ids: [] },
          ],
        },
        models: {
          status: 'CODED',
          items: [{ name_verbatim: '', family: '', function: 'CONTROL', role: 'DEPLOYED', device_ref: 'MISSING_REF', model_update: 'STATIC', evidence_ids: [] }],
        },
        runtime_measurements: {
          status: 'CODED',
          items: [
            { dimension: 'LATENCY', metric_type: 'LAT_E2E', metric_verbatim: '', value: '10', unit: 'ms', statistic: 'MAX', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', deployed: true, location: 'Sec 1', evidence_ids: [] },
            { dimension: 'LATENCY', metric_type: 'LAT_CYCLE', value: '500', unit: 'us', statistic: 'MAX', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', deployed: true, location: 'Sec 1', evidence_ids: [] },
            { dimension: 'LATENCY', metric_type: 'LAT_CYCLE', value: '250', unit: 'us', statistic: 'MEAN', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', deployed: true, location: 'Sec 1', evidence_ids: [] },
            { dimension: 'LATENCY', metric_type: 'LAT_CYCLE', value: '0', unit: 'ms', statistic: 'MEAN', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', deployed: false, location: 'Sec 1', evidence_ids: [] },
          ],
        },
        trial_duration: { status: 'CODED', value: '', unit: '', single_run: false, location: 'Sec 1', evidence_ids: [] },
        power_source: { codes: ['MAINS'], evidence_ids: [] },
      },
    };

    const scene = buildSceneModel({
      recordId: 'rec-branch',
      shortId: 'branch01',
      citationKey: 'B2026',
      title: 'Branch Test',
      year: null,
      codingId: 'c-b',
      coderType: 'AI',
      codebookVersion: '2.3.0',
      payload,
      derived: {
        status_LATENCY: 'R', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N',
        status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N',
        lowest_twin_tier: 'SBC', agri_label: 'Non-Agricultural', hil_flag: true, footprint_status: 'SIZE_MASS',
      },
      qaBand: 'MODERATE',
      qaMaxTotal: 6,
      companionRecordIds: [],
      template: customTemplate,
      templateFileName: 'edge-dt-anatomy.v1.yaml',
      templateSha256: 'sha',
      provenanceSummary: {
        sourceDbs: ['OpenAlex'], searchArm: 'DATABASE', stage1Decision: 'INCLUDE', stage1Actor: 'HUMAN',
        stage2Decision: 'INCLUDE', stage2Actor: 'HUMAN', fulltextState: 'AVAILABLE', qaBand: 'MODERATE', qaTotal: 4,
        codingStatus: 'VERIFIED', coderType: 'HUMAN',
      },
    });

    expect(scene.qaMaxTotal).toBe(6);
    expect(scene.provenanceSummary?.qaTotal).toBe(4);

    expect(scene.nodes.find((n) => n.id === 'asset-main')?.style).toBe('ghost');
    expect(scene.nodes.find((n) => n.id === 'asset-main')?.shape).toBe('box');
    expect(scene.nodes.find((n) => n.id === 'model-1')?.label).toBe('Model 1');
    expect(scene.nodes.find((n) => n.id === 'model-1')?.sublabel).toBeUndefined();
    expect(scene.pulse.active).toBe(true);
    expect(scene.pulse.sourceMetricType).toBe('LAT_CYCLE');
    expect(scene.badges.find((b) => b.field === 'trial_duration')?.value).toBe('Reported');

    // Completeness with ABSENT & models M & custom part
    const comp = computeStudyCompleteness({
      template: customTemplate,
      nodes: scene.nodes,
      rings: scene.rings,
      badges: scene.badges,
      topologyStatus: 'ABSENT',
      actuationStatus: 'N',
    });
    expect(comp.find((c) => c.part === 'topology')?.statusText).toBe('not applicable');
    expect(comp.find((c) => c.part === 'models')?.statusText).toBe('mentioned (not R)');
    expect(comp.find((c) => c.part === 'unknown_custom_part')?.statusText).toBe('not reported');

    // Cohort with ABSENT part, M ring, model with & without sublabel, and unparented model
    const cohort = computeCohortSummary([
      {
        ...scene,
        completeness: comp,
        rings: scene.rings.map((r, idx) => (idx === 0 ? { ...r, status: 'M' as const } : r)),
        nodes: [
          ...scene.nodes,
          { id: 'model-with-sub', kind: 'model', zone: 'digital_edge', shape: 'CONTROL', style: 'solid', label: 'M', sublabel: 'PHYSICS', role: 'DEPLOYED', parentId: 'device-H1', status: 'R', evidence: [] },
          { id: 'model-orphan', kind: 'model', zone: 'digital_edge', shape: 'CONTROL', style: 'ghost', label: 'Orphan', role: 'DEPLOYED', parentId: 'nonexistent', status: 'M', evidence: [] },
        ],
      },
    ]);
    expect(cohort.parts.find((p) => p.part === 'topology')?.reportedCount).toBe(0);
    expect(cohort.tierByFamily).toEqual([{ rowKey: 'SBC', colKey: 'PHYSICS', count: 1 }]);

    // 0 ms LAT_CYCLE R item (ms === null) + SENSING without protocols + measurement/footprint edge cases
    const negScene = buildSceneModel({
      recordId: 'rec-neg',
      shortId: 'neg00001',
      citationKey: 'N2026',
      title: 'Neg Pulse',
      year: 2026,
      codingId: 'c-neg',
      coderType: 'HUMAN',
      codebookVersion: '2.3.0',
      payload: {
        evidence: [{ id: 'E1', quote: 'Footprint 10 cm.', location: 'Sec 2' }],
        fields: {
          domain: { codes: undefined as unknown as string[], evidence_ids: [] },
          hardware_units: {
            status: 'CODED',
            items: [
              { unit_id: 'H1', model_verbatim: 'Sensor', tier: 'MCU', role: 'SENSING', evidence_ids: [] },
              { unit_id: 'H2', model_verbatim: 'Host', tier: 'SBC', role: 'TWIN_HOST', evidence_ids: [] },
              { unit_id: 'H9', evidence_ids: [] },
            ],
          },
          models: {
            status: 'CODED',
            items: [
              { name_verbatim: 'M1', family: 'ML', function: 'CONTROL', role: 'DEPLOYED', device_ref: 'H2', evidence_ids: [] },
              { name_verbatim: 'M2', family: 'NN', function: 'FORECAST', role: 'DEPLOYED', device_ref: 'H2', evidence_ids: [] },
              { evidence_ids: [] },
            ],
          },
          protocols: { status: 'CODED', items: [{ evidence_ids: [] }] },
          physical_footprint: { status: 'NR', items: [] },
          trial_duration: { value: '5', evidence_ids: [] },
          runtime_measurements: {
            status: 'CODED',
            items: [
              { dimension: 'LATENCY', metric_type: 'LAT_CYCLE', value: '58-60', unit: 'ms', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H2', location: 'Sec 1', evidence_ids: [] },
              { dimension: 'MEMORY', evidence_ids: [] },
              { evidence_ids: [] },
            ],
          },
        },
      },
      derived: {
        status_LATENCY: 'R', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N',
        status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N',
        lowest_twin_tier: 'SBC', agri_label: 'Non-Agricultural', hil_flag: false,
      },
      qaBand: 'HIGH',
      companionRecordIds: [],
      template: customTemplate,
      templateFileName: 'edge-dt-anatomy.v1.yaml',
      templateSha256: 'sha',
    });
    expect(negScene.pulse.active).toBe(false);
    expect(negScene.links.some((l) => l.id === 'link-asset-sensing' && l.status === 'N')).toBe(true);
    expect(negScene.badges.find((b) => b.field === 'footprint_status')?.status).toBe('N');
    expect(negScene.badges.find((b) => b.field === 'trial_duration')?.value).toBe('5');
    expect(computeCohortSummary([negScene]).tierByFunction.length).toBeGreaterThanOrEqual(2);

    // Empty trial_duration object + TEMPLATE attachment dedupe with unit lacking role
    const emptyTdScene = buildSceneModel({
      recordId: 'rec-td',
      shortId: 'td000001',
      citationKey: 'T2026',
      title: 'TD',
      year: 2026,
      codingId: 'c-td',
      coderType: 'HUMAN',
      codebookVersion: '2.3.0',
      payload: {
        evidence: [],
        fields: {
          hardware_units: {
            status: 'CODED',
            items: [
              { unit_id: 'H9', evidence_ids: [] },
              { unit_id: 'H10', tier: 'SBC', role: 'TWIN_HOST', evidence_ids: [] },
            ],
          },
          trial_duration: { unit: 'h', status: 'CODED', evidence_ids: [] },
          runtime_measurements: {
            status: 'CODED',
            items: [
              { dimension: 'LATENCY', metric_type: 'LAT_E2E', value: '12', unit: 'ms', deployed: false, scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H10', location: 'Sec 1', evidence_ids: [] },
              { dimension: 'LATENCY', metric_type: 'LAT_CYCLE', value: '10', unit: 'ms', deployed: false, statistic: 'MAX', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H10', location: 'Sec 1', evidence_ids: [] },
              { dimension: 'LATENCY', metric_type: 'LAT_CYCLE', value: '11', unit: 'ms', deployed: false, scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H10', location: 'Sec 1', evidence_ids: [] },
              { dimension: 'LATENCY', metric_type: 'LAT_CYCLE', value: '13', unit: 'ms', deployed: false, statistic: 'MIN', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H10', location: 'Sec 1', evidence_ids: [] },
            ],
          },
        },
      },
      derived: {
        status_LATENCY: 'R', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N',
        status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N',
        lowest_twin_tier: 'NR', agri_label: 'Non-Agricultural', hil_flag: true,
      },
      qaBand: null,
      companionRecordIds: [],
      template: TEMPLATE,
      templateFileName: 'edge-dt-anatomy.v1.yaml',
      templateSha256: 'sha',
    });
    expect(emptyTdScene.badges.find((b) => b.field === 'trial_duration')?.value).toBe('Reported');
    expect(emptyTdScene.pulse.verbatimLabel).toBe('11 ms');

    const nrTdScene = buildSceneModel({
      ...emptyTdScene,
      recordId: 'rec-td-nr',
      payload: {
        evidence: [],
        fields: {
          hardware_units: { status: 'CODED', items: [{ unit_id: 'H10', tier: 'SBC', role: 'TWIN_HOST', evidence_ids: [] }] },
          trial_duration: { unit: 'h', evidence_ids: [] },
          runtime_measurements: {
            status: 'CODED',
            items: [{ dimension: 'LATENCY', metric_type: 'LAT_CYCLE', value: '0', unit: 'ms', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H10', location: 'Sec 1', evidence_ids: [] }],
          },
        },
      },
      derived: {
        status_LATENCY: 'R', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N',
        status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N',
        lowest_twin_tier: 'NR', agri_label: 'Non-Agricultural', hil_flag: false,
      },
      qaBand: null,
      companionRecordIds: [],
      template: TEMPLATE,
      templateFileName: 'edge-dt-anatomy.v1.yaml',
      templateSha256: 'sha',
    });
    expect(nrTdScene.badges.find((b) => b.field === 'trial_duration')?.value).toBe('not reported');
    expect(nrTdScene.pulse.active).toBe(false);
  });
});
