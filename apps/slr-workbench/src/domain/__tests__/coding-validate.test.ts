import { describe, expect, it } from 'vitest';
import {
  extractMaxQuoteWordsFromStage4Schema,
  validateCodingPayload,
  verifyEvidenceQuotesAgainstFullText,
  type CodebookDef,
} from '../coding/validate';
import type { Stage4Payload } from '../coding/types';

const TEST_CODEBOOK: CodebookDef = {
  fields: [
    { id: 'twin_label', type: 'single_choice', codes: [{ code: 'DT_SELF' }, { code: 'DT_FUNCTIONAL' }, { code: 'OTHER' }, { code: 'NR' }] },
    { id: 'domain', type: 'multi_choice', codes: [{ code: 'MANUF' }, { code: 'ENERGY' }, { code: 'OTHER' }, { code: 'NR' }] },
    { id: 'actuation', type: 'single_choice', codes: [{ code: 'ADVISORY' }, { code: 'AUTOMATED' }] },
    {
      id: 'control_paradigm',
      type: 'single_choice',
      codes: [{ code: 'NA' }, { code: 'PID' }, { code: 'MPC' }],
      consistency: [
        "actuation == 'ADVISORY' -> control_paradigm == 'NA'",
        "control_paradigm == 'NA' -> actuation == 'ADVISORY'",
      ],
    },
    {
      id: 'runtime_measurements',
      type: 'item_list',
      item_fields: { dimension: {}, value: {}, unit: {}, location: {} },
    },
    {
      id: 'optional_notes',
      type: 'single_choice',
      optional: true,
      codes: [{ code: 'NOTED' }],
    },
    { id: 'no_codes_field', type: 'single_choice', optional: true },
  ],
};

describe('domain/coding/validate', () => {
  const fullText =
    'We deployed an edge digital replica on STM32H743. Inference took 125 µs on the target device, as shown in Table IV.';

  it('verifies exact, fuzzy, and unverified quotes against full text', () => {
    const res = verifyEvidenceQuotesAgainstFullText(
      [
        { id: 'E1', quote: 'Inference took 125 µs on the target device', location: 'Table IV' },
        { id: 'E2', quote: 'Inference took 125 µs on the target device, as shown in Table IV extra', location: 'Table IV' },
        { id: 'E3', quote: 'Completely unmentioned space rocket telemetry', location: 'p. 1' },
        { id: 'E4', quote: '   ', location: 'p. 2' },
        { id: 'E5', quote: undefined as unknown as string, location: 'p. 3' },
      ],
      fullText
    );

    expect(res.verifiedEvidence[0]?.quote_verified).toBe('EXACT');
    expect(res.verifiedEvidence[1]?.quote_verified).toBe('FUZZY');
    expect(res.verifiedEvidence[2]?.quote_verified).toBe('UNVERIFIED');
    expect(res.verifiedEvidence[3]?.quote_verified).toBe('UNVERIFIED');
    expect(res.unverifiedQuotes).toContain('E3');
    expect(res.unverifiedQuotes).toContain('E4');
  });

  it('validates a completely correct contract payload as VALID', () => {
    const payload: Stage4Payload = {
      evidence: [
        { id: 'E1', quote: 'edge digital replica on STM32H743', location: 'p. 2' },
        { id: 'E2', quote: 'Inference took 125 µs on the target device', location: 'Table IV' },
      ],
      fields: {
        twin_label: { codes: ['OTHER'], other_text: 'custom replica', evidence_ids: ['E1'] },
        domain: { codes: ['MANUF'], evidence_ids: ['E1'] },
        actuation: { codes: ['ADVISORY'], evidence_ids: ['E1'] },
        control_paradigm: { codes: ['NA'], evidence_ids: [] },
        runtime_measurements: {
          status: 'CODED',
          items: [
            {
              dimension: 'LATENCY',
              metric_verbatim: 'inference time',
              value: '125',
              unit: 'µs',
              measured_on: 'TARGET',
              phase: 'RUNTIME',
              location: 'Table IV',
              evidence_ids: ['E2'],
            },
          ],
        },
      },
    };

    const res = validateCodingPayload({ payload, codebook: TEST_CODEBOOK, fullText });
    expect(res.validation.status).toBe('VALID');
    expect(res.validation.flags).toEqual([]);
    expect(res.verifiedPayload.fields['twin_label']?.needs_review).toBeFalsy();
  });

  it('flags missing fields, cardinality errors, unknown codes, and missing other_text as INVALID', () => {
    const badPayload: Stage4Payload = {
      evidence: [{ id: 'E1', quote: 'deployed edge replica', location: 'p. 1' }],
      fields: {
        twin_label: { codes: ['DT_SELF', 'DT_FUNCTIONAL'], evidence_ids: ['MISSING_SINGLE_EID'] },
        domain: { codes: ['UNKNOWN_CODE', 'OTHER'], other_text: '', evidence_ids: ['E1'] },
        actuation: { codes: ['ADVISORY'], evidence_ids: ['E1'] },
        control_paradigm: { codes: ['PID'], evidence_ids: ['E1'] },
        optional_notes: {
          codes: undefined as unknown as string[],
          evidence_ids: undefined as unknown as string[],
        },
        no_codes_field: {
          codes: ['CUSTOM'],
          evidence_ids: undefined as unknown as string[],
        },
        runtime_measurements: {
          status: 'CODED',
          items: [
            { value: '125', evidence_ids: ['NON_EXISTENT_EID'] },
            { value: '10', evidence_ids: undefined as unknown as string[] },
          ],
        },
      },
    };

    const res = validateCodingPayload({ payload: badPayload, codebook: TEST_CODEBOOK, fullText });
    expect(res.validation.status).toBe('INVALID');
    const ruleIds = res.validation.flags.map((f) => f.rule);
    expect(ruleIds).toContain('SINGLE_CHOICE_CARDINALITY');
    expect(ruleIds).toContain('OTHER_REQUIRES_TEXT');
    expect(ruleIds).toContain('UNKNOWN_CODE');
    expect(ruleIds).toContain('CONSISTENCY_VIOLATION');
    expect(ruleIds).toContain('EVIDENCE_REF_MISSING');
    expect(ruleIds).toContain('MEASUREMENT_UNIT_REQUIRED');
    expect(ruleIds).toContain('MEASUREMENT_LOCATION_REQUIRED');
  });

  it('flags unverified quotes and missing evidence requirements', () => {
    const payload: Stage4Payload = {
      evidence: [{ id: 'E1', quote: 'random text not in paper', location: 'p. 1' }],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] },
        domain: { codes: [], evidence_ids: ['E1'] },
        actuation: { codes: ['ADVISORY'], evidence_ids: ['E1'] },
        control_paradigm: { codes: ['NA'], evidence_ids: [] },
        runtime_measurements: {
          status: 'CODED',
          items: [{ value: '5', unit: 's', location: 'p.1', evidence_ids: ['E1'] }],
        },
      },
    };

    const res = validateCodingPayload({ payload, codebook: TEST_CODEBOOK, fullText });
    expect(res.validation.status).toBe('INVALID');
    const rules = res.validation.flags.map((f) => f.rule);
    expect(rules).toContain('MULTI_CHOICE_CARDINALITY');
    expect(rules).toContain('UNVERIFIED_QUOTE');
    expect(res.verifiedPayload.fields['actuation']?.needs_review).toBe(true);
    expect(res.verifiedPayload.fields['runtime_measurements']?.needs_review).toBe(true);
  });

  it('handles item_list status error, missing evidence, and valid_with_flags warning case', () => {
    const payloadStatusError: Stage4Payload = {
      evidence: [],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: [] },
        domain: { codes: ['NR'], evidence_ids: [] },
        actuation: { codes: ['ADVISORY'], evidence_ids: [] },
        control_paradigm: { codes: ['NA'], evidence_ids: [] },
        runtime_measurements: { status: 'NR', items: [{ value: '5', evidence_ids: [] }] },
      },
    };

    const res = validateCodingPayload({ payload: payloadStatusError, codebook: TEST_CODEBOOK, fullText });
    expect(res.validation.status).toBe('INVALID');
    expect(res.validation.flags.some((f) => f.rule === 'EVIDENCE_REQUIRED')).toBe(true);
    expect(res.validation.flags.some((f) => f.rule === 'ITEM_LIST_NR_EMPTY')).toBe(true);

    const invalidStatusPayload: Stage4Payload = {
      evidence: [],
      fields: {
        twin_label: { codes: ['NR'], evidence_ids: [] },
        domain: { codes: ['NR'], evidence_ids: [] },
        actuation: { codes: ['ADVISORY'], evidence_ids: [] },
        control_paradigm: { codes: ['NA'], evidence_ids: [] },
        runtime_measurements: { status: 'INVALID' as 'CODED', items: [] },
      },
    };
    const invalidRes = validateCodingPayload({ payload: invalidStatusPayload, codebook: TEST_CODEBOOK, fullText });
    expect(invalidRes.validation.status).toBe('INVALID');
    expect(invalidRes.validation.flags.some((f) => f.rule === 'ITEM_LIST_STATUS')).toBe(true);
  });

  it('flags missing required fields and produces VALID_WITH_FLAGS for warnings', () => {
    const missingFieldPayload: Stage4Payload = {
      evidence: [],
      fields: {
        domain: { codes: ['NR'], evidence_ids: [] },
        actuation: { codes: ['ADVISORY'], evidence_ids: [] },
        control_paradigm: { codes: ['NA'], evidence_ids: [] },
        runtime_measurements: { status: 'NR', items: [] },
      },
    };
    const missingRes = validateCodingPayload({ payload: missingFieldPayload, codebook: TEST_CODEBOOK });
    expect(missingRes.validation.status).toBe('INVALID');
    expect(missingRes.validation.flags.some((f) => f.rule === 'FIELD_MISSING')).toBe(true);

    const warningPayload: Stage4Payload = {
      evidence: [{ id: 'E1', quote: 'edge digital replica on STM32H743', location: 'p. 1' }],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] },
        domain: { codes: ['MANUF'], evidence_ids: ['E1'] },
        actuation: { codes: ['ADVISORY'], evidence_ids: ['E1'] },
        control_paradigm: { codes: ['NA'], evidence_ids: [] },
        runtime_measurements: {
          status: 'CODED',
          items: [{ dimension: 'LATENCY', value: '125', unit: '', location: 'Table IV', evidence_ids: ['E1'] }],
        },
      },
    };
    const warnRes = validateCodingPayload({ payload: warningPayload, codebook: TEST_CODEBOOK, fullText });
    expect(warnRes.validation.status).toBe('VALID_WITH_FLAGS');
    expect(warnRes.validation.flags.some((f) => f.severity === 'WARNING')).toBe(true);
    expect(warnRes.validation.flags.some((f) => f.severity === 'ERROR')).toBe(false);

    // Test payload with nullish fields or evidence
    const emptyRes = validateCodingPayload({
      payload: { evidence: undefined as unknown as [], fields: undefined as unknown as Record<string, never> },
      codebook: { fields: [] },
    });
    expect(emptyRes.validation.status).toBe('VALID');
  });

  it('validates measurement fields such as trial_duration with status NR or CODED', () => {
    const codebookWithDuration: CodebookDef = {
      fields: [
        { id: 'trial_duration', type: 'measurement' },
      ],
    };

    // 1. NR passes validation
    const nrRes = validateCodingPayload({
      payload: {
        evidence: [],
        fields: {
          trial_duration: { status: 'NR' },
        },
      },
      codebook: codebookWithDuration,
    });
    expect(nrRes.validation.status).toBe('VALID');
    expect(nrRes.validation.flags.length).toBe(0);

    // 2. CODED without value or unit fails
    const missingValRes = validateCodingPayload({
      payload: {
        evidence: [],
        fields: {
          trial_duration: { status: 'CODED', value: '', unit: '' },
        },
      },
      codebook: codebookWithDuration,
    });
    expect(missingValRes.validation.status).toBe('INVALID');
    expect(missingValRes.validation.flags.some((f) => f.rule === 'MEASUREMENT_VALUE_REQUIRED')).toBe(true);

    // 3. CODED with valid value, unit and quote verification
    const codedRes = validateCodingPayload({
      payload: {
        evidence: [
          { id: 'E1', quote: 'Inference took 125 µs on the target device', location: 'Table IV' },
          { id: 'E2', quote: 'unverified quote not in text', location: 'p. 2' },
          { id: 'E3', quote: 'one two three four five six', location: 'p. 3' },
        ],
        fields: {
          trial_duration: { status: 'CODED', value: '48', unit: 'h', single_run: true, evidence_ids: ['E1', 'E2', 'E_MISSING'] },
        },
      },
      codebook: codebookWithDuration, fullText, maxQuoteWords: 5,
    });
    expect(codedRes.validation.flags.some((f) => f.rule === 'QUOTE_LENGTH_EXCEEDED')).toBe(true);
    expect(codedRes.validation.flags.some((f) => f.rule === 'UNVERIFIED_QUOTE')).toBe(true);
    expect(codedRes.validation.flags.some((f) => f.rule === 'EVIDENCE_REF_MISSING')).toBe(true);
    expect(extractMaxQuoteWordsFromStage4Schema({ properties: { quote: { description: 'max 40 words' } } })).toBe(40);
    expect(extractMaxQuoteWordsFromStage4Schema({ allOf: [{ properties: { quote: { description: 'max 25 words' } } }] })).toBe(25);
    expect(extractMaxQuoteWordsFromStage4Schema({ properties: { quote: { pattern: '{0,29}' } } })).toBe(30);
    expect(extractMaxQuoteWordsFromStage4Schema({ properties: { quote: {} } })).toBe(50);
    expect(() => extractMaxQuoteWordsFromStage4Schema({ items: [{ other: 1 }] })).toThrow();
    expect(() => extractMaxQuoteWordsFromStage4Schema({})).toThrow();
    expect(() => extractMaxQuoteWordsFromStage4Schema(null as unknown as Record<string, unknown>)).toThrow();
  });
});
