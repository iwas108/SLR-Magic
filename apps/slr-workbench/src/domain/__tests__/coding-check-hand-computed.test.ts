import { describe, it, expect } from 'vitest';
import { computeCodingCheckReport, type CodebookFieldInput, type CodingCheckPairInput } from '../validation/coding-check';
import { buildMockStage4Payload } from '@/test-support/llm/mock-stage4-builder';
import type { Stage4FieldEntry, Stage4FieldItemList, Stage4Payload } from '../coding/types';

/**
 * Hand-Computed Coding Check Agreement Verification (Checkpoint C.3 Point 5)
 *
 * Exact breakdown across 8 double-coded papers (N = 8) and 18 codebook fields (F = 18):
 * Total field-instances = 8 * 18 = 144.
 *
 * Deliberate human review corrections injected per paper:
 * - Paper 0: power_source (single choice: MAINS vs BATTERY) -> 1 correction
 * - Paper 1: domain (multi choice: MANUF vs AGRI_CEA) -> 1 correction
 * - Paper 2: trial_duration (measurement: 2h vs 48h) -> 1 correction
 * - Paper 3: runtime_measurements (latency value: 124.6 vs 14.2),
 *            hardware_units (role: TWIN_HOST vs GATEWAY),
 *            resource_budget (flash limit: 2048 vs 1024) -> 3 corrections
 * - Paper 4: runtime_measurements (missing energy item, 2 instead of 3),
 *            hardware_units (missing all items, NR),
 *            resource_budget (missing DTCM item, 1 instead of 2),
 *            models (missing all items, NR),
 *            protocols (missing all items, NR) -> 5 corrections
 * - Paper 5: runtime_measurements (extra thermal item, 4 instead of 3),
 *            hardware_units (extra SBC item, 2 instead of 1),
 *            resource_budget (extra SRAM3 item, 3 instead of 2) -> 3 corrections
 * - Paper 6: models (role: ESTIMATION vs CONTROL),
 *            protocols (layer: FIELD vs NETWORK) -> 2 corrections
 * - Paper 7: models (extra MLP model, 2 instead of 1),
 *            protocols (extra MQTT protocol, 2 instead of 1) -> 2 corrections
 *
 * Sum of corrections = 1 + 1 + 1 + 3 + 5 + 3 + 2 + 2 = 18 corrections.
 * Field instances with no correction = 144 - 18 = 126.
 * Field-instance agreement = 126 / 144 = 0.875 (87.50 %).
 * Percent fields corrected = (18 / 144) * 100 = 12.50 %.
 *
 * Per-field agreement rates across 8 papers:
 * - twin_label:           8/8 = 1.0000 (0 corrections)
 * - domain:               7/8 = 0.8750 (1 correction)
 * - hardware_units:       5/8 = 0.6250 (3 corrections: papers 3, 4, 5)
 * - topology:             8/8 = 1.0000 (0 corrections)
 * - runtime_measurements: 5/8 = 0.6250 (3 corrections: papers 3, 4, 5)
 * - resource_budget:      5/8 = 0.6250 (3 corrections: papers 3, 4, 5)
 * - power_source:         7/8 = 0.8750 (1 correction: paper 0)
 * - test_setting:         8/8 = 1.0000 (0 corrections)
 * - trial_duration:       7/8 = 0.8750 (1 correction: paper 2)
 * - physical_twin_type:   8/8 = 1.0000 (0 corrections)
 * - enclosure:            8/8 = 1.0000 (0 corrections)
 * - models:               5/8 = 0.6250 (3 corrections: papers 4, 6, 7)
 * - optimisation:         8/8 = 1.0000 (0 corrections)
 * - actuation:            8/8 = 1.0000 (0 corrections)
 * - control_paradigm:     8/8 = 1.0000 (0 corrections)
 * - protocols:            5/8 = 0.6250 (3 corrections: papers 4, 6, 7)
 * - data_model:           8/8 = 1.0000 (0 corrections)
 * - barriers:             8/8 = 1.0000 (0 corrections)
 */

describe('Coding Check Hand-Computed Agreement Verification (8 Papers, 18 Fields)', () => {
  const fields: CodebookFieldInput[] = [
    { id: 'twin_label', section: 'System Framing', type: 'single_choice', codes: [{ code: 'DT_SELF' }, { code: 'DT_FUNCTIONAL' }] },
    { id: 'domain', section: 'Application Context', type: 'multi_choice', codes: [{ code: 'MANUF' }, { code: 'AGRI_CEA' }, { code: 'OTHER' }] },
    { id: 'hardware_units', section: 'Hardware & Edge Deployment', type: 'item_list' },
    { id: 'topology', section: 'Hardware & Edge Deployment', type: 'single_choice', codes: [{ code: 'EDGE_ONLY' }, { code: 'EDGE_CLOUD' }] },
    { id: 'runtime_measurements', section: 'Runtime Metrics', type: 'item_list' },
    { id: 'resource_budget', section: 'Resource Constraints', type: 'item_list' },
    { id: 'power_source', section: 'Operational Context', type: 'single_choice', codes: [{ code: 'MAINS' }, { code: 'BATTERY' }] },
    { id: 'test_setting', section: 'Operational Context', type: 'single_choice', codes: [{ code: 'LAB' }, { code: 'FIELD' }] },
    { id: 'trial_duration', section: 'Operational Context', type: 'measurement' },
    { id: 'physical_twin_type', section: 'Digital Twin Architecture', type: 'single_choice', codes: [{ code: 'REAL' }, { code: 'EMULATED' }] },
    { id: 'enclosure', section: 'Physical Properties', type: 'single_choice', codes: [{ code: 'NR' }] },
    { id: 'models', section: 'Models & Algorithms', type: 'item_list' },
    { id: 'optimisation', section: 'Optimisation & Acceleration', type: 'single_choice', codes: [{ code: 'NONE' }] },
    { id: 'actuation', section: 'Control & Interactivity', type: 'single_choice', codes: [{ code: 'ADVISORY' }] },
    { id: 'control_paradigm', section: 'Control & Interactivity', type: 'single_choice', codes: [{ code: 'NA' }] },
    { id: 'protocols', section: 'Communication & Protocols', type: 'item_list' },
    { id: 'data_model', section: 'Data & Semantics', type: 'single_choice', codes: [{ code: 'NR' }] },
    { id: 'barriers', section: 'Challenges & Lessons', type: 'multi_choice', codes: [{ code: 'NR' }] },
  ];

  const pairs: CodingCheckPairInput[] = [];

  for (let idx = 0; idx < 8; idx++) {
    const aiPayload = buildMockStage4Payload(`Title: Paper ${idx}\n\nFull text: STM32H743ZI digital twin`);
    const f: Record<string, Stage4FieldEntry> = { ...aiPayload.fields };

    if (idx === 0) {
      f.power_source = { codes: ['BATTERY'], evidence_ids: [] };
    } else if (idx === 1) {
      f.domain = { codes: ['AGRI_CEA'], evidence_ids: [] };
    } else if (idx === 2) {
      f.trial_duration = { status: 'CODED', value: '48', unit: 'h', single_run: true };
    } else if (idx === 3) {
      const rt = f.runtime_measurements as Stage4FieldItemList;
      f.runtime_measurements = { ...rt, items: rt.items.map((it, i) => i === 0 ? { ...it, value: '14.2' } : it) };
      const hw = f.hardware_units as Stage4FieldItemList;
      f.hardware_units = { ...hw, items: hw.items.map((it, i) => i === 0 ? { ...it, role: 'GATEWAY' } : it) };
      const bg = f.resource_budget as Stage4FieldItemList;
      f.resource_budget = { ...bg, items: bg.items.map((it, i) => i === 0 ? { ...it, limit_value: '1024' } : it) };
    } else if (idx === 4) {
      const rt = f.runtime_measurements as Stage4FieldItemList;
      f.runtime_measurements = { ...rt, items: rt.items.slice(0, 2) };
      f.hardware_units = { status: 'NR', items: [] };
      const bg = f.resource_budget as Stage4FieldItemList;
      f.resource_budget = { ...bg, items: bg.items.slice(0, 1) };
      f.models = { status: 'NR', items: [] };
      f.protocols = { status: 'NR', items: [] };
    } else if (idx === 5) {
      const rt = f.runtime_measurements as Stage4FieldItemList;
      f.runtime_measurements = {
        ...rt,
        items: [
          ...rt.items,
          { dimension: 'THERMAL', metric: 'chip temperature', value: '42.5', unit: '°C', measured_on: 'TARGET', phase: 'RUNTIME', location: 'Page 10', evidence_ids: [] },
        ],
      };
      const hw = f.hardware_units as Stage4FieldItemList;
      f.hardware_units = {
        ...hw,
        items: [
          ...hw.items,
          { role: 'GATEWAY', tier: 'SBC', device_name: 'Raspberry Pi', model_verbatim: 'Raspberry Pi 4B', location: 'Page 8', evidence_ids: [] },
        ],
      };
      const bg = f.resource_budget as Stage4FieldItemList;
      f.resource_budget = {
        ...bg,
        items: [
          ...bg.items,
          { resource: 'SRAM3 memory', limit_value: '288', unit: 'KB', location: 'Page 7', evidence_ids: [] },
        ],
      };
    } else if (idx === 6) {
      const md = f.models as Stage4FieldItemList;
      f.models = { ...md, items: md.items.map((it, i) => i === 0 ? { ...it, role: 'CONTROL' } : it) };
      const pr = f.protocols as Stage4FieldItemList;
      f.protocols = { ...pr, items: pr.items.map((it, i) => i === 0 ? { ...it, layer: 'NETWORK' } : it) };
    } else if (idx === 7) {
      const md = f.models as Stage4FieldItemList;
      f.models = {
        ...md,
        items: [
          ...md.items,
          { name_verbatim: 'Neural Network', family: 'MLP', role: 'PREDICTION', host: 'TARGET', asset_nature: 'PHYSICAL', location: 'Page 5', evidence_ids: [] },
        ],
      };
      const pr = f.protocols as Stage4FieldItemList;
      f.protocols = {
        ...pr,
        items: [
          ...pr.items,
          { name_verbatim: 'MQTT', layer: 'APPLICATION', location: 'Page 6', evidence_ids: [] },
        ],
      };
    }

    const humanPayload: Stage4Payload = { evidence: aiPayload.evidence, fields: f };
    pairs.push({ recordId: `rec-${idx + 1}`, aiPayload, humanPayload });
  }

  it('matches exactly the hand-computed counts: 8 papers, 144 field-instances, 18 corrections, 87.5 % agreement', () => {
    const report = computeCodingCheckReport(fields, pairs);

    expect(report.totalPapers).toBe(8);
    expect(report.totalFieldInstances).toBe(144);
    expect(report.totalCorrections).toBe(18);
    expect(report.percentFieldsCorrected).toBe(12.5);
    expect(report.fieldInstanceAgreement).toBe(0.875);

    // Verify per-field correction counts
    const byField = new Map(report.items.map((it) => [it.fieldId, it]));
    expect(byField.get('twin_label')?.correctionsCount).toBe(0);
    expect(byField.get('domain')?.correctionsCount).toBe(1);
    expect(byField.get('hardware_units')?.correctionsCount).toBe(3);
    expect(byField.get('topology')?.correctionsCount).toBe(0);
    expect(byField.get('runtime_measurements')?.correctionsCount).toBe(3);
    expect(byField.get('resource_budget')?.correctionsCount).toBe(3);
    expect(byField.get('power_source')?.correctionsCount).toBe(1);
    expect(byField.get('test_setting')?.correctionsCount).toBe(0);
    expect(byField.get('trial_duration')?.correctionsCount).toBe(1);
    expect(byField.get('physical_twin_type')?.correctionsCount).toBe(0);
    expect(byField.get('enclosure')?.correctionsCount).toBe(0);
    expect(byField.get('models')?.correctionsCount).toBe(3);
    expect(byField.get('optimisation')?.correctionsCount).toBe(0);
    expect(byField.get('actuation')?.correctionsCount).toBe(0);
    expect(byField.get('control_paradigm')?.correctionsCount).toBe(0);
    expect(byField.get('protocols')?.correctionsCount).toBe(3);
    expect(byField.get('data_model')?.correctionsCount).toBe(0);
    expect(byField.get('barriers')?.correctionsCount).toBe(0);
  });
});
