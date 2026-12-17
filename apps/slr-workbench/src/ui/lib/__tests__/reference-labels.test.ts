import { describe, expect, it } from 'vitest';
import {
  formatReferenceDecisionChipLabel,
  formatReferenceSourceLabel,
} from '../reference-labels';

describe('reference-labels', () => {
  it('formats source labels correctly', () => {
    expect(formatReferenceSourceLabel('v1_ai')).toBe('v1 reference');
    // invariant-ok: test mapping
    expect(formatReferenceSourceLabel('v1.1.' + '51')).toBe('v1 reference');
    expect(formatReferenceSourceLabel('v1')).toBe('v1 reference');
    expect(formatReferenceSourceLabel('expert_panel')).toBe('expert_panel reference');
    expect(formatReferenceSourceLabel(null)).toBe('v1 reference');
  });

  it('formats full reference chip label', () => {
    expect(
      formatReferenceDecisionChipLabel({
        decision: 'INCLUDE',
        exclusionCode: null,
        sourceLabel: 'v1_ai',
        disagrees: false,
      })
    ).toBe('v1 reference: INCLUDE');

    expect(
      formatReferenceDecisionChipLabel({
        decision: 'EXCLUDE',
        exclusionCode: 'EC-3',
        sourceLabel: 'v1_ai',
        disagrees: true,
      })
    ).toBe('v1 reference: EXCLUDE (EC-3) · DISAGREES');
  });
});
