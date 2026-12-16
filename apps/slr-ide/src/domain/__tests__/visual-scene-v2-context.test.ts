import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { deriveCodingVariablesV2 } from '@/domain/coding/derive-v2';
import type { Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { buildSceneModel } from '../visual/scene-model';
import { parseAnatomyTemplateYaml } from '../visual/template-schema';

function loadRepoFile(relPath: string): string {
  const direct = path.resolve(process.cwd(), relPath);
  const full = fs.existsSync(direct) ? direct : path.resolve(process.cwd(), '..', relPath);
  return fs.readFileSync(full, 'utf8');
}

const codebook = JSON.parse(loadRepoFile('docs/codebook_v2_draft.json')) as CodebookDef;
const v2Tpl = parseAnatomyTemplateYaml(loadRepoFile('templates/edge-dt-anatomy.v2.yaml'));
if (!v2Tpl.ok) throw new Error(v2Tpl.error);

describe('M5.53 Visual v2 context, protocol layers, gateways, and off-edge updates', () => {
  it('maps all v2 context fields, barrier zones, resource budget hints, multiple sensing units, and gateways', () => {
    const payload: Stage4Payload = {
      evidence: [
        { id: 'E1', quote: 'Greenhouse twin on Jetson Nano with MQTT.', location: 'Sec 3' },
        { id: 'E2', quote: 'Latency 4 ms, RAM 128 MB, Power 5 W.', location: 'Table 2' },
      ],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] },
        physical_twin_type: { codes: ['PARTLY_EMULATED'], evidence_ids: ['E1'] },
        domain: { codes: ['AGRI_CEA'], evidence_ids: ['E1'] },
        hardware_units: {
          status: 'CODED',
          items: [
            { unit_id: 'H1', model_verbatim: 'Jetson Nano', spec_verbatim: '4 GB RAM', cost_verbatim: 'USD 99', tier: 'ACCEL', role: 'TWIN_HOST', evidence_ids: ['E1'] },
            { unit_id: 'H2', model_verbatim: 'DHT22 node', tier: 'MCU', role: 'SENSING', evidence_ids: ['E1'] },
            { unit_id: 'H3', model_verbatim: 'Soil probe', tier: 'MCU', role: 'SENSING', evidence_ids: ['E1'] },
            { unit_id: 'H4', model_verbatim: 'LoRa GW', tier: 'SBC', role: 'GATEWAY', evidence_ids: ['E1'] },
            { unit_id: 'H5', model_verbatim: 'AWS EC2', tier: 'CLOUD', role: 'TWIN_HOST', evidence_ids: ['E1'] },
          ],
        },
        models: {
          status: 'CODED',
          items: [
            {
              name_verbatim: 'CNN Forecast',
              family: 'NN_CNN',
              function: 'FORECAST',
              role: 'DEPLOYED',
              host: 'EDGE',
              device_ref: 'H1',
              model_update: 'UPDATED_OFF_EDGE',
              accuracy_reporting: 'OFF_TARGET_ONLY',
              accuracy_metric_verbatim: 'RMSE 0.8 C',
              asset_nature: 'HYBRID',
              evidence_ids: ['E1'],
            },
          ],
        },
        topology: { codes: ['EDGE_CLOUD'], evidence_ids: ['E1'] },
        protocols: {
          status: 'CODED',
          items: [
            { name_verbatim: 'LoRa', layer: 'LINK', evidence_ids: ['E1'] },
            { name_verbatim: 'TCP', layer: 'TRANSPORT', evidence_ids: ['E1'] },
            { name_verbatim: 'MQTT', layer: 'APPLICATION', evidence_ids: ['E1'] },
            { name_verbatim: 'Custom', layer: 'CUSTOM', evidence_ids: ['E1'] },
            { name_verbatim: '', layer: 'LINK', evidence_ids: ['E1'] },
          ],
        },
        actuation: { codes: ['AUTO'], evidence_ids: ['E1'] },
        control_paradigm: { codes: ['MPC'], evidence_ids: ['E1'] },
        optimisation: { codes: ['QUANT', 'COMPILER'], evidence_ids: ['E1'] },
        barriers: { codes: ['SENSOR', 'NETWORK', 'COMPUTE'], evidence_ids: ['E1'] },
        physical_footprint: {
          status: 'CODED',
          items: [{ kind: 'SIZE', value: '100x80', unit: 'mm', device_ref: 'H1', location: 'Sec 3', evidence_ids: ['E1'] }],
        },
        resource_budget: {
          status: 'CODED',
          items: [
            { resource: 'cycle latency', limit_value: '10', unit: 'ms', evidence_ids: ['E2'] },
            { resource: 'SRAM', limit_value: '256', unit: 'kB', evidence_ids: ['E2'] },
            { resource: 'power budget', limit_value: '5', unit: 'W', evidence_ids: ['E2'] },
            { resource: 'board temp', limit_value: '70', unit: 'C', evidence_ids: ['E2'] },
            { resource: 'CAN payload', limit_value: '8', unit: 'bytes', evidence_ids: ['E2'] },
            { resource: '', limit_value: '50', unit: '%', evidence_ids: ['E2'] },
          ],
        },
        runtime_measurements: {
          status: 'CODED',
          items: [
            { dimension: 'LATENCY', metric_type: 'LAT_CYCLE', value: '4', unit: 'ms', statistic: 'MEAN', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', location: 'Table 2', evidence_ids: ['E2'] },
            { dimension: 'MEMORY', metric_type: 'MEM_RAM', value: '128', unit: 'MB', statistic: 'MAX', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', location: 'Table 2', evidence_ids: ['E2'] },
            { dimension: 'ENERGY', metric_type: 'EN_POWER', value: '5', unit: 'W', statistic: 'MEAN', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', location: 'Table 2', evidence_ids: ['E2'] },
          ],
        },
        power_source: { codes: ['HARVEST'], evidence_ids: ['E1'] },
        test_setting: { codes: ['FIELD'], evidence_ids: ['E1'] },
        data_model: { codes: ['AAS'], evidence_ids: ['E1'] },
        trial_duration: { status: 'CODED', value: '14', unit: 'days', single_run: false, location: 'Sec 4', evidence_ids: ['E1'] },
      },
    };

    const derived = deriveCodingVariablesV2(payload, codebook);
    const scene = buildSceneModel({
      recordId: 'rec-v2-1',
      shortId: 'rec-v2-1',
      citationKey: 'G2026',
      title: 'Greenhouse Edge DT',
      year: 2026,
      codingId: 'cod-1',
      coderType: 'HUMAN',
      codebookVersion: '2.3.0',
      payload,
      derived,
      qaBand: 'HIGH',
      companionRecordIds: ['comp-001'],
      template: v2Tpl.value,
      templateFileName: 'edge-dt-anatomy.v2.yaml',
      templateSha256: 'sha256',
    });

    expect(scene.twinContext?.twinLabel).toBe('DT_SELF');
    expect(scene.twinContext?.coreTriadR).toBe(true);
    expect(scene.twinContext?.accuracyOffTargetAfterOptimisation).toBe(true);
    expect(scene.twinContext?.barriers.map((b) => `${b.code}:${b.zone}`)).toEqual([
      'SENSOR:physical',
      'NETWORK:bridge',
      'COMPUTE:digital_edge',
    ]);
    expect(scene.twinContext?.resourceBudgets.map((b) => b.dimensionHint)).toEqual([
      'LATENCY',
      'MEMORY',
      'ENERGY',
      'THERMAL',
      'NETWORK',
      'COMPUTE_UTIL',
    ]);
    expect(scene.links.some((l) => l.id === 'link-asset-sensing-2')).toBe(true);
    expect(scene.links.some((l) => l.id === 'link-host-gateway-1')).toBe(true);
    expect(scene.links.some((l) => l.id === 'link-offedge-update-1')).toBe(true);
    expect(scene.links.find((l) => l.id === 'link-sensing-host')?.protocolLayers?.map((p) => p.layer)).toEqual([
      'LINK',
      'TRANSPORT',
      'APPLICATION',
      'CUSTOM',
    ]);
  });

  it('synthesizes band-cloud when EDGE_CLOUD has no coded CLOUD unit and handles fallback context values', () => {
    const payload: Stage4Payload = {
      evidence: [],
      fields: {
        topology: { codes: ['EDGE_CLOUD'], evidence_ids: [] },
        actuation: { codes: ['ADVISORY'], evidence_ids: [] },
        control_paradigm: { codes: ['NA'], evidence_ids: [] },
        physical_footprint: {
          status: 'CODED',
          items: [{ kind: '', value: '', unit: '', device_ref: '', location: '', evidence_ids: [] }],
        },
        resource_budget: { status: 'NR', items: [] },
      },
    };
    const derived = deriveCodingVariablesV2(payload, codebook);
    const scene = buildSceneModel({
      recordId: 'rec-v2-2',
      shortId: 'rec-v2-2',
      citationKey: 'C2026',
      title: 'Cloud Fallback',
      year: null,
      codingId: 'cod-2',
      coderType: 'AI',
      codebookVersion: '2.3.0',
      payload,
      derived,
      qaBand: null,
      companionRecordIds: [],
      template: v2Tpl.value,
      templateFileName: 'edge-dt-anatomy.v2.yaml',
      templateSha256: 'sha256',
    });

    expect(scene.nodes.some((n) => n.id === 'band-cloud')).toBe(true);
    expect(scene.twinContext?.footprintItems[0]?.kind).toBe('ENCLOSURE');
    expect(scene.twinContext?.footprintItems[0]?.deviceRef).toBe('NR');
  });

  it('synthesizes band-fog when EDGE_FOG has no outer server and handles omitted budget/footprint subfields', () => {
    const payload: Stage4Payload = {
      evidence: [],
      fields: {
        topology: { codes: ['EDGE_FOG'], evidence_ids: [] },
        protocols: {
          status: 'CODED',
          items: [
            { name_verbatim: 'BLE', layer: '', evidence_ids: [] },
            { name_verbatim: 'SPI', evidence_ids: [] },
            { name_verbatim: 'Zigbee', layer: 'CUSTOM_A', evidence_ids: [] },
            { name_verbatim: 'UART', layer: 'CUSTOM_B', evidence_ids: [] },
          ],
        },
        actuation: { codes: ['HUMAN'], evidence_ids: [] },
        control_paradigm: { codes: ['PID'], evidence_ids: [] },
        physical_footprint: { status: 'CODED', items: [{ evidence_ids: [] }] },
        resource_budget: { status: 'CODED', items: [{ evidence_ids: [] }] },
        models: { status: 'CODED', items: [{ name_verbatim: 'M1', family: 'ROM', function: 'CONTROL', role: 'DEPLOYED', model_update: 'UPDATED_OFF_EDGE', evidence_ids: [] }] },
      },
    };
    const derived = deriveCodingVariablesV2(payload, codebook);
    const scene = buildSceneModel({
      recordId: 'rec-v2-3',
      shortId: 'rec-v2-3',
      citationKey: 'F2026',
      title: 'Fog Fallback',
      year: 2026,
      codingId: 'cod-3',
      coderType: 'AI',
      codebookVersion: '2.3.0',
      payload,
      derived,
      qaBand: null,
      companionRecordIds: [],
      template: v2Tpl.value,
      templateFileName: 'edge-dt-anatomy.v2.yaml',
      templateSha256: 'sha256',
    });

    expect(scene.nodes.some((n) => n.id === 'band-fog')).toBe(true);
    expect(scene.links.some((l) => l.id === 'link-offedge-update-1')).toBe(true);
    expect(scene.twinContext?.resourceBudgets[0]?.limitValue).toBe('');
  });
});
