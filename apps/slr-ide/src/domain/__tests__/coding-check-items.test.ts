import { describe, expect, it } from 'vitest';
import {
  type CodebookFieldInput,
  type CodingCheckPairInput,
  computeCodingCheckReport,
} from '../validation/coding-check';
import {
  compareMeasurementField,
  comparePairedItemValues,
  getItemKey,
} from '../validation/coding-item-comparison';

describe('domain/validation/coding-check (item lists & edge cases)', () => {
  it('computes item-list match on key columns (hardware: model + tier; runtime: dimension + measured_on + phase)', () => {
    const fields: CodebookFieldInput[] = [
      { id: 'hardware_units', section: 'C', type: 'item_list' },
      { id: 'runtime_measurements', section: 'D', type: 'item_list' },
    ];

    const pairs: CodingCheckPairInput[] = [
      {
        recordId: 'r1',
        aiPayload: {
          evidence: [],
          fields: {
            hardware_units: {
              status: 'CODED',
              items: [{ model_verbatim: 'STM32H7', tier: 'MCU', evidence_ids: [] }],
            },
            runtime_measurements: {
              status: 'CODED',
              items: [{ dimension: 'LATENCY', measured_on: 'TARGET', phase: 'RUNTIME', evidence_ids: [] }],
            },
          },
        },
        humanPayload: {
          evidence: [],
          fields: {
            hardware_units: {
              status: 'CODED',
              items: [{ model_verbatim: 'STM32H7', tier: 'MCU', evidence_ids: [] }],
            },
            runtime_measurements: {
              status: 'CODED',
              items: [{ dimension: 'LATENCY', measured_on: 'TARGET', phase: 'RUNTIME', evidence_ids: [] }],
            },
          },
        },
      },
      {
        recordId: 'r2',
        aiPayload: {
          evidence: [],
          fields: {
            hardware_units: {
              status: 'CODED',
              items: [{ model_verbatim: 'Jetson Nano', tier: 'SBC', evidence_ids: [] }],
            },
            runtime_measurements: {
              status: 'CODED',
              items: [{ dimension: 'LATENCY', measured_on: 'HOST', phase: 'RUNTIME', evidence_ids: [] }],
            },
          },
        },
        humanPayload: {
          evidence: [],
          fields: {
            hardware_units: {
              status: 'CODED',
              items: [{ model_verbatim: 'Jetson Nano', tier: 'ACCEL', evidence_ids: [] }],
            },
            runtime_measurements: {
              status: 'CODED',
              items: [{ dimension: 'LATENCY', measured_on: 'TARGET', phase: 'RUNTIME', evidence_ids: [] }],
            },
          },
        },
      },
    ];

    const report = computeCodingCheckReport(fields, pairs);
    expect(report.totalPapers).toBe(2);
    expect(report.totalCorrections).toBe(2);

    const hw = report.items[0]!;
    expect(hw.fieldId).toBe('hardware_units');
    expect(hw.doubleCodedCount).toBe(2);
    expect(hw.agreedCount).toBe(1);
    expect(hw.correctionsCount).toBe(1);
    expect(hw.agreementRate).toBe(0.5);
    expect(hw.strictAgreementRate).toBe(0.3333);
    expect(hw.cohensKappa).toBeNull();
    expect(hw.status).toBe('NEEDS_REVIEW');

    const rt = report.items[1]!;
    expect(rt.fieldId).toBe('runtime_measurements');
    expect(rt.doubleCodedCount).toBe(2);
    expect(rt.agreedCount).toBe(1);
    expect(rt.correctionsCount).toBe(1);
    expect(rt.cohensKappa).toBeNull();
    expect(rt.status).toBe('NEEDS_REVIEW');
  });

  it('covers remaining item-list key types (resource_budget, models, protocols, fallback) and edge cases', () => {
    const extraFields: CodebookFieldInput[] = [
      { id: 'resource_budget', section: 'C', type: 'item_list' },
      { id: 'models', section: 'E', type: 'item_list' },
      { id: 'protocols', section: 'F', type: 'item_list' },
      { id: 'custom_list', section: 'Z', type: 'item_list' },
      { id: 'empty_mc', section: 'A', type: 'multi_choice', codes: [] },
      { id: 'missing_field', section: 'A', type: 'single_choice' },
    ];

    const pairs: CodingCheckPairInput[] = [
      {
        recordId: 'r1',
        aiPayload: {
          evidence: [],
          fields: {
            resource_budget: { status: 'CODED', items: [{ resource: 'SRAM', evidence_ids: [] }] },
            models: { status: 'CODED', items: [{ name_verbatim: 'LSTM', family: 'RNN', evidence_ids: [] }] },
            protocols: { status: 'CODED', items: [{ name_verbatim: 'MQTT', layer: 'APP', evidence_ids: [] }] },
            custom_list: { status: 'CODED', items: [{ custom: 'val', evidence_ids: [] }] },
          },
        },
        humanPayload: {
          evidence: [],
          fields: {
            resource_budget: { status: 'CODED', items: [{ resource: 'SRAM', evidence_ids: [] }] },
            models: { status: 'CODED', items: [{ name_verbatim: 'LSTM', family: 'RNN', evidence_ids: [] }] },
            protocols: { status: 'CODED', items: [{ name_verbatim: 'MQTT', layer: 'APP', evidence_ids: [] }] },
            custom_list: { status: 'CODED', items: [{ custom: 'val', evidence_ids: [] }] },
          },
        },
      },
      {
        recordId: 'r2',
        aiPayload: {
          evidence: [],
          fields: {
            resource_budget: { status: 'CODED', items: [] },
            models: { status: 'CODED', items: [] },
            protocols: { status: 'CODED', items: [] },
            custom_list: { status: 'CODED', items: [] },
          },
        },
        humanPayload: {
          evidence: [],
          fields: {
            resource_budget: { status: 'CODED', items: [] },
            models: { status: 'CODED', items: [] },
            protocols: { status: 'CODED', items: [] },
            custom_list: { status: 'CODED', items: [] },
          },
        },
      },
    ];

    const report = computeCodingCheckReport(extraFields, pairs);
    expect(report.totalPapers).toBe(2);
    expect(report.totalCorrections).toBe(0);
    expect(report.overallAgreement).toBe(1.0);
  });

  it('handles negative kappa (systematic disagreement)', () => {
    const pairs: CodingCheckPairInput[] = [
      {
        recordId: 'r1',
        aiPayload: { evidence: [], fields: { power_source: { codes: ['MAINS'], evidence_ids: [] } } },
        humanPayload: { evidence: [], fields: { power_source: { codes: ['BATTERY'], evidence_ids: [] } } },
      },
      {
        recordId: 'r2',
        aiPayload: { evidence: [], fields: { power_source: { codes: ['BATTERY'], evidence_ids: [] } } },
        humanPayload: { evidence: [], fields: { power_source: { codes: ['MAINS'], evidence_ids: [] } } },
      },
    ];

    const report = computeCodingCheckReport([{ id: 'power_source', section: 'A', type: 'single_choice' }], pairs);
    expect(report.items[0]!.cohensKappa).toBe(-1);
  });

  it('covers type mismatches and empty codes in payload fields', () => {
    const testFields: CodebookFieldInput[] = [
      { id: 'sc', section: 'A', type: 'single_choice' },
      { id: 'mc', section: 'B', type: 'multi_choice', codes: [{ code: 'X', label: 'X' }] },
      { id: 'il', section: 'C', type: 'item_list' },
    ];

    const pairs: CodingCheckPairInput[] = [
      {
        recordId: 'r1',
        aiPayload: {
          evidence: [],
          fields: {
            sc: { status: 'CODED', items: [] },
            mc: { status: 'CODED', items: [] },
            il: { codes: ['X'], evidence_ids: [] },
          },
        },
        humanPayload: {
          evidence: [],
          fields: {
            sc: { codes: [], evidence_ids: [] },
            mc: { codes: ['X'], evidence_ids: [] },
            il: { status: 'CODED', items: [] },
          },
        },
      },
    ];

    const report = computeCodingCheckReport(testFields, pairs);
    expect(report.totalPapers).toBe(1);
    expect(report.items).toHaveLength(3);
    expect(report.items[0]!.agreedCount).toBe(1);
  });

  it('handles empty fields array and zero evaluated units gracefully', () => {
    const pairs: CodingCheckPairInput[] = [
      {
        recordId: 'r1',
        aiPayload: { evidence: [], fields: {} }, humanPayload: { evidence: [], fields: {} },
      },
    ];

    const emptyFieldsReport = computeCodingCheckReport([], pairs);
    expect(emptyFieldsReport.totalPapers).toBe(0);
    expect(emptyFieldsReport.totalFieldInstances).toBe(0);
    expect(emptyFieldsReport.overallAgreement).toBe(0);

    const emptyMcReport = computeCodingCheckReport([{ id: 'm0', section: 'A', type: 'multi_choice', codes: [] }], pairs);
    expect(emptyMcReport.totalPapers).toBe(1);
    expect(emptyMcReport.overallAgreement).toBe(1);
  });

  it('covers label fallbacks, undefined codes, and empty item properties', () => {
    const fallbackFields: CodebookFieldInput[] = [
      { id: 'f_q', section: 'A', type: 'single_choice', question: 'Question text?' },
      { id: 'f_id', section: 'B', type: 'single_choice' },
      { id: 'mc_no_codes', section: 'C', type: 'multi_choice' },
      { id: 'hardware_units', section: 'D', type: 'item_list' },
      { id: 'runtime_measurements', section: 'E', type: 'item_list' },
      { id: 'resource_budget', section: 'F', type: 'item_list' },
      { id: 'models', section: 'G', type: 'item_list' },
      { id: 'protocols', section: 'H', type: 'item_list' },
    ];

    const pAi = { status: 'CODED' as const, items: [{ evidence_ids: [] }] };
    const pairs: CodingCheckPairInput[] = [
      {
        recordId: 'r1',
        aiPayload: { evidence: [], fields: { hardware_units: pAi, runtime_measurements: pAi, resource_budget: pAi, protocols: pAi } },
        humanPayload: { evidence: [], fields: { hardware_units: pAi, runtime_measurements: pAi, resource_budget: pAi, protocols: pAi } },
      },
      { recordId: 'r2', aiPayload: { evidence: [], fields: {} }, humanPayload: { evidence: [], fields: {} } },
    ];

    const report = computeCodingCheckReport(fallbackFields, pairs);
    expect(report.items[0]!.fieldLabel).toBe('Question text?');
    expect(report.items[1]!.fieldLabel).toBe('f_id');
    expect(report.items[2]!.agreementRate).toBe(1);
    expect(report.items[6]!.agreementRate).toBe(1);
    expect(report.totalPapers).toBe(2);

    const emptyItem = { evidence_ids: [] };
    expect(getItemKey('unknown', { ...emptyItem, location: 'Page 1' })).toBe('{"evidence_ids":[],"location":"Page 1"}');
    expect(getItemKey('models', emptyItem)).toBe('|');
    expect(getItemKey('hardware_units', emptyItem)).toBe('|');
    expect(getItemKey('runtime_measurements', emptyItem)).toBe('||');
    expect(getItemKey('protocols', emptyItem)).toBe('');
    expect(getItemKey('resource_budget', emptyItem)).toBe('');
    expect(comparePairedItemValues('unknown', emptyItem, emptyItem)).toBe(true);
    const modA = { role: 'DEPLOYED', host: 'EDGE', asset_nature: 'PHYSICAL', accuracy_reporting: 'ON_TARGET', evidence_ids: [] };
    const modB = { role: 'DEPLOYED', host: 'EDGE', asset_nature: 'PHYSICAL', accuracy_reporting: 'OFF_TARGET_ONLY', evidence_ids: [] };
    const modC = { role: 'BASELINE', host: 'EDGE', asset_nature: 'PHYSICAL', evidence_ids: [] };
    const modD = { role: 'DEPLOYED', host: 'CLOUD', asset_nature: 'PHYSICAL', evidence_ids: [] };
    const modE = { role: 'DEPLOYED', host: 'EDGE', asset_nature: 'BIOLOGICAL', evidence_ids: [] };
    expect(comparePairedItemValues('models', modA, { ...modA })).toBe(true);
    expect(comparePairedItemValues('models', emptyItem, emptyItem)).toBe(true);
    expect(comparePairedItemValues('models', modA, modB)).toBe(false);
    expect(comparePairedItemValues('models', modA, modC)).toBe(false);
    expect(comparePairedItemValues('models', modA, modD)).toBe(false);
    expect(comparePairedItemValues('models', modA, modE)).toBe(false);
    expect(comparePairedItemValues('protocols', { layer: 'LINK', evidence_ids: [] }, { layer: 'LINK', evidence_ids: [] })).toBe(true);
    expect(comparePairedItemValues('protocols', { layer: 'LINK', evidence_ids: [] }, { layer: 'APP', evidence_ids: [] })).toBe(false);
    expect(comparePairedItemValues('hardware_units', { role: 'TWIN_HOST', evidence_ids: [] }, { role: 'TWIN_HOST', evidence_ids: [] })).toBe(true);
    expect(comparePairedItemValues('hardware_units', { role: 'TWIN_HOST', evidence_ids: [] }, { role: 'OTHER', evidence_ids: [] })).toBe(false);

    const mCoded = (val: string, unit: string) => ({ evidence: [], fields: { m: { status: 'CODED' as const, value: val, unit } } });
    expect(compareMeasurementField(mCoded('10', 'cycles'), mCoded('10', 'cycles'), 'm')).toBe(true);
    expect(compareMeasurementField({ evidence: [], fields: {} }, { evidence: [], fields: {} }, 'm')).toBe(true);
    expect(compareMeasurementField({ evidence: [], fields: { m: { codes: ['NR'] } } }, { evidence: [], fields: { m: { status: 'NR' } } }, 'm')).toBe(true);
    expect(compareMeasurementField({ evidence: [], fields: { m: { status: 'NR' } } }, { evidence: [], fields: { m: { codes: ['NR'] } } }, 'm')).toBe(true);
    expect(compareMeasurementField({ evidence: [], fields: { m: { status: 'CODED' as const } } }, { evidence: [], fields: { m: { status: 'CODED' as const } } }, 'm')).toBe(true);
    expect(compareMeasurementField({ evidence: [], fields: {} }, mCoded('1', 'h'), 'm')).toBe(false);
    expect(compareMeasurementField(mCoded('10', 'cycles'), mCoded('20', 'cycles'), 'm')).toBe(false);
  });
});
