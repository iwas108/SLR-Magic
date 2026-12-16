import { describe, expect, it } from 'vitest';
import {
  type CodebookFieldInput,
  type CodingCheckPairInput,
  computeCodingCheckReport,
} from '../validation/coding-check';
import {
  compareMeasurementField,
  compareNumericOrStringValues,
  comparePairedItemValues,
  compareUnits,
} from '../validation/coding-item-comparison';

describe('domain/validation/coding-item-comparison (units, numbers, and NR items)', () => {
  it('compares units with case-sensitivity and Greek mu / u equivalence (Point 6)', () => {
    expect(compareUnits('ms', 'Ms')).toBe(false);
    expect(compareUnits('KB', 'kb')).toBe(false);
    expect(compareUnits('µs', 'us')).toBe(true);
    expect(compareUnits('\u03BCs', 'us')).toBe(true);
    expect(compareUnits('\u00B5s', 'µs')).toBe(true);
    expect(compareUnits('mW', 'mW')).toBe(true);
  });

  it('compares numeric values with 1e-6 relative tolerance and thousands commas (Point 6)', () => {
    expect(compareNumericOrStringValues('0', '0')).toBe(true);
    expect(compareNumericOrStringValues('124.6', '124.60')).toBe(true);
    expect(compareNumericOrStringValues('2048', '2,048')).toBe(true);
    expect(compareNumericOrStringValues('124.6', '124.7')).toBe(false);
    expect(compareNumericOrStringValues('0', '0.0000001')).toBe(false);
    expect(compareNumericOrStringValues('foo', 'foo')).toBe(true);
    expect(compareNumericOrStringValues('foo', 'bar')).toBe(false);
  });

  it('uses tolerant numeric & unit comparisons in measurement fields', () => {
    const mk = (val: string, unit: string) => ({
      evidence: [],
      fields: {
        latency: { status: 'CODED' as const, value: val, unit, single_run: true },
      },
    });

    expect(compareMeasurementField(mk('0', 's'), mk('0', 's'), 'latency')).toBe(true);
    expect(compareMeasurementField(mk('124.6', 'µs'), mk('124.60', 'us'), 'latency')).toBe(true);
    expect(compareMeasurementField(mk('2,048', 'KB'), mk('2048', 'KB'), 'latency')).toBe(true);
    expect(compareMeasurementField(mk('100', 'ms'), mk('100', 'Ms'), 'latency')).toBe(false);

    const mField: CodebookFieldInput = { id: 'latency', section: 'D', type: 'measurement' };
    const repMismatch = computeCodingCheckReport([mField], [
      { recordId: 'r1', aiPayload: mk('100', 'ms'), humanPayload: mk('200', 'ms') },
    ]);
    expect(repMismatch.items[0]!.status).toBe('NEEDS_REVIEW');
    expect(repMismatch.items[0]!.correctionsCount).toBe(1);
  });

  it('uses tolerant numeric & unit comparisons in paired item lists', () => {
    const rtA = { metric: 'latency', value: '124.6', unit: 'µs', location: 'p. 5', evidence_ids: [] };
    const rtB = { metric: 'latency', value: '124.60', unit: 'us', location: 'p. 5', evidence_ids: [] };
    const rtC = { metric: 'latency', value: '124.6', unit: 'Ms', location: 'p. 5', evidence_ids: [] };
    expect(comparePairedItemValues('runtime_measurements', rtA, rtB)).toBe(true);
    expect(comparePairedItemValues('runtime_measurements', rtA, rtC)).toBe(false);

    const rbA = { limit_value: '2,048', unit: 'KB', evidence_ids: [] };
    const rbB = { limit_value: '2048', unit: 'KB', evidence_ids: [] };
    const rbC = { limit_value: '2048', unit: 'kb', evidence_ids: [] };
    expect(comparePairedItemValues('resource_budget', rbA, rbB)).toBe(true);
    expect(comparePairedItemValues('resource_budget', rbA, rbC)).toBe(false);
  });

  it('does not filter out NR model_verbatim or dimension from item-lists (Point 5)', () => {
    const fields: CodebookFieldInput[] = [
      { id: 'hardware_units', section: 'C', type: 'item_list' },
    ];

    const matchingPair: CodingCheckPairInput = {
      recordId: 'r1',
      aiPayload: {
        evidence: [],
        fields: {
          hardware_units: {
            status: 'CODED',
            items: [{ model_verbatim: 'NR', tier: 'MCU', role: 'EDGE', evidence_ids: [] }],
          },
        },
      },
      humanPayload: {
        evidence: [],
        fields: {
          hardware_units: {
            status: 'CODED',
            items: [{ model_verbatim: 'NR', tier: 'MCU', role: 'EDGE', evidence_ids: [] }],
          },
        },
      },
    };

    const repMatch = computeCodingCheckReport(fields, [matchingPair]);
    expect(repMatch.items[0]!.agreedCount).toBe(1);
    expect(repMatch.items[0]!.correctionsCount).toBe(0);
    expect(repMatch.items[0]!.agreementRate).toBe(1.0);

    const differingPair: CodingCheckPairInput = {
      recordId: 'r2',
      aiPayload: {
        evidence: [],
        fields: {
          hardware_units: {
            status: 'CODED',
            items: [{ model_verbatim: 'NR', tier: 'MCU', role: 'EDGE', evidence_ids: [] }],
          },
        },
      },
      humanPayload: {
        evidence: [],
        fields: {
          hardware_units: {
            status: 'CODED',
            items: [{ model_verbatim: 'NR', tier: 'SBC', role: 'EDGE', evidence_ids: [] }],
          },
        },
      },
    };

    const repDiff = computeCodingCheckReport(fields, [differingPair]);
    expect(repDiff.items[0]!.agreedCount).toBe(0);
    expect(repDiff.items[0]!.correctionsCount).toBe(1);
    expect(repDiff.items[0]!.agreementRate).toBe(0);
  });
});
