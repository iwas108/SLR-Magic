import { describe, it, expect } from 'vitest';
import type { Stage4Payload } from '../coding/types';
import { validateCodingPayload, type CodebookDef } from '../coding/validate';
import { deriveCodingVariables } from '../coding/derive';

describe('coding-v2-validation-branches', () => {
  it('covers validate rules for DUPLICATE_UNIT_ID in hardware_units', () => {
    const codebook: CodebookDef = {
      fields: [
        {
          id: 'hardware_units',
          type: 'item_list',
        },
      ],
    };

    const payloadWithDup: Stage4Payload = {
      evidence: [],
      fields: {
        hardware_units: {
          status: 'CODED',
          items: [
            { unit_id: 'dev-1', role: 'TWIN_HOST', tier: 'MCU', evidence_ids: [] },
            { unit_id: 'dev-1', role: 'TWIN_HOST', tier: 'SBC', evidence_ids: [] },
          ],
        },
      },
    };

    const res = validateCodingPayload({ payload: payloadWithDup, codebook });
    expect(res.validation.flags.some((f) => f.rule === 'DUPLICATE_UNIT_ID')).toBe(true);
  });

  it('covers validate rules for OTHER in subfield and dimension mismatch', () => {
    const codebook: CodebookDef = {
      fields: [
        {
          id: 'runtime_measurements',
          type: 'item_list',
          item_fields: {
            metric_type: {
              type: 'single_choice',
              codes: [{ code: 'OTHER' }, { code: 'LAT_CYCLE' }],
            },
          },
        },
      ],
    };

    const payloadEmptyOther: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'quote', location: 'p. 1' }],
      fields: {
        runtime_measurements: {
          status: 'CODED',
          items: [
            {
              dimension: 'MEMORY',
              metric_type: 'LAT_CYCLE', // Mismatch: LAT_ with MEMORY
              other_text: '',
              evidence_ids: ['ev1'],
            },
          ],
        },
      },
    };
    const res1 = validateCodingPayload({ payload: payloadEmptyOther, codebook });
    expect(res1.validation.flags.some((f) => f.rule === 'METRIC_TYPE_DIMENSION_MISMATCH')).toBe(true);

    const payloadOtherNoText: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'quote', location: 'p. 1' }],
      fields: {
        runtime_measurements: {
          status: 'CODED',
          items: [{ metric_type: 'OTHER', other_text: '   ', evidence_ids: ['ev1'] }],
        },
      },
    };
    const res2 = validateCodingPayload({ payload: payloadOtherNoText, codebook });
    expect(res2.validation.flags.some((f) => f.rule === 'OTHER_REQUIRES_TEXT')).toBe(true);

    const payloadOtherMissingField: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'quote', location: 'p. 1' }],
      fields: {
        runtime_measurements: {
          status: 'CODED',
          items: [{ metric_type: 'OTHER', evidence_ids: ['ev1'] }],
        },
      },
    };
    const res3 = validateCodingPayload({ payload: payloadOtherMissingField, codebook });
    expect(res3.validation.flags.some((f) => f.rule === 'OTHER_REQUIRES_TEXT')).toBe(true);

    // UNKNOWN_ITEM_CODE
    const payloadUnknownCode: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'quote', location: 'p. 1' }],
      fields: {
        runtime_measurements: {
          status: 'CODED',
          items: [{ metric_type: 'INVALID_METRIC_CODE', evidence_ids: ['ev1'] }],
        },
      },
    };
    const resUnknown = validateCodingPayload({ payload: payloadUnknownCode, codebook });
    expect(resUnknown.validation.flags.some((f) => f.rule === 'UNKNOWN_ITEM_CODE')).toBe(true);
  });

  it('covers physical footprint MASS branch', () => {
    const codebookV2: CodebookDef = {
      version: '2.0.0-draft',
      fields: [{ id: 'physical_footprint', type: 'item_list' }],
    };
    const payloadMass: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'quote', location: 'p. 1' }],
      fields: {
        physical_footprint: {
          status: 'CODED',
          items: [{ kind: 'MASS', value: '250', unit: 'g', evidence_ids: ['ev1'] }],
        },
      },
    };
    const derivedMass = deriveCodingVariables(payloadMass, codebookV2);
    expect(derivedMass.footprint_status).toBe('SIZE_MASS');
  });

  it('covers core_triad_R and TARGET_NOT_EDGE_TWIN_HOST branches', () => {
    const codebookV2: CodebookDef = {
      version: '2.0.0-draft',
      fields: [
        { id: 'hardware_units', type: 'item_list' },
        { id: 'runtime_measurements', type: 'item_list' },
      ],
    };

    // LATENCY=R, MEMORY=R, ENERGY!=R -> core_triad_R = false
    const payload2Of3: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'quote', location: 'p. 1' }],
      fields: {
        hardware_units: {
          status: 'CODED',
          items: [{ unit_id: 'u1', role: 'TWIN_HOST', tier: 'SBC', evidence_ids: [] }],
        },
        runtime_measurements: {
          status: 'CODED',
          items: [
            {
              device_ref: 'u1',
              dimension: 'LATENCY',
              metric_type: 'LAT_STEP',
              scope: 'DEVICE',
              measured_on: 'TARGET',
              phase: 'RUNTIME',
              value: '10',
              unit: 'ms',
              location: 'p. 1',
              evidence_ids: ['ev1'],
            },
            {
              device_ref: 'u1',
              dimension: 'MEMORY',
              metric_type: 'MEM_RAM_PEAK',
              scope: 'DEVICE',
              measured_on: 'TARGET',
              phase: 'RUNTIME',
              value: '100',
              unit: 'MB',
              location: 'p. 1',
              evidence_ids: ['ev1'],
            },
            // Host measurement should be skipped in TARGET_NOT_EDGE_TWIN_HOST check
            {
              device_ref: 'u1',
              dimension: 'ENERGY',
              metric_type: 'PWR_MEAN',
              scope: 'DEVICE',
              measured_on: 'HOST',
              phase: 'RUNTIME',
              value: '5',
              unit: 'W',
              location: 'p. 1',
              evidence_ids: ['ev1'],
            },
          ],
        },
      },
    };
    const derived2Of3 = deriveCodingVariables(payload2Of3, codebookV2);
    expect(derived2Of3.core_triad_R).toBe(false);
    expect(derived2Of3.TARGET_NOT_EDGE_TWIN_HOST).toBe(false);
  });

  it('covers validate rules when field status is undefined and non-string other_text', () => {
    const codebook: CodebookDef = {
      fields: [
        {
          id: 'runtime_measurements',
          type: 'item_list',
          item_fields: {
            metric_type: {
              type: 'single_choice',
              codes: [{ code: 'OTHER' }, { code: 'CU_OPS' }],
            },
          },
        },
      ],
    };

    // other_text non-string, CU_OPS with measured_on != SIMULATED
    const payloadNoStatus: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'quote', location: 'p. 1' }],
      fields: {
        runtime_measurements: {
          status: 'CODED',
          items: [
            { metric_type: 'OTHER', other_text: 123 as unknown as string, evidence_ids: ['ev1'] },
            { metric_type: 'CU_OPS', measured_on: 'HOST', evidence_ids: ['ev1'] },
          ],
        },
      },
    };

    const res = validateCodingPayload({ payload: payloadNoStatus, codebook });
    expect(res.validation.flags.some((f) => f.rule === 'OTHER_REQUIRES_TEXT')).toBe(true);
    expect(res.validation.flags.some((f) => f.rule === 'CU_OPS_NOT_SIMULATED')).toBe(true);
  });

  it('covers derive-v2 getFieldCodes with missing codes and TARGET_NOT_EDGE_TWIN_HOST branches', () => {
    const codebookV2: CodebookDef = {
      version: '2.0.0-draft',
      fields: [
        { id: 'domain', type: 'single_choice' },
        { id: 'runtime_measurements', type: 'item_list' },
      ],
    };

    const payloadMissingCodes: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'q', location: 'p. 1' }],
      fields: {
        domain: {
          status: 'CODED',
        } as unknown as Stage4Payload['fields'][string],
        runtime_measurements: {
          status: 'CODED',
          items: [
            { device_ref: 'unknown_dev', dimension: 'LATENCY', metric_type: 'LAT_STEP', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', value: '10', unit: 'ms', location: 'p. 1', evidence_ids: ['ev1'] },
            { device_ref: 'unknown_dev', dimension: 'LATENCY', metric_type: 'LAT_STEP', scope: 'DEVICE', measured_on: undefined as unknown as string, phase: 'RUNTIME', value: '10', unit: 'ms', location: 'p. 1', evidence_ids: ['ev1'] },
          ],
        },
      },
    };

    const derived = deriveCodingVariables(payloadMissingCodes, codebookV2);
    expect(derived.agri_label).toBe('Non-Agricultural');
    expect(derived.TARGET_NOT_EDGE_TWIN_HOST).toBe(true);

    // Empty fields and undefined dimension/kind
    const derivedEmpty = deriveCodingVariables({ evidence: [] } as unknown as Stage4Payload, codebookV2);
    expect(derivedEmpty.footprint_status).toBe('NR');

    const payloadUndefProps: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'q', location: 'p. 1' }],
      fields: {
        physical_footprint: { status: 'CODED', items: [{ kind: undefined as unknown as string, evidence_ids: ['ev1'] }] },
        runtime_measurements: { status: 'CODED', items: [{ dimension: undefined as unknown as string, evidence_ids: ['ev1'] }] },
      },
    };
    const derivedUndef = deriveCodingVariables(payloadUndefProps, codebookV2);
    expect(derivedUndef.footprint_status).toBe('ENCLOSURE_ONLY');

    // CU_OPS with SIMULATED and undefined
    const payloadCuOpsSim: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'q', location: 'p. 1' }],
      fields: {
        runtime_measurements: {
          status: 'CODED',
          items: [
            { metric_type: 'CU_OPS', measured_on: 'SIMULATED', evidence_ids: ['ev1'] },
            { metric_type: 'CU_OPS', measured_on: undefined as unknown as string, evidence_ids: ['ev1'] },
          ],
        },
      },
    };
    const resCuOps = validateCodingPayload({ payload: payloadCuOpsSim, codebook: { fields: [{ id: 'runtime_measurements', type: 'item_list' }] } });
    expect(resCuOps.validation.flags.some((f) => f.rule === 'CU_OPS_NOT_SIMULATED')).toBe(true);
  });
});

