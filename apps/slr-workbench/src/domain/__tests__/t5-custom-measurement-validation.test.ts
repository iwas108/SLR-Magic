import { describe, expect, it } from 'vitest';
import { evaluateCodingPayload } from '../coding/evaluate';
import type { CodebookDef } from '../coding/validate';

const CUSTOM_CODEBOOK: CodebookDef = {
  version: '1.0.0',
  fields: [
    {
      id: 'reported_metrics',
      type: 'measurement',
      item_fields: {
        metric_name: { type: 'text' },
        metric_value: { type: 'text' },
        evidence_quote: { type: 'evidence_ref' },
      },
    },
    {
      id: 'std_metric',
      type: 'measurement',
      optional: true,
    },
  ],
};

describe('T5 custom measurement schema validation', () => {
  it('accepts custom measurement item_fields (metric_name/metric_value/evidence_quote) without literal value/unit', () => {
    const res = evaluateCodingPayload({
      codebook: CUSTOM_CODEBOOK,
      payload: {
        evidence: [{ id: 'E1', quote: 'latency 12.4 ms on ESP32-S3', location: 'Page 2' }],
        fields: {
          reported_metrics: {
            status: 'CODED',
            metric_name: 'inference latency',
            metric_value: '12.4 ms',
            evidence_quote: ['E1'],
          } as never,
          std_metric: { status: 'NR' },
        },
      },
      fullText: '--- Page 2 ---\nThe device achieved latency 12.4 ms on ESP32-S3.',
    });
    expect(res.validation.status).toBe('VALID');
    expect(res.incompleteSubfields).toHaveLength(0);

    const literalQuoteRes = evaluateCodingPayload({
      codebook: CUSTOM_CODEBOOK,
      payload: {
        evidence: [],
        fields: {
          reported_metrics: { status: 'CODED', metric_name: 'latency', metric_value: '12.4 ms', evidence_quote: ['achieving 12.4 ms [Page 2]'] } as never,
          std_metric: { status: 'NR' },
        },
      },
    });
    expect(literalQuoteRes.validation.status).toBe('VALID');
  });

  it('flags MEASUREMENT_VALUE_REQUIRED when CODED custom measurement has empty subfields, and treats omitted status as NR', () => {
    const missing = evaluateCodingPayload({
      codebook: CUSTOM_CODEBOOK,
      allowIncomplete: true,
      payload: {
        evidence: [],
        fields: {
          reported_metrics: { status: 'CODED', metric_name: '  ', evidence_quote: [123] } as never,
        },
      },
    });
    expect(missing.validation.status).toBe('INCOMPLETE');
    expect(missing.validation.flags.some((f) => f.rule === 'MEASUREMENT_VALUE_REQUIRED')).toBe(true);
    expect(missing.incompleteSubfields.some((i) => i.fieldId === 'reported_metrics')).toBe(true);

    const implicitNr = evaluateCodingPayload({
      codebook: CUSTOM_CODEBOOK,
      payload: {
        evidence: [],
        fields: {
          reported_metrics: {} as never,
          std_metric: { status: 'CODED' },
        },
      },
    });
    expect(implicitNr.validation.flags.some((f) => f.fieldId === 'reported_metrics')).toBe(false);
    expect(implicitNr.validation.flags.some((f) => f.fieldId === 'std_metric' && f.rule === 'MEASUREMENT_VALUE_REQUIRED')).toBe(true);
    expect(implicitNr.validation.flags.some((f) => f.fieldId === 'std_metric' && f.rule === 'MEASUREMENT_UNIT_REQUIRED')).toBe(true);
  });
});
