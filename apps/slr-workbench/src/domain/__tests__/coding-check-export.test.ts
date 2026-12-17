import { describe, expect, it } from 'vitest';
import type { Stage4Payload } from '../coding/types';
import type { CodebookFieldInput } from '../validation/coding-check';
import {
  generateCodingCheckDetailCsv,
  generateCodingCheckSummaryCsv,
  type CodingCheckExportPair,
} from '../validation/coding-check-export';

function makePayload(fields: Stage4Payload['fields']): Stage4Payload {
  return {
    codebook_version: '2.3.0',
    record_id: 'rec-1',
    fields,
    evidence: [],
  };
}

const FIELDS: CodebookFieldInput[] = [
  { id: 'topology', label: 'Topology', section: 'B', type: 'single_choice' },
  {
    id: 'domain',
    label: 'Domain',
    section: 'A',
    type: 'multi_choice',
    codes: [
      { code: 'ENERGY', label: 'Energy' },
      { code: 'MANUFACTURING', label: 'Manufacturing' },
    ],
  },
  { id: 'trial_duration', label: 'Trial Duration', section: 'C', type: 'measurement' },
  { id: 'hardware_units', label: 'Hardware Units', section: 'B', type: 'item_list' },
  { id: 'runtime_measurements', label: 'Runtime Measurements', section: 'B', type: 'item_list' },
  { id: 'resource_budget', label: 'Resource Budget', section: 'B', type: 'item_list' },
  { id: 'physical_footprint', label: 'Physical Footprint', section: 'C', type: 'item_list' },
  { id: 'models', label: 'Models', section: 'D', type: 'item_list' },
  { id: 'protocols', label: 'Protocols', section: 'E', type: 'item_list' },
];

describe('coding-check-export', () => {
  it('generates detail CSV with scalar, multi-choice, measurement, and item_list diffs', () => {
    const pairs: CodingCheckExportPair[] = [
      {
        recordId: 'rec-1',
        recordTitle: 'Paper One',
        humanCodingId: 'hum-1',
        humanCreatedAt: '2026-11-20T17:00:00Z',
        aiCodingId: 'ai-1',
        aiCreatedAt: '2026-11-21T15:00:00Z',
        humanPayload: makePayload({
          topology: { codes: ['EDGE_CLOUD'], status: 'CODED' },
          domain: { codes: ['ENERGY'], status: 'CODED' },
          trial_duration: { value: '2', unit: 'min', single_run: false, status: 'CODED' },
          hardware_units: {
            items: [{ model_verbatim: 'Jetson Nano', tier: 'EDGE', role: 'CONTROLLER', evidence_ids: [] }],
            status: 'CODED',
          },
          runtime_measurements: {
            items: [
              {
                dimension: 'LATENCY',
                measured_on: 'END_TO_END',
                phase: 'INFERENCE',
                metric_type: 'AVG',
                metric_verbatim: 'inference latency',
                value: '10',
                unit: 'us',
                statistic: 'MEAN',
                scope: 'SYSTEM',
                deployed: true,
                configuration: 'batch=1',
                location: 'edge',
                evidence_ids: [],
              },
            ],
            status: 'CODED',
          },
          resource_budget: {
            items: [{ resource: 'RAM', limit_value: '512', unit: 'MB', evidence_ids: [] }],
            status: 'CODED',
          },
          physical_footprint: { items: [], status: 'CODED' },
          models: {
            items: [
              {
                name_verbatim: 'ResNet-18',
                family: 'CNN',
                function: 'DETECTION',
                role: 'PRIMARY',
                host: 'EDGE',
                asset_nature: 'ML',
                model_update: 'STATIC',
                accuracy_reporting: 'REPORTED',
                accuracy_metric_verbatim: 'F1',
                evidence_ids: [],
              },
            ],
            status: 'CODED',
          },
          protocols: {
            items: [{ name_verbatim: 'MQTT', layer: 'APPLICATION', evidence_ids: [] }],
            status: 'CODED',
          },
        }),
        aiPayload: makePayload({
          topology: { codes: ['EDGE_ONLY'], status: 'CODED' },
          domain: { codes: ['ENERGY', 'MANUFACTURING'], status: 'CODED' },
          trial_duration: { value: '120', unit: 's', single_run: false, status: 'CODED' },
          hardware_units: {
            items: [{ model_verbatim: 'jetson nano', tier: 'edge', role: 'SENSOR_NODE', evidence_ids: [] }],
            status: 'CODED',
          },
          runtime_measurements: {
            items: [
              {
                dimension: 'LATENCY',
                measured_on: 'END_TO_END',
                phase: 'INFERENCE',
                metric_type: 'AVG',
                metric_verbatim: 'inference latency',
                value: '10',
                unit: 'µs',
                statistic: 'MEAN',
                scope: 'SYSTEM',
                deployed: true,
                configuration: 'batch=1',
                location: 'edge',
                evidence_ids: [],
              },
              {
                dimension: 'MEMORY',
                measured_on: 'NODE',
                phase: 'RUNTIME',
                metric_type: 'PEAK',
                metric_verbatim: 'ram',
                value: '100',
                unit: 'MB',
                evidence_ids: [],
              },
            ],
            status: 'CODED',
          },
          resource_budget: {
            items: [{ resource: 'CPU', limit_value: '4', unit: 'cores', evidence_ids: [] }],
            status: 'CODED',
          },
          physical_footprint: { items: [], status: 'CODED' },
          models: {
            items: [
              {
                name_verbatim: 'ResNet-18',
                family: 'CNN',
                function: 'DETECTION',
                role: 'PRIMARY',
                host: 'CLOUD',
                asset_nature: 'ML',
                model_update: 'STATIC',
                accuracy_reporting: 'REPORTED',
                accuracy_metric_verbatim: 'accuracy',
                evidence_ids: [],
              },
            ],
            status: 'CODED',
          },
          protocols: {
            items: [{ name_verbatim: 'MQTT', layer: 'APPLICATION', evidence_ids: [] }],
            status: 'CODED',
          },
        }),
      },
    ];

    const detailCsv = generateCodingCheckDetailCsv(FIELDS, pairs);
    expect(detailCsv).toContain('record_id,record_title,human_coding_id');
    expect(detailCsv).toContain('topology,Topology,B,single_choice,,,EDGE_CLOUD,EDGE_ONLY,no,code_mismatch');
    expect(detailCsv).toContain('domain,Domain,A,multi_choice,,,ENERGY,ENERGY; MANUFACTURING,no,only_human=[]; only_ai=[MANUFACTURING]');
    expect(detailCsv).toContain('trial_duration,Trial Duration,C,measurement,,,2 min (single_run=false),120 s (single_run=false),yes,');
    expect(detailCsv).toContain('role (human=""CONTROLLER"" vs ai=""SENSOR_NODE"")');
    expect(detailCsv).toContain('unmatched_human_only');
    expect(detailCsv).toContain('unmatched_ai_only');
    expect(detailCsv).toContain('physical_footprint,Physical Footprint,C,item_list,0,(both_empty),(none),(none),yes,');
    expect(detailCsv).toContain('host (human=""EDGE"" vs ai=""CLOUD"")');
    expect(detailCsv).not.toContain('accuracy_metric_verbatim (human=');
    expect(detailCsv).toContain('protocols,Protocols,E,item_list,1,mqtt,name_verbatim=MQTT | layer=APPLICATION,name_verbatim=MQTT | layer=APPLICATION,yes,');

    const summaryCsv = generateCodingCheckSummaryCsv(FIELDS, pairs);
    expect(summaryCsv).toContain('field_id,field_label,section,field_type,n,papers_agreed,unit_type,agreement_rate,agreement_pct,cohens_kappa,kappa_method,prevalence,corrections_count,strict_papers_agreed,strict_agreement_rate,strict_agreement_pct,strict_corrections_count,status');
    expect(summaryCsv).toContain('topology,Topology,B,single_choice,1,0,per_paper,0.0000,0.0%,0.0000,unweighted_cohens_kappa_categorical');
    expect(summaryCsv).toContain('domain,Domain,A,multi_choice,1,0,per_code,0.5000,50.0%,0.0000,unweighted_cohens_kappa_binary_per_code');
    expect(summaryCsv).toContain('trial_duration,Trial Duration,C,measurement,1,1,per_paper,1.0000,100.0%,n/a,n/a (not_applicable_for_field_type)');
    expect(summaryCsv).toContain('protocols,Protocols,E,item_list,1,1,per_item,1.0000,100.0%,n/a,n/a (not_applicable_for_field_type),human_papers=1/1 (1 items); ai_papers=1/1 (1 items),0,1,1.0000,100.0%,0,VERIFIED');
  });
});
