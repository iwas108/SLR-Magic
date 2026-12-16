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
    record_id: 'rec-2',
    fields,
    evidence: [],
  };
}

describe('coding-check-export edge branches', () => {
  it('covers empty pairs, NR fields, fallback subfields, and constant kappa branches', () => {
    const extraFields: CodebookFieldInput[] = [
      { id: 'sc_nr', question: 'SC Question', section: 'A', type: 'single_choice' },
      { id: 'sc_ai_nr', label: 'SC AI NR', section: 'A', type: 'single_choice' },
      { id: 'sc_const', label: 'SC Const', section: 'A', type: 'single_choice' },
      { id: 'mc_empty', section: 'A', type: 'multi_choice', codes: [] },
      { id: 'mc_nocodes', section: 'A', type: 'multi_choice' },
      { id: 'mc_match', label: 'MC Match', section: 'A', type: 'multi_choice', codes: [{ code: 'A' }] },
      { id: 'meas_nr', label: 'Meas NR', section: 'C', type: 'measurement' },
      { id: 'meas_codes_nr', label: 'Meas Codes NR', section: 'C', type: 'measurement' },
      { id: 'meas_diff', label: 'Meas Diff', section: 'C', type: 'measurement' },
      { id: 'physical_footprint', label: 'FP', section: 'C', type: 'item_list' },
      { id: 'custom_list', label: 'Custom', section: 'C', type: 'item_list' },
      { id: 'runtime_measurements', label: 'RT', section: 'B', type: 'item_list' },
      { id: 'resource_budget', label: 'RB', section: 'B', type: 'item_list' },
      { id: 'models', label: 'Models', section: 'D', type: 'item_list' },
    ];

    expect(generateCodingCheckSummaryCsv(extraFields, [])).toContain('field_id,field_label');
    expect(generateCodingCheckDetailCsv(extraFields, [])).toContain('record_id,record_title');

    const pairs: CodingCheckExportPair[] = [
      {
        recordId: 'rec-2',
        humanPayload: makePayload({
          sc_nr: { codes: ['NR'], status: 'NR' },
          sc_ai_nr: { codes: ['A'], status: 'CODED' },
          sc_const: { codes: ['A'], status: 'CODED' },
          mc_empty: { codes: [], status: 'CODED' },
          mc_match: { codes: ['A'], status: 'CODED' },
          meas_nr: { status: 'NR' },
          meas_codes_nr: { codes: ['NR'], status: 'CODED' },
          meas_diff: { status: 'CODED' },
          physical_footprint: { items: [{ kind: 'RAM', value: '64', unit: 'MB', evidence_ids: [] }], status: 'CODED' },
          custom_list: { items: [{ foo: 'bar', evidence_ids: [] }], status: 'CODED' },
          runtime_measurements: {
            items: [{ dimension: 'LATENCY', measured_on: 'NODE', phase: 'RUN', metric: 'lat', value: '5', unit: 'ms', deployed: false, evidence_ids: [] }],
            status: 'CODED',
          },
          resource_budget: { items: [{ resource: 'MEM', value: '128', unit: 'MB', evidence_ids: [] }], status: 'CODED' },
          models: {
            items: [{ name_verbatim: 'MLP', family: 'NN', role: 'PRIMARY', host: 'EDGE', nature: 'ML', model_update: 'STATIC', evidence_ids: [] }],
            status: 'CODED',
          },
        }),
        aiPayload: makePayload({
          sc_nr: { codes: ['A'], status: 'CODED' },
          sc_ai_nr: { codes: ['NR'], status: 'NR' },
          sc_const: { codes: ['A'], status: 'CODED' },
          mc_empty: { codes: [], status: 'CODED' },
          mc_match: { codes: ['A'], status: 'CODED' },
          meas_codes_nr: { codes: ['NR'], status: 'CODED' },
          meas_diff: { value: '20', unit: 's', single_run: false, status: 'CODED' },
          physical_footprint: { items: [{ kind: 'RAM', value: '128', unit: 'MB', evidence_ids: [] }], status: 'CODED' },
          custom_list: { items: [{ foo: 'baz', evidence_ids: [] }], status: 'CODED' },
          runtime_measurements: {
            items: [{ dimension: 'LATENCY', measured_on: 'NODE', phase: 'RUN', metric: 'lat', value: '5', unit: 'ms', deployed: true, evidence_ids: [] }],
            status: 'CODED',
          },
          resource_budget: { items: [{ resource: 'MEM', value: '256', unit: 'MB', evidence_ids: [] }], status: 'CODED' },
          models: {
            items: [{ name_verbatim: 'MLP', family: 'NN', role: 'PRIMARY', host: 'EDGE', nature: 'ML', model_update: 'STATIC', evidence_ids: [] }],
            status: 'CODED',
          },
        }),
      },
    ];

    const detail = generateCodingCheckDetailCsv(extraFields, pairs);
    expect(detail).toContain('sc_nr,SC Question,A,single_choice,,,NR,A,no,code_mismatch');
    expect(detail).toContain('mc_match,MC Match,A,multi_choice,,,A,A,yes,');
    expect(detail).toContain('meas_nr,Meas NR,C,measurement,,,NR,NR,no,measurement_mismatch');
    expect(detail).toContain('meas_codes_nr,Meas Codes NR,C,measurement,,,NR,NR,yes,');
    expect(detail).toContain('meas_diff,Meas Diff,C,measurement,,,(single_run=false),20 s (single_run=false),no,measurement_mismatch');
    expect(detail).toContain('deployed (human=""false"" vs ai=""true"")');
    expect(detail).toContain('value (human=""64"" vs ai=""128"")');
    expect(detail).toContain('value (human=""128"" vs ai=""256"")');

    const summary = generateCodingCheckSummaryCsv(extraFields, pairs);
    expect(summary).toContain('unweighted_cohens_kappa_binary_per_code (n/a: constant)');
    expect(summary).toContain('sc_nr,SC Question');
  });
});
