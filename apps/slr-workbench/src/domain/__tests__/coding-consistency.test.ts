import { describe, expect, it } from 'vitest';
import { evaluateConsistencyRule } from '../coding/consistency-evaluator';

describe('domain/coding/consistency-evaluator', () => {
  it('evaluates implication, biconditional, lists, and inequalities', () => {
    expect(evaluateConsistencyRule('', {})).toBe(true);
    expect(evaluateConsistencyRule('  ', {})).toBe(true);

    const values = {
      actuation: ['ADVISORY'],
      control_paradigm: ['NA'],
      domain: ['MANUF', 'ENERGY'],
    };

    expect(
      evaluateConsistencyRule("actuation == 'ADVISORY' -> control_paradigm == 'NA'", values)
    ).toBe(true);
    expect(
      evaluateConsistencyRule("actuation == 'AUTOMATED' -> control_paradigm == 'PID'", values)
    ).toBe(true);
    expect(
      evaluateConsistencyRule("actuation == 'ADVISORY' -> control_paradigm == 'PID'", values)
    ).toBe(false);
    expect(
      evaluateConsistencyRule("actuation == 'ADVISORY' <-> control_paradigm == 'NA'", values)
    ).toBe(true);
    expect(
      evaluateConsistencyRule("actuation == 'ADVISORY' <-> control_paradigm == 'PID'", values)
    ).toBe(false);

    expect(evaluateConsistencyRule("'MANUF' in domain", values)).toBe(true);
    expect(evaluateConsistencyRule("'AERO' in domain", values)).toBe(false);
    expect(evaluateConsistencyRule("domain in ['MANUF', 'AERO']", values)).toBe(true);
    expect(evaluateConsistencyRule("domain in ('MANUF', 'AERO')", values)).toBe(true);
    expect(evaluateConsistencyRule("domain in ['MOBILITY', 'AERO']", values)).toBe(false);

    expect(evaluateConsistencyRule("actuation != 'AUTOMATED'", values)).toBe(true);
    expect(evaluateConsistencyRule("actuation != 'ADVISORY'", values)).toBe(false);

    expect(
      evaluateConsistencyRule("actuation == 'ADVISORY' or actuation == 'AUTOMATED'", values)
    ).toBe(true);
    expect(
      evaluateConsistencyRule("actuation == 'AUTOMATED' or actuation == 'OTHER'", values)
    ).toBe(false);
    expect(
      evaluateConsistencyRule("actuation == 'ADVISORY' and control_paradigm == 'NA'", values)
    ).toBe(true);
    expect(
      evaluateConsistencyRule("actuation == 'ADVISORY' and control_paradigm == 'PID'", values)
    ).toBe(false);

    // Atom edge cases
    expect(
      evaluateConsistencyRule("actuation == 'ADVISORY' and   and actuation == 'ADVISORY'", values)
    ).toBe(true);
    expect(evaluateConsistencyRule("missing_field in ['A', 'B']", values)).toBe(false);
    expect(evaluateConsistencyRule('domain in []', values)).toBe(false);
    expect(evaluateConsistencyRule("'MANUF' in missing_domain", values)).toBe(false);
    expect(evaluateConsistencyRule("missing_field != 'B'", values)).toBe(true);
    expect(evaluateConsistencyRule("missing_field == 'B'", values)).toBe(false);
    expect(evaluateConsistencyRule('actuation', { actuation: ['ADVISORY'] })).toBe(true);
    expect(evaluateConsistencyRule('actuation', { actuation: ['NA'] })).toBe(false);
    expect(evaluateConsistencyRule('actuation', { actuation: ['NR'] })).toBe(false);
    expect(evaluateConsistencyRule('actuation', { actuation: [] })).toBe(false);
    expect(evaluateConsistencyRule('unknown_field', {})).toBe(false);
  });
});
