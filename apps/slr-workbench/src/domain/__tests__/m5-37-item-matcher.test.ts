import { describe, expect, it } from 'vitest';
import type { Stage4Payload } from '../coding/types';
import { computeCodingCheckReport, type CodebookFieldInput } from '../validation/coding-check';
import { compareUnits, normalizeUnit } from '../validation/coding-item-comparison';
import { matchItemListBest } from '../validation/coding-item-matcher';

const mkPayload = (fields: Stage4Payload['fields']): Stage4Payload => ({
  evidence: [],
  fields,
});

describe('M5.37 coded-subfield best-match item matcher & unit normalisation', () => {
  it('normalises µs/us/μs, s/sec/seconds, ms, × 10^6/× 10⁶/e6, and kB/KB', () => {
    expect(compareUnits('µs', 'us')).toBe(true);
    expect(compareUnits('μs', 'us')).toBe(true);
    expect(compareUnits('s', 'sec')).toBe(true);
    expect(compareUnits('seconds', 's')).toBe(true);
    expect(compareUnits('ms', 'msec')).toBe(true);
    expect(compareUnits('milliseconds', 'ms')).toBe(true);
    expect(compareUnits('× 10^6', '× 10⁶')).toBe(true);
    expect(compareUnits('× 10^6', 'e6')).toBe(true);
    expect(compareUnits('kB', 'KB')).toBe(true);
    expect(normalizeUnit('× 10⁶')).toBe('e6');
    expect(normalizeUnit('kB')).toBe('KB');
  });

  it('ignores free-text differences and resolves runtime device_ref tier/role', () => {
    const humanPayload = mkPayload({
      hardware_units: {
        status: 'CODED',
        items: [{ unit_id: 'H1', model_verbatim: 'NVIDIA Jetson Nano', tier: 'SBC', role: 'TWIN_HOST', evidence_ids: [] }],
      },
      runtime_measurements: {
        status: 'CODED',
        items: [
          {
            dimension: 'LATENCY',
            metric_type: 'LAT_STEP',
            metric_verbatim: 'step time',
            measured_on: 'TARGET',
            phase: 'RUNTIME',
            value: '12.5',
            unit: 'msec',
            statistic: 'MEAN',
            scope: 'DEVICE',
            deployed: true,
            device_ref: 'H1',
            configuration: 'FP16',
            location: 'Table 2',
            evidence_ids: [],
          },
        ],
      },
      models: {
        status: 'CODED',
        items: [
          {
            name_verbatim: 'YOLOv5s',
            family: 'NN_CNN',
            function: 'DETECTION',
            role: 'DEPLOYED',
            host: 'EDGE',
            model_update: 'STATIC',
            accuracy_reporting: 'ON_TARGET',
            accuracy_metric_verbatim: 'mAP@0.5 = 92.3%',
            asset_nature: 'PHYSICAL',
            evidence_ids: [],
          },
        ],
      },
      protocols: {
        status: 'CODED',
        items: [{ name_verbatim: 'MQTT v3.1.1', layer: 'APPLICATION', evidence_ids: [] }],
      },
      resource_budget: {
        status: 'CODED',
        items: [{ resource: 'RAM limit', limit_value: '512', unit: 'kB', evidence_ids: [] }],
      },
    });

    const aiPayload = mkPayload({
      hardware_units: {
        status: 'CODED',
        items: [{ unit_id: 'H2', model_verbatim: 'Jetson Nano 4GB', tier: 'SBC', role: 'TWIN_HOST', evidence_ids: [] }],
      },
      runtime_measurements: {
        status: 'CODED',
        items: [
          {
            dimension: 'LATENCY',
            metric_type: 'LAT_STEP',
            metric_verbatim: 'inference latency per step',
            measured_on: 'TARGET',
            phase: 'RUNTIME',
            value: '12.5',
            unit: 'ms',
            statistic: 'MEAN',
            scope: 'DEVICE',
            deployed: true,
            device_ref: 'H2',
            configuration: 'batch=1',
            location: 'Section IV-B',
            evidence_ids: [],
          },
        ],
      },
      models: {
        status: 'CODED',
        items: [
          {
            name_verbatim: 'YOLO v5 small',
            family: 'NN_CNN',
            function: 'DETECTION',
            role: 'DEPLOYED',
            host: 'EDGE',
            model_update: 'STATIC',
            accuracy_reporting: 'ON_TARGET',
            accuracy_metric_verbatim: '92.3% mAP',
            asset_nature: 'PHYSICAL',
            evidence_ids: [],
          },
        ],
      },
      protocols: {
        status: 'CODED',
        items: [{ name_verbatim: 'MQTT', layer: 'APPLICATION', evidence_ids: [] }],
      },
      resource_budget: {
        status: 'CODED',
        items: [{ resource: 'Memory budget', limit_value: '512', unit: 'KB', evidence_ids: [] }],
      },
    });

    const fields: CodebookFieldInput[] = [
      { id: 'hardware_units', section: 'B', type: 'item_list' },
      { id: 'runtime_measurements', section: 'B', type: 'item_list' },
      { id: 'models', section: 'C', type: 'item_list' },
      { id: 'protocols', section: 'D', type: 'item_list' },
      { id: 'resource_budget', section: 'B', type: 'item_list' },
    ];

    const report = computeCodingCheckReport(fields, [{ recordId: 'p1', humanPayload, aiPayload }]);
    for (const item of report.items) {
      expect(item.agreementRate).toBe(1);
      expect(item.agreedCount).toBe(1);
      expect(item.strictAgreementRate).toBe(0);
    }
  });

  it('pairs items by best match (exact signature first, then most coded subfields equal) regardless of order', () => {
    const hItems = [
      { model_verbatim: 'No ID or tier', evidence_ids: [] },
      { unit_id: 'H1', model_verbatim: 'Device A', tier: 'CLOUD', role: 'OFFLOAD', evidence_ids: [] },
      { unit_id: 'H2', model_verbatim: 'Device B', tier: 'SBC', role: 'TWIN_HOST', evidence_ids: [] },
      { unit_id: 'H3', model_verbatim: 'Device C', evidence_ids: [] },
    ];
    const aItems = [
      { model_verbatim: 'No ID or tier', evidence_ids: [] },
      { unit_id: 'H1', model_verbatim: 'B', tier: 'SBC', role: 'TWIN_HOST', evidence_ids: [] },
      { unit_id: 'H2', model_verbatim: 'A', tier: 'CLOUD', role: 'GATEWAY', evidence_ids: [] },
      { unit_id: 'H3', model_verbatim: 'C', evidence_ids: [] },
    ];
    const hPayload = mkPayload({ hardware_units: { status: 'CODED', items: hItems } });
    const aPayload = mkPayload({ hardware_units: { status: 'CODED', items: aItems } });

    const matches = matchItemListBest('hardware_units', hItems, aItems, hPayload, aPayload);
    expect(matches).toHaveLength(4);
    expect(matches[0]!.agreed).toBe(true);
    expect(matches[1]!.agreed).toBe(true);
    expect(matches[2]!.agreed).toBe(true);
    expect(matches[3]!.agreed).toBe(false);
    expect(matches[3]!.differingSubfields).toEqual(['role (human="OFFLOAD" vs ai="GATEWAY")']);
  });
});
