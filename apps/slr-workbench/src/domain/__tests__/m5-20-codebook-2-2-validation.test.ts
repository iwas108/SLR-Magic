import { describe, expect, it } from 'vitest';
import type {
  CodingValidationFlag,
  Stage4FieldMeasurement,
  Stage4Payload,
} from '../coding/types';
import type { CodebookDef } from '../coding/validate';
import { validateCodingPayload } from '../coding/validate';
import {
  validateChoiceField,
  validateMeasurementField,
} from '../coding/validate-field-rules';

describe('M5.20 Codebook 2.2.0 (Validation Rules)', () => {
  const codebook220: CodebookDef = {
    version: '2.2.0',
    fields: [
      { id: 'twin_label', type: 'single_choice', codes: [{ code: 'DT_SELF' }] },
      { id: 'optimisation', type: 'multi_choice', codes: [{ code: 'QUANT' }, { code: 'NONE' }, { code: 'NR' }] },
      { id: 'hardware_units', type: 'item_list' },
      { id: 'models', type: 'item_list' },
    ],
  };

  it('flags MODEL_ACCURACY_NA_NOT_BASELINE when NA is used on non-BASELINE role', () => {
    const payload: Stage4Payload = {
      evidence: [],
      fields: {
        models: {
          status: 'CODED',
          items: [
            {
              name_verbatim: 'M1',
              role: 'DEPLOYED',
              accuracy_reporting: 'NA',
              accuracy_metric_verbatim: 'NR',
              evidence_ids: [],
            },
          ],
        },
      },
    };

    const res = validateCodingPayload({ payload, codebook: codebook220 });
    const flag = res.validation.flags.find((f) => f.rule === 'MODEL_ACCURACY_NA_NOT_BASELINE');
    expect(flag).toBeDefined();
    expect(flag?.severity).toBe('WARNING');
    expect(res.verifiedPayload.fields.models?.needs_review).toBe(true);
  });

  it('allows NA on role BASELINE without warning', () => {
    const payload: Stage4Payload = {
      evidence: [],
      fields: {
        models: {
          status: 'CODED',
          items: [
            {
              name_verbatim: 'M1',
              role: 'BASELINE',
              accuracy_reporting: 'NA',
              accuracy_metric_verbatim: 'NR',
              evidence_ids: [],
            },
          ],
        },
      },
    };

    const res = validateCodingPayload({ payload, codebook: codebook220 });
    const flag = res.validation.flags.find((f) => f.rule === 'MODEL_ACCURACY_NA_NOT_BASELINE');
    expect(flag).toBeUndefined();
  });

  it('flags MODEL_ACCURACY_METRIC_REQUIRED when accuracy_metric_verbatim is empty', () => {
    const payload: Stage4Payload = {
      evidence: [],
      fields: {
        models: {
          status: 'CODED',
          items: [
            {
              name_verbatim: 'M1',
              role: 'DEPLOYED',
              accuracy_reporting: 'NR',
              accuracy_metric_verbatim: '   ',
              evidence_ids: [],
            },
          ],
        },
      },
    };

    const res = validateCodingPayload({ payload, codebook: codebook220 });
    const flag = res.validation.flags.find((f) => f.rule === 'MODEL_ACCURACY_METRIC_REQUIRED');
    expect(flag).toBeDefined();
    expect(flag?.severity).toBe('WARNING');

    const payloadNonString: Stage4Payload = {
      evidence: [],
      fields: {
        models: {
          status: 'CODED',
          items: [
            {
              name_verbatim: 'M1',
              role: 'DEPLOYED',
              accuracy_reporting: 'NR',
              accuracy_metric_verbatim: 123 as unknown as string,
              evidence_ids: [],
            },
          ],
        },
      },
    };
    const resNonString = validateCodingPayload({ payload: payloadNonString, codebook: codebook220 });
    expect(resNonString.validation.flags.some((f) => f.rule === 'MODEL_ACCURACY_METRIC_REQUIRED')).toBe(true);
  });

  it('flags MODEL_ACCURACY_METRIC_MUST_BE_NR when code is NR/NA but verbatim is not NR', () => {
    const payload: Stage4Payload = {
      evidence: [],
      fields: {
        models: {
          status: 'CODED',
          items: [
            {
              name_verbatim: 'M1',
              role: 'DEPLOYED',
              accuracy_reporting: 'NR',
              accuracy_metric_verbatim: 'RMSE 1.2',
              evidence_ids: [],
            },
          ],
        },
      },
    };

    const res = validateCodingPayload({ payload, codebook: codebook220 });
    const flag = res.validation.flags.find((f) => f.rule === 'MODEL_ACCURACY_METRIC_MUST_BE_NR');
    expect(flag).toBeDefined();
    expect(flag?.severity).toBe('WARNING');
  });

  it('flags EVIDENCE_REQUIRED when ON_TARGET or OFF_TARGET_ONLY has no evidence cited', () => {
    const payload: Stage4Payload = {
      evidence: [],
      fields: {
        models: {
          status: 'CODED',
          items: [
            {
              name_verbatim: 'M1',
              role: 'DEPLOYED',
              accuracy_reporting: 'ON_TARGET',
              accuracy_metric_verbatim: 'RMSE 1.2',
              evidence_ids: [],
            },
          ],
        },
      },
    };

    const res = validateCodingPayload({ payload, codebook: codebook220 });
    const flag = res.validation.flags.find(
      (f) => f.fieldId === 'models' && f.rule === 'EVIDENCE_REQUIRED'
    );
    expect(flag).toBeDefined();
    expect(flag?.severity).toBe('WARNING');
  });

  describe('validateMeasurementField branch coverage', () => {
    const fDef = { id: 'latency', type: 'measurement' as const };
    const evSet = new Set(['ev1']);
    const unverifiedSet = new Set(['ev_unv']);

    it('returns early when status is NR or omitted with no value', () => {
      const flags: CodingValidationFlag[] = [];
      validateMeasurementField(fDef, { status: 'NR' } as Stage4FieldMeasurement, evSet, unverifiedSet, flags);
      expect(flags).toHaveLength(0);

      validateMeasurementField(fDef, {} as Stage4FieldMeasurement, evSet, unverifiedSet, flags);
      expect(flags).toHaveLength(0);
    });

    it('validates measurement when status is omitted but value is present', () => {
      const flags: CodingValidationFlag[] = [];
      validateMeasurementField(
        fDef,
        { value: '12', unit: 'ms', evidence_ids: ['ev1'] } as Stage4FieldMeasurement,
        evSet,
        unverifiedSet,
        flags
      );
      expect(flags).toHaveLength(0);
    });

    it('flags value/unit/evidence errors and unverified warnings', () => {
      const flags: CodingValidationFlag[] = [];
      validateMeasurementField(
        fDef,
        { status: 'CODED', value: '', unit: '', evidence_ids: ['missing', 'ev_unv'] } as Stage4FieldMeasurement,
        evSet,
        new Set(['ev_unv', 'missing']),
        flags
      );
      expect(flags.some((f) => f.rule === 'MEASUREMENT_VALUE_REQUIRED')).toBe(true);
      expect(flags.some((f) => f.rule === 'MEASUREMENT_UNIT_REQUIRED')).toBe(true);
      expect(flags.some((f) => f.rule === 'EVIDENCE_REF_MISSING')).toBe(true);
      expect(flags.some((f) => f.rule === 'UNVERIFIED_QUOTE')).toBe(true);

      const flagsNoEv: CodingValidationFlag[] = [];
      validateMeasurementField(
        fDef,
        { status: 'CODED', value: '10', unit: 's', evidence_ids: [] } as Stage4FieldMeasurement,
        evSet,
        unverifiedSet,
        flagsNoEv
      );
      expect(flagsNoEv.some((f) => f.rule === 'EVIDENCE_REQUIRED')).toBe(true);
    });
  });

  describe('validateChoiceField branch coverage', () => {
    const singleDef = { id: 'choice_s', type: 'single_choice' as const, codes: [{ code: 'A' }, { code: 'OTHER' }] };
    const multiDef = { id: 'choice_m', type: 'multi_choice' as const, codes: [{ code: 'A' }, { code: 'B' }] };
    const evSet = new Set(['ev1']);

    it('flags single_choice cardinality and unknown codes', () => {
      const flags: CodingValidationFlag[] = [];
      validateChoiceField(singleDef, { codes: ['A', 'B'], evidence_ids: ['ev1'] }, evSet, new Set(), flags);
      expect(flags.some((f) => f.rule === 'SINGLE_CHOICE_CARDINALITY')).toBe(true);
      expect(flags.some((f) => f.rule === 'UNKNOWN_CODE')).toBe(true);
    });

    it('flags multi_choice cardinality when empty', () => {
      const flags: CodingValidationFlag[] = [];
      validateChoiceField(multiDef, { codes: [], evidence_ids: [] }, evSet, new Set(), flags);
      expect(flags.some((f) => f.rule === 'MULTI_CHOICE_CARDINALITY')).toBe(true);
    });

    it('flags OTHER_REQUIRES_TEXT when other_text is omitted or empty', () => {
      const flags: CodingValidationFlag[] = [];
      validateChoiceField(singleDef, { codes: ['OTHER'], evidence_ids: ['ev1'] }, evSet, new Set(), flags);
      expect(flags.some((f) => f.rule === 'OTHER_REQUIRES_TEXT')).toBe(true);
    });

    it('flags EVIDENCE_REQUIRED, EVIDENCE_REF_MISSING, and UNVERIFIED_QUOTE on choice fields', () => {
      const flags: CodingValidationFlag[] = [];
      validateChoiceField(
        singleDef,
        { codes: ['A'], evidence_ids: ['missing', 'ev_unv'] },
        evSet,
        new Set(['ev_unv']),
        flags
      );
      expect(flags.some((f) => f.rule === 'EVIDENCE_REF_MISSING')).toBe(true);
      expect(flags.some((f) => f.rule === 'UNVERIFIED_QUOTE')).toBe(true);

      const flagsNoEv: CodingValidationFlag[] = [];
      validateChoiceField(singleDef, { codes: ['A'], evidence_ids: [] }, evSet, new Set(), flagsNoEv);
      expect(flagsNoEv.some((f) => f.rule === 'EVIDENCE_REQUIRED')).toBe(true);
    });
  });
});
