import { describe, expect, it } from 'vitest';
import {
  computeCodingCheckReport,
  type CodebookFieldInput,
  type CodingCheckPairInput,
} from '../validation/coding-check';
import {
  compareMeasurementField,
  parseDurationToSeconds,
} from '../validation/coding-item-comparison';
import { computeBinaryAgreement } from '../validation/agreement-stats';

describe('domain/validation/coding-check', () => {
  const fields: readonly CodebookFieldInput[] = [
    {
      id: 'twin_label',
      label: 'Digital twin framing',
      section: 'A. Scope',
      type: 'single_choice',
      codes: [
        { code: 'DT_SELF', label: 'Self-labelled digital twin' },
        { code: 'DT_FUNCTIONAL', label: 'Functional twin, not labelled' },
      ],
    },
    {
      id: 'domain',
      label: 'Application domain',
      section: 'A. Scope',
      type: 'multi_choice',
      codes: [
        { code: 'MANUF', label: 'Manufacturing' },
        { code: 'ENERGY', label: 'Energy' },
        { code: 'MOBILITY', label: 'Mobility' },
      ],
    },
    {
      id: 'hardware_units',
      label: 'Hardware computing units',
      section: 'B. Hardware',
      type: 'item_list',
    },
    {
      id: 'runtime_measurements',
      label: 'Runtime resource measurements',
      section: 'C. Runtime evidence',
      type: 'item_list',
    },
    {
      id: 'power_source',
      label: 'Power source',
      section: 'D. Deployment context',
      type: 'single_choice',
      codes: [
        { code: 'MAINS', label: 'Mains power' },
        { code: 'BATTERY', label: 'Battery power' },
      ],
    },
    {
      id: 'trial_duration',
      label: 'Trial duration',
      section: 'D. Deployment context',
      type: 'measurement',
    },
  ];

  it('handles empty sample gracefully', () => {
    const report = computeCodingCheckReport(fields, []);
    expect(report.totalPapers).toBe(0);
    expect(report.totalFieldInstances).toBe(0);
    expect(report.totalCorrections).toBe(0);
    expect(report.percentFieldsCorrected).toBe(0);
    expect(report.items).toHaveLength(0);
  });

  it('computes Cohen kappa undefined (null -> "n/a") for single-category ratings', () => {
    const pairs: CodingCheckPairInput[] = Array.from({ length: 5 }, (_, i) => ({
      recordId: `rec-${i}`,
      aiPayload: { evidence: [], fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: [] } } },
      humanPayload: { evidence: [], fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: [] } } },
    }));

    const report = computeCodingCheckReport([fields[0]!], pairs);
    const item = report.items[0]!;
    expect(item.doubleCodedCount).toBe(5);
    expect(item.agreedCount).toBe(5);
    expect(item.agreementRate).toBe(1.0);
    expect(item.cohensKappa).toBeNull();
    expect(item.correctionsCount).toBe(0);
    expect(item.status).toBe('VERIFIED');
  });

  it('computes Cohen kappa = 1.00 for perfect agreement across multiple categories', () => {
    const pairs: CodingCheckPairInput[] = [
      { recordId: 'r1', aiPayload: { evidence: [], fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: [] } } }, humanPayload: { evidence: [], fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: [] } } } },
      { recordId: 'r2', aiPayload: { evidence: [], fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: [] } } }, humanPayload: { evidence: [], fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: [] } } } },
      { recordId: 'r3', aiPayload: { evidence: [], fields: { twin_label: { codes: ['DT_FUNCTIONAL'], evidence_ids: [] } } }, humanPayload: { evidence: [], fields: { twin_label: { codes: ['DT_FUNCTIONAL'], evidence_ids: [] } } } },
      { recordId: 'r4', aiPayload: { evidence: [], fields: { twin_label: { codes: ['DT_FUNCTIONAL'], evidence_ids: [] } } }, humanPayload: { evidence: [], fields: { twin_label: { codes: ['DT_FUNCTIONAL'], evidence_ids: [] } } } },
    ];

    const report = computeCodingCheckReport([fields[0]!], pairs);
    const item = report.items[0]!;
    expect(item.agreementRate).toBe(1.0);
    expect(item.cohensKappa).toBe(1.0);
    expect(item.correctionsCount).toBe(0);
    expect(item.status).toBe('VERIFIED');
  });

  it('computes single-choice agreement, kappa, and correction for disagreement', () => {
    const pairs: CodingCheckPairInput[] = [
      { recordId: 'r1', aiPayload: { evidence: [], fields: { power_source: { codes: ['MAINS'], evidence_ids: [] } } }, humanPayload: { evidence: [], fields: { power_source: { codes: ['MAINS'], evidence_ids: [] } } } },
      { recordId: 'r2', aiPayload: { evidence: [], fields: { power_source: { codes: ['MAINS'], evidence_ids: [] } } }, humanPayload: { evidence: [], fields: { power_source: { codes: ['MAINS'], evidence_ids: [] } } } },
      { recordId: 'r3', aiPayload: { evidence: [], fields: { power_source: { codes: ['BATTERY'], evidence_ids: [] } } }, humanPayload: { evidence: [], fields: { power_source: { codes: ['BATTERY'], evidence_ids: [] } } } },
      { recordId: 'r4', aiPayload: { evidence: [], fields: { power_source: { codes: ['BATTERY'], evidence_ids: [] } } }, humanPayload: { evidence: [], fields: { power_source: { codes: ['BATTERY'], evidence_ids: [] } } } },
      { recordId: 'r5', aiPayload: { evidence: [], fields: { power_source: { codes: ['MAINS'], evidence_ids: [] } } }, humanPayload: { evidence: [], fields: { power_source: { codes: ['BATTERY'], evidence_ids: [] } } } },
    ];

    const report = computeCodingCheckReport([fields[4]!], pairs);
    const item = report.items[0]!;
    expect(item.doubleCodedCount).toBe(5);
    expect(item.agreedCount).toBe(4);
    expect(item.agreementRate).toBe(0.8);
    expect(item.cohensKappa).toBe(0.6154);
    expect(item.correctionsCount).toBe(1);
    expect(item.status).toBe('NEEDS_REVIEW');
  });

  it('computes multi-choice agreement per code (present/absent)', () => {
    const pairs: CodingCheckPairInput[] = [
      { recordId: 'r1', aiPayload: { evidence: [], fields: { domain: { codes: ['MANUF'], evidence_ids: [] } } }, humanPayload: { evidence: [], fields: { domain: { codes: ['MANUF'], evidence_ids: [] } } } },
      { recordId: 'r2', aiPayload: { evidence: [], fields: { domain: { codes: ['MANUF'], evidence_ids: [] } } }, humanPayload: { evidence: [], fields: { domain: { codes: ['MANUF', 'ENERGY'], evidence_ids: [] } } } },
    ];

    const report = computeCodingCheckReport([fields[1]!], pairs);
    const item = report.items[0]!;
    expect(item.doubleCodedCount).toBe(2);
    expect(item.agreementRate).toBe(0.8333);
    expect(item.correctionsCount).toBe(1);
    expect(item.status).toBe('NEEDS_REVIEW');
  });

  it('evaluates measurement fields: duration normalization, single_run, and disagreements', () => {
    expect(parseDurationToSeconds('120', 'min')).toBe(7200);
    expect(parseDurationToSeconds('2', 'h')).toBe(7200);
    expect(parseDurationToSeconds('30', 's')).toBe(30);
    expect(parseDurationToSeconds('1', 'days')).toBe(86400);
    expect(parseDurationToSeconds('1', 'months')).toBe(2592000);
    expect(parseDurationToSeconds('invalid', 'h')).toBeNull();
    expect(parseDurationToSeconds('10', 'unknown_unit')).toBeNull();

    // 1. Both agree with unit normalization: 120 min vs 2 h
    const pAgreeUnit: CodingCheckPairInput = {
      recordId: 'm1',
      aiPayload: { evidence: [], fields: { trial_duration: { status: 'CODED', value: '120', unit: 'min', single_run: true } } },
      humanPayload: { evidence: [], fields: { trial_duration: { status: 'CODED', value: '2', unit: 'h', single_run: true } } },
    };
    expect(compareMeasurementField(pAgreeUnit.aiPayload, pAgreeUnit.humanPayload, 'trial_duration')).toBe(true);

    // 2. Both agree on NR
    const pAgreeNr: CodingCheckPairInput = {
      recordId: 'm2',
      aiPayload: { evidence: [], fields: { trial_duration: { status: 'NR', items: [] } } },
      humanPayload: { evidence: [], fields: { trial_duration: { status: 'NR', items: [] } } },
    };
    expect(compareMeasurementField(pAgreeNr.aiPayload, pAgreeNr.humanPayload, 'trial_duration')).toBe(true);

    // 3. Disagree: 24h vs 48h
    const pDisagreeVal: CodingCheckPairInput = {
      recordId: 'm3',
      aiPayload: { evidence: [], fields: { trial_duration: { status: 'CODED', value: '24', unit: 'h', single_run: true } } },
      humanPayload: { evidence: [], fields: { trial_duration: { status: 'CODED', value: '48', unit: 'h', single_run: true } } },
    };
    expect(compareMeasurementField(pDisagreeVal.aiPayload, pDisagreeVal.humanPayload, 'trial_duration')).toBe(false);

    // 4. Disagree: single_run true vs false
    const pDisagreeSingle: CodingCheckPairInput = {
      recordId: 'm4',
      aiPayload: { evidence: [], fields: { trial_duration: { status: 'CODED', value: '2', unit: 'h', single_run: true } } },
      humanPayload: { evidence: [], fields: { trial_duration: { status: 'CODED', value: '2', unit: 'h', single_run: false } } },
    };
    expect(compareMeasurementField(pDisagreeSingle.aiPayload, pDisagreeSingle.humanPayload, 'trial_duration')).toBe(false);

    // 5. Disagree: one NR, one CODED
    const pDisagreeNr: CodingCheckPairInput = {
      recordId: 'm5',
      aiPayload: { evidence: [], fields: { trial_duration: { status: 'NR', items: [] } } },
      humanPayload: { evidence: [], fields: { trial_duration: { status: 'CODED', value: '2', unit: 'h', single_run: true } } },
    };
    expect(compareMeasurementField(pDisagreeNr.aiPayload, pDisagreeNr.humanPayload, 'trial_duration')).toBe(false);

    // Test computeCodingCheckReport with measurement field
    const report = computeCodingCheckReport([fields[5]!], [pAgreeUnit, pAgreeNr, pDisagreeVal]);
    expect(report.totalPapers).toBe(3);
    expect(report.totalFieldInstances).toBe(3);
    expect(report.totalCorrections).toBe(1);
    expect(report.fieldInstanceAgreement).toBe(0.6667);
    expect(report.items[0]?.cohensKappa).toBeNull();
    expect(report.items[0]?.status).toBe('NEEDS_REVIEW');

    const reportVerified = computeCodingCheckReport([fields[5]!], [pAgreeUnit, pAgreeNr]);
    expect(reportVerified.items[0]?.status).toBe('VERIFIED');
  });

  it('returns null Cohen kappa and AC1 when pe = 1 in binary agreement (degenerate case)', () => {
    // 5 pairs, all agreed on INCLUDE
    const agreement = computeBinaryAgreement([
      { recordId: '1', referenceDecision: 'INCLUDE', testDecision: 'INCLUDE' },
      { recordId: '2', referenceDecision: 'INCLUDE', testDecision: 'INCLUDE' },
      { recordId: '3', referenceDecision: 'INCLUDE', testDecision: 'INCLUDE' },
    ]);
    expect(agreement.percentAgreement).toBe(1.0);
    expect(agreement.cohensKappa).toBeNull();
    expect(agreement.gwetsAc1).toBe(1);
  });
});
