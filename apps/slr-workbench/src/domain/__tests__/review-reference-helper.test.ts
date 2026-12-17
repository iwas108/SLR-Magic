import { describe, expect, it } from 'vitest';
import {
  findReferenceDecisionForStage,
  normalizeDecision,
} from '../screening/review-reference-helper';
import type { ReferenceDecision } from '../identification/types';

describe('review-reference-helper', () => {
  it('normalizes decisions correctly across variants', () => {
    expect(normalizeDecision(null)).toBeNull();
    expect(normalizeDecision(undefined)).toBeNull();
    expect(normalizeDecision('')).toBeNull();
    expect(normalizeDecision('   ')).toBeNull();
    expect(normalizeDecision('random_text')).toBeNull();

    expect(normalizeDecision('INCLUDE')).toBe('INCLUDE');
    expect(normalizeDecision('included')).toBe('INCLUDE');
    expect(normalizeDecision(' PASS ')).toBe('INCLUDE');
    expect(normalizeDecision('keep')).toBe('INCLUDE');

    expect(normalizeDecision('EXCLUDE')).toBe('EXCLUDE');
    expect(normalizeDecision('excluded')).toBe('EXCLUDE');
    expect(normalizeDecision(' REJECT ')).toBe('EXCLUDE');
    expect(normalizeDecision('drop')).toBe('EXCLUDE');
  });

  it('finds exact stage reference decision when present', () => {
    const s1: ReferenceDecision = {
      id: 'ref-1',
      projectId: 'proj-1',
      recordId: 'rec-1',
      sourceLabel: 'v1_ai',
      stage: 'STAGE_1',
      decision: 'INCLUDE',
      exclusionCode: null,
      disagreementLabel: null,
      notes: '',
      createdAt: '2026-10-23T12:00:00Z',
    };
    expect(findReferenceDecisionForStage([s1], 'STAGE_1')).toBe(s1);
  });

  it('falls back to Stage 2/3 for Stage 1 includes when Stage 1 reference is absent', () => {
    const s2: ReferenceDecision = {
      id: 'ref-2',
      projectId: 'proj-1',
      recordId: 'rec-2',
      sourceLabel: 'v1_ai',
      stage: 'STAGE_2',
      decision: 'EXCLUDE',
      exclusionCode: 'EC-1',
      disagreementLabel: null,
      notes: '',
      createdAt: '2026-10-23T12:00:00Z',
    };

    const found = findReferenceDecisionForStage([s2], 'STAGE_1');
    expect(found).not.toBeNull();
    expect(found?.stage).toBe('STAGE_1');
    expect(found?.decision).toBe('INCLUDE');
    expect(found?.exclusionCode).toBeNull();

    const s3: ReferenceDecision = {
      ...s2,
      id: 'ref-3',
      stage: 'STAGE_3',
    };
    const foundS3 = findReferenceDecisionForStage([s3], 'STAGE_1');
    expect(foundS3?.decision).toBe('INCLUDE');
  });

  it('returns null when no matching reference decision exists', () => {
    expect(findReferenceDecisionForStage([], 'STAGE_1')).toBeNull();

    const otherStage: ReferenceDecision = {
      id: 'ref-x',
      projectId: 'proj-1',
      recordId: 'rec-x',
      sourceLabel: 'v1_ai',
      stage: 'STAGE_4',
      decision: 'INCLUDE',
      exclusionCode: null,
      disagreementLabel: null,
      notes: '',
      createdAt: '2026-10-23T12:00:00Z',
    };
    expect(findReferenceDecisionForStage([otherStage], 'STAGE_1')).toBeNull();
    expect(findReferenceDecisionForStage([otherStage], 'STAGE_2')).toBeNull();
  });
});
