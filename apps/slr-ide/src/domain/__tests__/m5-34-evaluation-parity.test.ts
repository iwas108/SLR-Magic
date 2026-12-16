import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { evaluateCodingPayload, findIncompleteSubfields } from '../coding/evaluate';
import { validateCodingPayload, type CodebookDef } from '../coding/validate';
import { computeCodingCheckReport } from '../validation/coding-check';
import { normalizeTrialDurationKey } from '../validation/coding-item-comparison';
import { generateAgreementReportCsv } from '../coding/agreement';
import type { Stage4Payload } from '../coding/types';
import {
  buildDefaultItemFromCodebook,
  getHardwareUnitRefOptions,
  getItemFieldEntries,
  getRuntimeDimensionCodes,
  nextHardwareUnitId,
  partitionMetricTypeCodes,
  resolveCodebookLabel,
  formatItemFieldLabel,
} from '../coding/codebook-form-helpers';

const codebook230 = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../docs/codebook_v2_draft.json'), 'utf8')
) as CodebookDef;

describe('M5.34 evaluateCodingPayload & codebook-form-helpers', () => {
  it('enforces D13, D15, D16, D17, D26, D29-D31 identically and flags INCOMPLETE for missing required subfields', () => {
    const payload: Stage4Payload = {
      evidence: [
        { id: 'E1', quote: 'Twin runs on STM32H743ZI.', location: 'Sec 3' },
        { id: 'E2', quote: 'OPAL-RT emulates the plant.', location: 'Sec 3' },
        { id: 'E3', quote: 'Inference step 120 us on STM32.', location: 'Table 2' },
        { id: 'E4', quote: 'Startup took 2.5 s.', location: 'Sec 4' },
        { id: 'E5', quote: 'Plot shows memory.', location: 'Fig 5' },
        { id: 'E6', quote: 'E2E latency 50 ms.', location: 'Sec 4' },
        { id: 'E7', quote: 'Network delay 12 ms.', location: 'Sec 4' },
      ],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] },
        domain: { codes: ['MANUF'], evidence_ids: ['E1'] },
        hardware_units: {
          status: 'CODED',
          items: [
            { unit_id: 'H1', model_verbatim: 'STM32H743ZI', spec_verbatim: '', cost_verbatim: '', tier: 'MCU', role: 'TWIN_HOST', evidence_ids: ['E1'] },
            { unit_id: 'H2', model_verbatim: 'OPAL-RT', spec_verbatim: '', cost_verbatim: '', tier: 'RT_SIM', role: 'PLANT_EMULATOR', evidence_ids: ['E2'] },
          ],
        },
        topology: { codes: ['EDGE_ONLY'], evidence_ids: ['E1'] },
        runtime_measurements: {
          status: 'CODED',
          items: [
            { dimension: 'LATENCY', metric_type: 'LAT_STEP', metric_verbatim: 'step', value: '120', unit: 'us', statistic: 'MEAN', scope: 'MODEL', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', configuration: '', deployed: true, location: 'Table 2', evidence_ids: ['E3'] },
            { dimension: 'ENERGY', metric_type: 'EN_POWER', metric_verbatim: 'power on RT_SIM', value: '50', unit: 'W', statistic: 'MEAN', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H2', configuration: '', deployed: false, location: 'Sec 3', evidence_ids: ['E2'] },
            { dimension: 'COMPUTE_UTIL', metric_type: 'CU_FPGA_RES', metric_verbatim: 'LUTs', value: '1000', unit: 'LUT', statistic: 'NOT_STATED', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', configuration: '', deployed: true, location: 'Sec 4', evidence_ids: ['E4'] },
            { dimension: 'MEMORY', metric_type: 'MEM_RAM', metric_verbatim: 'read from figure only', value: '128', unit: 'KB', statistic: 'MAX', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', configuration: '', deployed: true, location: 'Fig 5', evidence_ids: ['E5'] },
            { dimension: 'NETWORK', metric_type: 'NET_DELAY', metric_verbatim: 'sync delay', value: '12', unit: 'ms', statistic: 'MEAN', scope: 'END_TO_END', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', configuration: '', deployed: true, location: 'Sec 4', evidence_ids: ['E7'] },
          ],
        },
        resource_budget: { status: 'NR', items: [] },
        power_source: { codes: ['MAINS'], evidence_ids: ['E1'] },
        test_setting: { codes: ['HIL'], evidence_ids: ['E2'] },
        trial_duration: { status: 'CODED', value: '2', unit: 'h', single_run: true, location: 'Sec 4', evidence_ids: ['E1'] },
        physical_twin_type: { codes: ['EMULATED'], evidence_ids: ['E2'] },
        physical_footprint: { status: 'CODED', items: [{ kind: 'SIZE', value: '10', unit: 'cm', device_ref: 'H1', location: 'Sec 3', evidence_ids: ['E1'] }] },
        models: {
          status: 'CODED',
          items: [
            { name_verbatim: 'EKF', family: 'ESTIMATOR', function: 'STATE_ESTIMATION', role: 'DEPLOYED', host: 'EDGE', device_ref: 'H1', model_update: 'STATIC', accuracy_reporting: 'ON_TARGET', accuracy_metric_verbatim: 'RMSE 0.1', asset_nature: 'PHYSICAL', evidence_ids: ['E1'] },
          ],
        },
        optimisation: { codes: ['NONE'], evidence_ids: ['E1'] },
        actuation: { codes: ['ADVISORY'], evidence_ids: ['E1'] },
        control_paradigm: { codes: ['NA'], evidence_ids: [] },
        protocols: { status: 'NR', items: [] },
        data_model: { codes: ['NR'], evidence_ids: [] },
        barriers: { codes: ['NR'], evidence_ids: [] },
      },
    };

    const res = evaluateCodingPayload({ payload, codebook: codebook230, verifyQuotes: false });
    expect(res.derived.status_LATENCY).toBe('R');
    expect(res.derived.status_ENERGY).toBe('M'); // H2 is PLANT_EMULATOR RT_SIM (D15)
    expect(res.derived.status_COMPUTE_UTIL).toBe('M'); // CU_FPGA_RES excluded from R (D17)
    expect(res.derived.status_MEMORY).toBe('M'); // read from figure only (D26)
    expect(res.derived.status_NETWORK).toBe('R'); // END_TO_END allowed for NETWORK (D16)
    expect(res.derived.status_THERMAL).toBe('N');
    expect(res.derived.TARGET_NOT_EDGE_TWIN_HOST).toBe(true);
    expect(res.derived.NO_R_DESPITE_EC6).toBe(false);
    expect(res.derived.footprint_status).toBe('SIZE_MASS');
    expect(res.validation.status).toBe('VALID_WITH_FLAGS');

    // Empty new row marks INCOMPLETE when allowIncomplete=true
    const incompletePayload: Stage4Payload = {
      ...payload,
      fields: {
        ...payload.fields,
        hardware_units: {
          status: 'CODED',
          items: [buildDefaultItemFromCodebook(codebook230.fields.find((f) => f.id === 'hardware_units')!, [])],
        },
      },
    };
    const incRes = evaluateCodingPayload({ payload: incompletePayload, codebook: codebook230, verifyQuotes: false, allowIncomplete: true });
    expect(incRes.validation.status).toBe('INCOMPLETE');
    expect(incRes.incompleteSubfields.some((i) => i.subfield === 'tier')).toBe(true);
    expect(incRes.incompleteSubfields.some((i) => i.subfield === 'role')).toBe(true);
  });

  it('covers codebook-form-helpers for 6 dimensions, device_ref options, metric_type partitioning, and labels', () => {
    expect(getRuntimeDimensionCodes(codebook230)).toEqual([
      'LATENCY', 'MEMORY', 'ENERGY', 'THERMAL', 'NETWORK', 'COMPUTE_UTIL',
    ]);
    const hwOpts = getHardwareUnitRefOptions([
      { unit_id: 'H1', model_verbatim: 'STM32', tier: 'MCU', evidence_ids: [] },
      { unit_id: 'H1', model_verbatim: 'Dup', tier: 'MCU', evidence_ids: [] },
      { unit_id: '', model_verbatim: 'Empty', evidence_ids: [] },
    ]);
    expect(hwOpts).toEqual([{ unitId: 'H1', label: 'H1 — STM32 · MCU' }]);

    const rtField = codebook230.fields.find((f) => f.id === 'runtime_measurements')!;
    const mtCodes = rtField.item_fields!.metric_type!.codes!;
    const part = partitionMetricTypeCodes(mtCodes, 'LATENCY');
    expect(part.matching.map((c) => c.code)).toEqual(['LAT_STEP', 'LAT_CYCLE', 'LAT_E2E', 'LAT_STARTUP', 'OTHER']);
    expect(part.other.length).toBeGreaterThan(0);

    expect(resolveCodebookLabel(codebook230, 'hardware_units', 'EDGE_SERVER', 'tier')).toBe(
      'PC / laptop / workstation / server (not edge hardware)'
    );
    expect(formatItemFieldLabel('metric_type')).toBe('Metric Type');
    expect(formatItemFieldLabel('custom_sub_field')).toBe('Custom Sub Field');
    expect(resolveCodebookLabel(codebook230, 'twin_label', 'DT_SELF')).toContain('Self');
    expect(resolveCodebookLabel(codebook230, 'unknown_field', 'X_Y')).toBe('X_Y');
  });

  it('covers remaining branches in evaluate, validate, codebook-form-helpers, and physical_footprint comparison', () => {
    const valNoVerify = validateCodingPayload({
      payload: { evidence: [{ id: 'E1', quote: 'some quote', location: 'p1' }], fields: {} },
      codebook: codebook230,
      verifyQuotes: false,
    });
    expect(valNoVerify.verifiedPayload.evidence).toHaveLength(1);

    const synthField = {
      id: 'synth_list',
      label: 'Synth',
      type: 'item_list' as const,
      item_fields: {
        flag: { type: 'boolean', label: 'Flag' },
        refs: { type: 'evidence_ref', label: 'Refs' },
      },
    };
    const synthRow = buildDefaultItemFromCodebook(synthField as unknown as CodebookDef['fields'][number]);
    expect(synthRow.flag).toBeUndefined();
    expect(synthRow.refs).toEqual([]);
    expect(synthRow.evidence_ids).toEqual([]);
    const rtDefault = buildDefaultItemFromCodebook(codebook230.fields.find((f) => f.id === 'runtime_measurements')!);
    expect(rtDefault.deployed).toBeUndefined();
    expect(findIncompleteSubfields({ evidence: [], fields: { runtime_measurements: { status: 'CODED', items: [{ ...rtDefault, dimension: 'LATENCY', metric_type: 'LAT_STEP', metric_verbatim: 's', statistic: 'MEAN', scope: 'MODEL', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', evidence_ids: [] }] } } }, { version: '2.3.0', fields: [codebook230.fields.find((f) => f.id === 'runtime_measurements')!] }).some((i) => i.subfield === 'deployed')).toBe(true);

    expect(getRuntimeDimensionCodes({ version: '1.0.0', fields: [] })).toContain('SIZE_MASS');
    expect(getRuntimeDimensionCodes({ version: '2.3.0', fields: [] })).not.toContain('SIZE_MASS');
    expect(getRuntimeDimensionCodes({ version: 'invalid', fields: [] })).not.toContain('SIZE_MASS');

    expect(getHardwareUnitRefOptions([
      { unit_id: '', evidence_ids: [] },
      { unit_id: 'H1', evidence_ids: [] },
      { unit_id: 'H1', model_verbatim: 'dup', evidence_ids: [] },
    ])).toEqual([{ unitId: 'H1', label: 'H1' }]);

    const trialDef = codebook230.fields.find((f) => f.id === 'trial_duration')!;
    const incompleteIssues = findIncompleteSubfields(
      {
        evidence: [],
        fields: {
          trial_duration: { status: 'CODED', value: '5', unit: 'min', location: '', evidence_ids: [] },
          hardware_units: { status: 'CODED', items: [] },
        },
      },
      {
        version: '2.3.0',
        fields: [
          { ...trialDef, item_fields: { location: { type: 'string' } } },
          { id: 'hardware_units', type: 'item_list', optional: false },
          { id: 'twin_label', type: 'single_choice' },
        ],
      }
    );
    expect(incompleteIssues.some((i) => i.subfield === 'location')).toBe(true);
    expect(incompleteIssues.some((i) => i.subfield === 'items')).toBe(true);

    const missingValIssues = findIncompleteSubfields(
      { evidence: [], fields: { trial_duration: { status: 'CODED', value: '', unit: undefined, evidence_ids: [] } } },
      { version: '2.3.0', fields: [trialDef] }
    );
    expect(missingValIssues.some((i) => i.subfield === 'value')).toBe(true);

    expect(() => evaluateCodingPayload({
      payload: { evidence: [], fields: {} },
      codebook: { version: 'bad', fields: [] },
      allowIncomplete: true,
    })).toThrow(/Unparseable codebook version/);

    const pfField = codebook230.fields.find((f) => f.id === 'physical_footprint')!;
    const pfReport = computeCodingCheckReport([{ ...pfField, section: pfField.section ?? '' }], [
      {
        recordId: 'r1',
        aiPayload: { evidence: [], fields: { physical_footprint: { status: 'CODED', items: [{ kind: 'SIZE', value: '10', unit: 'mm', evidence_ids: [] }] } } },
        humanPayload: { evidence: [], fields: { physical_footprint: { status: 'CODED', items: [{ kind: 'SIZE', value: '10.0', unit: 'mm', evidence_ids: [] }] } } },
      },
      {
        recordId: 'r2',
        aiPayload: { evidence: [], fields: { physical_footprint: { status: 'CODED', items: [{ kind: 'MASS', value: '500', unit: 'g', evidence_ids: [] }] } } },
        humanPayload: { evidence: [], fields: { physical_footprint: { status: 'CODED', items: [{ kind: 'MASS', value: '600', unit: 'g', evidence_ids: [] }] } } },
      },
    ]);
    expect(pfReport.totalPapers).toBe(2);
    expect(pfReport.items.length).toBeGreaterThan(0);

    // nextHardwareUnitId & partitionMetricTypeCodes without dimension
    expect(nextHardwareUnitId([{ unit_id: 'H3', evidence_ids: [] }, { unit_id: 'custom', evidence_ids: [] }])).toBe('H4');
    const rtField = codebook230.fields.find((f) => f.id === 'runtime_measurements')!;
    const mtCodes = rtField.item_fields!.metric_type!.codes!;
    expect(partitionMetricTypeCodes(mtCodes).other).toEqual([]);

    const valUndef = validateCodingPayload({ payload: { fields: {} } as unknown as Stage4Payload, codebook: { version: '2.3.0', fields: [] }, verifyQuotes: false });
    expect(valUndef.verifiedPayload.evidence).toEqual([]);
    const twField = codebook230.fields.find((f) => f.id === 'twin_label')!;
    expect(evaluateCodingPayload({ payload: { evidence: [{ id: 'E1', quote: 'q', location: 'p1' }], fields: { twin_label: { codes: ['BAD_CODE'], evidence_ids: ['E1'] } } }, codebook: { version: '2.3.0', fields: [twField] }, allowIncomplete: true }).validation.status).toBe('INVALID');
    expect(evaluateCodingPayload({ payload: { evidence: [{ id: 'E1', quote: 'unverified quote text', location: 'p1' }], fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] } } }, codebook: { version: '2.3.0', fields: [twField] }, fullText: 'completely different full text', allowIncomplete: true }).validation.status).toBe('VALID_WITH_FLAGS');
    expect(
      evaluateCodingPayload({
        payload: { evidence: [{ id: 'E1', quote: 'self twin', location: 'p1' }], fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] } } },
        codebook: { version: '1.0.0', fields: [codebook230.fields.find((f) => f.id === 'twin_label')!] },
        verifyQuotes: false,
        allowIncomplete: true,
      }).validation.status
    ).toBe('VALID');

    // generateAgreementReportCsv with excludedIncomplete
    const csv = generateAgreementReportCsv([], [{ recordId: 'r1', reason: 'incomplete' }]);
    expect(csv).toContain('excluded_incomplete_count');

    // Remaining codebook-form-helpers, evaluate, and coding-item-comparison branches
    expect(getItemFieldEntries({ id: 'x', type: 'item_list' })).toEqual([]);
    expect(nextHardwareUnitId([{ evidence_ids: [] }])).toBe('H1');
    expect(getHardwareUnitRefOptions([{ evidence_ids: [] }])).toEqual([]);
    expect(resolveCodebookLabel(codebook230, 'runtime_measurements', 'MISSING_CODE', 'dimension')).toBe('MISSING_CODE');

    expect(normalizeTrialDurationKey(null)).toBe('NR');
    expect(normalizeTrialDurationKey({ codes: ['NR'] })).toBe('NR');
    expect(normalizeTrialDurationKey({ status: 'CODED' })).toBe('RAW:_|SINGLE:0');
    expect(normalizeTrialDurationKey({ status: 'CODED', value: '500 steps', unit: 'steps', single_run: true })).toBe('RAW:500 steps_steps|SINGLE:1');
    expect(normalizeTrialDurationKey({ status: 'CODED', value: '10', unit: 's', single_run: false })).toBe('SEC:10|SINGLE:0');
    expect(findIncompleteSubfields({} as never, { version: '2.3.0' } as never)).toEqual([]);
    expect(findIncompleteSubfields({ evidence: [], fields: { twin_label: {} as never } }, { version: '2.3.0', fields: [twField] }).length).toBeGreaterThan(0);
    expect(evaluateCodingPayload({ payload: { evidence: [{ id: 'E1', quote: 'unverified', location: 'p1' }], fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] } } }, codebook: { version: '1.0.0', fields: [twField] }, fullText: 'other', allowIncomplete: false }).validation.status).toBe('VALID_WITH_FLAGS');
    expect(evaluateCodingPayload({ payload: { evidence: [{ id: 'E1', quote: 'self', location: 'p1' }], fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] } } }, codebook: { version: '1.0.0', fields: [twField] }, verifyQuotes: false, allowIncomplete: false }).validation.status).toBe('VALID');
    expect(evaluateCodingPayload({ payload: { evidence: [], fields: { twin_label: { codes: ['BAD'], evidence_ids: [] } } }, codebook: { version: '1.0.0', fields: [twField] }, allowIncomplete: false }).validation.status).toBe('INVALID');
    expect(evaluateCodingPayload({ payload: { evidence: [{ id: 'E1', quote: 'one two three four', location: 'p1' }], fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] } } }, codebook: { version: '1.0.0', fields: [twField] }, maxQuoteWords: 2, verifyQuotes: false, allowIncomplete: false }).validation.status).toBe('VALID_WITH_FLAGS');
    const rbProtIssues = findIncompleteSubfields(
      { evidence: [], fields: { runtime_measurements: { status: 'CODED', items: [{ value: '10', location: '', evidence_ids: [] }] }, resource_budget: { status: 'CODED', items: [{ resource: '', limit_value: '', evidence_ids: [] }] }, physical_footprint: { status: 'CODED', items: [{ kind: 'SIZE', device_ref: 'H1', location: 'Sec 1', value: '', unit: '', evidence_ids: [] }] }, protocols: { status: 'CODED', items: [{ name_verbatim: '', evidence_ids: [] }] } } },
      { version: '2.3.0', fields: [codebook230.fields.find((f) => f.id === 'runtime_measurements')!, { id: 'resource_budget', type: 'item_list', item_fields: { resource: { type: 'string' }, limit_value: { type: 'string' } } }, codebook230.fields.find((f) => f.id === 'physical_footprint')!, codebook230.fields.find((f) => f.id === 'protocols')!] }
    );
    expect(rbProtIssues.some((i) => i.subfield === 'limit_value')).toBe(true);
    expect(rbProtIssues.some((i) => i.subfield === 'value')).toBe(true);
    expect(rbProtIssues.some((i) => i.subfield === 'name_verbatim')).toBe(true);
    const pfEmptyReport = computeCodingCheckReport([{ ...pfField, section: pfField.section ?? '' }], [
      {
        recordId: 'r3',
        aiPayload: { evidence: [], fields: { physical_footprint: { status: 'CODED', items: [{ evidence_ids: [] }] } } },
        humanPayload: { evidence: [], fields: { physical_footprint: { status: 'CODED', items: [{ evidence_ids: [] }] } } },
      },
    ]);
    expect(pfEmptyReport.totalPapers).toBe(1);

    const optAndEmptyCodes = findIncompleteSubfields(
      {
        evidence: [],
        fields: {
          twin_label: { codes: [], evidence_ids: [] },
          models: { status: 'CODED', items: [{ host: 'NR', name_verbatim: 'M', accuracy_metric_verbatim: 'MSE', evidence_ids: [] }] },
          physical_footprint: { status: 'CODED', items: [{ kind: 'NR', device_ref: 'H1', location: 'Sec 1', evidence_ids: [] }] },
        },
      },
      {
        version: '2.3.0',
        fields: [
          codebook230.fields.find((f) => f.id === 'twin_label')!,
          { id: 'opt_field', type: 'single_choice', optional: true },
          codebook230.fields.find((f) => f.id === 'models')!,
          codebook230.fields.find((f) => f.id === 'physical_footprint')!,
        ],
      }
    );
    expect(optAndEmptyCodes.some((i) => i.subfield === 'codes')).toBe(true);
  });
});
