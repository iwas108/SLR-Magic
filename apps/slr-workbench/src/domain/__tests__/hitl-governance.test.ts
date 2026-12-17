import { describe, expect, it } from 'vitest';
import {
  assertCalibrationCompleteBeforeReveal,
  assertSupervisedSignOffEligible,
  classifyPaperForTrackB,
  computeReviewBundleSha256,
  selectDeterministicAuditSample,
  summarizeCohortProvenance,
} from '../hitl/hitl-governance';

describe('hitl-governance', () => {
  it('enforces blind calibration completion before revealing AI proposals', () => {
    expect(
      assertCalibrationCompleteBeforeReveal({
        calibrationPaperIds: ['p1'],
        humanCalibratedPaperIds: ['p1'],
        reviewerId: ' ',
      }).ok
    ).toBe(false);

    expect(
      assertCalibrationCompleteBeforeReveal({
        calibrationPaperIds: [],
        humanCalibratedPaperIds: [],
        reviewerId: 'rev-1',
      }).ok
    ).toBe(false);

    const incomplete = assertCalibrationCompleteBeforeReveal({
      calibrationPaperIds: ['p1', 'p2'],
      humanCalibratedPaperIds: ['p1'],
      reviewerId: 'rev-1',
    });
    expect(incomplete.ok).toBe(false);
    if (!incomplete.ok) expect(incomplete.code).toBe('CONFLICT');

    expect(
      assertCalibrationCompleteBeforeReveal({
        calibrationPaperIds: ['p1', 'p2'],
        humanCalibratedPaperIds: ['p1', 'p2'],
        reviewerId: 'rev-1',
      }).ok
    ).toBe(true);
  });

  it('classifies Track B proposals strictly into INSUFFICIENT_MODELS, MANDATORY_ADJUDICATION, and ELIGIBLE_UNANIMOUS', () => {
    expect(
      classifyPaperForTrackB({
        paperId: 'p0',
        proposals: [
          { modelProfileId: 'm1', decision: 'INCLUDE', schemaValid: true, groundingStatus: 'VERIFIED' },
        ],
      }).category
    ).toBe('INSUFFICIENT_MODELS');

    const invalidAndPartial = classifyPaperForTrackB({
      paperId: 'p1',
      proposals: [
        { modelProfileId: 'm1', decision: null, schemaValid: false, groundingStatus: 'PARTIAL' },
        { modelProfileId: 'm2', decision: 'INCLUDE', schemaValid: true, groundingStatus: 'VERIFIED' },
      ],
      consistencyFlagCount: 1,
    });
    expect(invalidAndPartial.category).toBe('MANDATORY_ADJUDICATION');
    expect(invalidAndPartial.reasons).toContain('INVALID_OR_MISSING_PROPOSAL');
    expect(invalidAndPartial.reasons).toContain('UNVERIFIED_OR_PARTIAL_QUOTE');
    expect(invalidAndPartial.reasons).toContain('CONSISTENCY_RULE_FLAG');

    const disagreement = classifyPaperForTrackB({
      paperId: 'p2',
      proposals: [
        { modelProfileId: 'm1', decision: 'INCLUDE', schemaValid: true, groundingStatus: 'VERIFIED' },
        { modelProfileId: 'm2', decision: 'EXCLUDE', schemaValid: true, groundingStatus: 'VERIFIED' },
      ],
    });
    expect(disagreement.category).toBe('MANDATORY_ADJUDICATION');
    expect(disagreement.reasons).toEqual(['MODEL_DISAGREEMENT']);

    const unanimous = classifyPaperForTrackB({
      paperId: 'p3',
      proposals: [
        { modelProfileId: 'm1', decision: 'INCLUDE', schemaValid: true, groundingStatus: 'VERIFIED' },
        { modelProfileId: 'm2', decision: 'include', schemaValid: true, groundingStatus: 'VERIFIED' },
      ],
    });
    expect(unanimous.category).toBe('ELIGIBLE_UNANIMOUS');
    expect(unanimous.unanimousDecision).toBe('INCLUDE');
  });

  it('deterministically samples audit subsets, validates Mode (ii) sign-off, summarizes provenance, and hashes bundles', () => {
    expect(selectDeterministicAuditSample(['p1', 'p2'], 0, 'seed')).toEqual([]);
    const s1 = selectDeterministicAuditSample(['p3', 'p1', 'p2', 'p4'], 2, 'seed-42');
    const s2 = selectDeterministicAuditSample(['p4', 'p2', 'p1', 'p3'], 2, 'seed-42');
    expect(s1).toEqual(s2);
    expect(s1).toHaveLength(2);

    expect(
      assertSupervisedSignOffEligible({
        mode: 'RAPID_PROOF_VERIFY',
        eligiblePaperIds: ['p1'],
        auditedSampleIds: ['p1'],
        humanVerifiedPaperIds: ['p1'],
        reviewerId: 'rev-1',
        signOffNote: 'ok',
      }).ok
    ).toBe(false);

    expect(
      assertSupervisedSignOffEligible({
        mode: 'SUPERVISED_SAMPLE_SIGN_OFF',
        eligiblePaperIds: ['p1'],
        auditedSampleIds: ['p1'],
        humanVerifiedPaperIds: ['p1'],
        reviewerId: ' ',
        signOffNote: 'ok',
      }).ok
    ).toBe(false);

    expect(
      assertSupervisedSignOffEligible({
        mode: 'SUPERVISED_SAMPLE_SIGN_OFF',
        eligiblePaperIds: [],
        auditedSampleIds: ['p1'],
        humanVerifiedPaperIds: ['p1'],
        reviewerId: 'rev-1',
        signOffNote: 'ok',
      }).ok
    ).toBe(false);

    expect(
      assertSupervisedSignOffEligible({
        mode: 'SUPERVISED_SAMPLE_SIGN_OFF',
        eligiblePaperIds: ['p1'],
        auditedSampleIds: [],
        humanVerifiedPaperIds: [],
        reviewerId: 'rev-1',
        signOffNote: 'ok',
      }).ok
    ).toBe(false);

    expect(
      assertSupervisedSignOffEligible({
        mode: 'SUPERVISED_SAMPLE_SIGN_OFF',
        eligiblePaperIds: ['p1', 'p2'],
        auditedSampleIds: ['p1'],
        humanVerifiedPaperIds: [],
        reviewerId: 'rev-1',
        signOffNote: 'Checked sample',
      }).ok
    ).toBe(false);

    const eligibleRes = assertSupervisedSignOffEligible({
      mode: 'SUPERVISED_SAMPLE_SIGN_OFF',
      eligiblePaperIds: ['p1', 'p2', 'p3'],
      auditedSampleIds: ['p1'],
      humanVerifiedPaperIds: ['p1'],
      reviewerId: 'rev-1',
      signOffNote: 'Verified sample p1; signing off remaining unanimous verified papers.',
    });
    expect(eligibleRes.ok).toBe(true);
    if (eligibleRes.ok) expect(eligibleRes.value).toEqual(['p2', 'p3']);

    const summary = summarizeCohortProvenance({
      totalPaperIds: ['p1', 'p2', 'p3', 'p4'],
      authoritativeDecisions: [
        { paperId: 'p1', decision: 'INCLUDE', provenanceBadge: 'HUMAN_VERIFIED' },
        { paperId: 'p2', decision: 'INCLUDE', provenanceBadge: 'HUMAN_SUPERVISED_UNANIMOUS' },
        { paperId: 'p3', decision: 'EXCLUDE', provenanceBadge: 'HUMAN_VERIFIED' },
      ],
    });
    expect(summary).toEqual({
      totalIncluded: 2,
      humanVerifiedCount: 2,
      humanSupervisedUnanimousCount: 1,
      pendingCount: 1,
    });

    const h1 = computeReviewBundleSha256({ a: 1, b: 2, bundleSha256: 'ignored' });
    const h2 = computeReviewBundleSha256({ b: 2, a: 1 });
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);
  });
});
