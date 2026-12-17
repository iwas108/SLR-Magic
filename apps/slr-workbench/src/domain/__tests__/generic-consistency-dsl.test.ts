import { describe, expect, it } from 'vitest';
import {
  evaluateArithmeticOrPropositionalRule,
  evaluateProtocolConsistencyRules,
  isEdgeDtCodebook,
} from '../coding/generic-consistency-dsl';
import type { Stage4Payload } from '../coding/types';

describe('generic-consistency-dsl', () => {
  const samplePayload: Stage4Payload = {
    evidence: [],
    fields: {
      study_design: { codes: ['RCT'], confidence: 'HIGH', needs_review: false },
      sample_size: { status: 'CODED', value: '120', unit: 'patients', confidence: 'HIGH', needs_review: false },
      negative_temp: { status: 'CODED', value: '-5', unit: 'C', confidence: 'HIGH', needs_review: false },
      non_numeric: { status: 'NR', value: 'N/A', unit: '', confidence: 'HIGH', needs_review: false },
      empty_items: { status: 'NR', items: [], confidence: 'HIGH', needs_review: false },
    },
  };

  it('detects Edge-DT vs custom codebooks accurately', () => {
    expect(isEdgeDtCodebook(undefined)).toBe(true);
    expect(isEdgeDtCodebook({ version: '1.2.0' } as unknown as Parameters<typeof isEdgeDtCodebook>[0])).toBe(true);
    expect(isEdgeDtCodebook({ version: '2.2.0', fields: [] })).toBe(true);
    expect(isEdgeDtCodebook({ codebook_id: 'edge_dt_v2', fields: [] })).toBe(true);
    expect(
      isEdgeDtCodebook({
        version: '2.0.0',
        fields: [{ id: 'physical_footprint', type: 'item_list' }],
      })
    ).toBe(true);
    expect(
      isEdgeDtCodebook({
        codebook_id: 'clinical_empty',
        fields: [],
      })
    ).toBe(false);
    expect(
      isEdgeDtCodebook({
        codebook_id: 'clinical_sepsis',
        fields: [{ id: 'study_design', type: 'single_choice' }],
      })
    ).toBe(false);
    expect(
      isEdgeDtCodebook({
        codebook_id: 'custom',
        fields: [
          { id: 'hardware_units', type: 'item_list' },
          { id: 'runtime_measurements', type: 'item_list' },
        ],
      })
    ).toBe(true);
  });

  it('evaluates numeric operators, negation, implication, biconditional, and boolean connectives', () => {
    expect(evaluateArithmeticOrPropositionalRule('', samplePayload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule('sample_size >= 100', samplePayload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule('sample_size > 100', samplePayload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule('sample_size <= 120', samplePayload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule('sample_size < 200', samplePayload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule('sample_size == 120', samplePayload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule('sample_size != 99', samplePayload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule('negative_temp < 0', samplePayload)).toBe(true);
    expect(evaluateArithmeticOrPropositionalRule('non_numeric > 0', samplePayload)).toBe(false);
    expect(evaluateArithmeticOrPropositionalRule('study_design > 0', samplePayload)).toBe(false);
    expect(evaluateArithmeticOrPropositionalRule('missing_metric > 10', samplePayload)).toBe(false);
    expect(evaluateArithmeticOrPropositionalRule('not (sample_size < 50)', samplePayload)).toBe(true);
    expect(
      evaluateArithmeticOrPropositionalRule(
        "study_design == 'RCT' -> sample_size >= 30",
        samplePayload
      )
    ).toBe(true);
    expect(
      evaluateArithmeticOrPropositionalRule(
        "study_design == 'RCT' <-> sample_size == 120",
        samplePayload
      )
    ).toBe(true);
    expect(
      evaluateArithmeticOrPropositionalRule(
        "study_design == 'COHORT' or sample_size >= 100",
        samplePayload
      )
    ).toBe(true);
    expect(
      evaluateArithmeticOrPropositionalRule(
        "study_design == 'RCT' and sample_size >= 100",
        samplePayload
      )
    ).toBe(true);
  });

  it('returns typed validation flags for violated protocol rules', () => {
    const flags = evaluateProtocolConsistencyRules(samplePayload, [
      {
        id: 'MIN_RCT_N',
        description: 'RCT must enroll at least 200 patients',
        expression: "study_design == 'RCT' -> sample_size >= 200",
        severity: 'ERROR',
      },
      {
        id: 'OK_RULE',
        description: 'Should pass',
        expression: 'sample_size >= 50',
        severity: 'WARNING',
      },
    ]);
    expect(flags).toEqual([
      {
        rule: 'PROTOCOL_RULE_MIN_RCT_N',
        message: 'RCT must enroll at least 200 patients',
        severity: 'ERROR',
      },
    ]);
    expect(evaluateProtocolConsistencyRules(samplePayload, [])).toEqual([]);
  });
});
