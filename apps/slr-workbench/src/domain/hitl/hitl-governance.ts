import type {
  GroundingStatus,
  ProvenanceBadge,
  ProvenanceSummary,
  TrackBVerificationMode,
} from '@slr-magic/contracts';
import { err, ok, type Result } from '../shared/result';
import { canonicalJsonStringify, sha256Hex } from '../shared/sha256';

export type TrackBGatingCategory =
  | 'MANDATORY_ADJUDICATION'
  | 'ELIGIBLE_UNANIMOUS'
  | 'INSUFFICIENT_MODELS';

export interface TrackBPaperGatingResult {
  readonly paperId: string;
  readonly category: TrackBGatingCategory;
  readonly unanimousDecision: string | null;
  readonly reasons: readonly string[];
}

/** Ensures Track B human blind calibration is finished before any AI proposal is revealed. */
export function assertCalibrationCompleteBeforeReveal(input: {
  readonly calibrationPaperIds: readonly string[];
  readonly humanCalibratedPaperIds: readonly string[];
  readonly reviewerId: string;
}): Result<void> {
  if (!input.reviewerId.trim()) {
    return err('VALIDATION_ERROR', 'Reviewer ID is required for blind calibration.');
  }
  const uniqueTargets = [...new Set(input.calibrationPaperIds.filter((id) => id.trim().length > 0))];
  if (uniqueTargets.length === 0) {
    return err('VALIDATION_ERROR', 'At least one blind calibration paper ID is required.');
  }
  const calibratedSet = new Set(input.humanCalibratedPaperIds);
  const remainingCount = uniqueTargets.filter((id) => !calibratedSet.has(id)).length;
  if (remainingCount > 0) {
    return err(
      'CONFLICT',
      `Blind calibration incomplete: ${remainingCount} calibration paper(s) must be decided by ${input.reviewerId} before AI proposals can be revealed.`
    );
  }
  return ok(undefined);
}

/**
 * Classifies a paper's peer-model proposals into mandatory human adjudication vs
 * unanimous-verified eligibility (never auto-deciding on AI proposals).
 */
export function classifyPaperForTrackB(input: {
  readonly paperId: string;
  readonly proposals: ReadonlyArray<{
    readonly modelProfileId: string;
    readonly decision: string | null;
    readonly schemaValid: boolean;
    readonly groundingStatus: GroundingStatus;
  }>;
  readonly consistencyFlagCount?: number;
  readonly minModels?: number;
}): TrackBPaperGatingResult {
  const minModels = input.minModels !== undefined ? Math.max(2, input.minModels) : 2;
  if (input.proposals.length < minModels) {
    return {
      paperId: input.paperId,
      category: 'INSUFFICIENT_MODELS',
      unanimousDecision: null,
      reasons: ['FEWER_THAN_MIN_PEER_MODELS'],
    };
  }

  const reasons: string[] = [];
  const normalizedDecisions = new Set<string>();

  for (const p of input.proposals) {
    if (!p.schemaValid || p.decision === null || !p.decision.trim()) {
      if (!reasons.includes('INVALID_OR_MISSING_PROPOSAL')) {
        reasons.push('INVALID_OR_MISSING_PROPOSAL');
      }
    } else {
      normalizedDecisions.add(p.decision.trim().toUpperCase());
    }

    if (p.groundingStatus !== 'VERIFIED') {
      if (!reasons.includes('UNVERIFIED_OR_PARTIAL_QUOTE')) {
        reasons.push('UNVERIFIED_OR_PARTIAL_QUOTE');
      }
    }
  }

  const flagCount = input.consistencyFlagCount !== undefined ? input.consistencyFlagCount : 0;
  if (flagCount > 0) {
    reasons.push('CONSISTENCY_RULE_FLAG');
  }
  if (normalizedDecisions.size > 1) {
    reasons.push('MODEL_DISAGREEMENT');
  }

  if (reasons.length > 0) {
    return {
      paperId: input.paperId,
      category: 'MANDATORY_ADJUDICATION',
      unanimousDecision: null,
      reasons,
    };
  }

  const firstDecision = input.proposals[0]!.decision!.trim();
  return {
    paperId: input.paperId,
    category: 'ELIGIBLE_UNANIMOUS',
    unanimousDecision: firstDecision,
    reasons: [],
  };
}

/** Deterministically selects `sampleSize` paper IDs using SHA-256 ordering (zero randomness). */
export function selectDeterministicAuditSample(
  paperIds: readonly string[],
  sampleSize: number,
  seed: string
): readonly string[] {
  const uniqueIds = [...new Set(paperIds.filter((id) => id.trim().length > 0))];
  const clamped = Math.min(uniqueIds.length, Math.max(0, Math.floor(sampleSize)));
  if (clamped === 0) return [];

  return uniqueIds
    .map((id) => ({ id, digest: sha256Hex(`${seed}:${id}`) }))
    .sort((a, b) => (a.digest !== b.digest ? a.digest.localeCompare(b.digest) : a.id.localeCompare(b.id)))
    .slice(0, clamped)
    .map((item) => item.id)
    .sort((a, b) => a.localeCompare(b));
}

/**
 * Verifies Mode (ii) Supervised Sample Sign-Off preconditions and returns remaining
 * eligible paper IDs to be stamped `HUMAN_SUPERVISED_UNANIMOUS`.
 */
export function assertSupervisedSignOffEligible(input: {
  readonly mode: TrackBVerificationMode;
  readonly eligiblePaperIds: readonly string[];
  readonly auditedSampleIds: readonly string[];
  readonly humanVerifiedPaperIds: readonly string[];
  readonly reviewerId: string;
  readonly signOffNote: string;
}): Result<readonly string[]> {
  if (input.mode !== 'SUPERVISED_SAMPLE_SIGN_OFF') {
    return err(
      'VALIDATION_ERROR',
      'Bulk supervised sign-off is only permitted under SUPERVISED_SAMPLE_SIGN_OFF mode; RAPID_PROOF_VERIFY requires individual human verification.'
    );
  }
  if (!input.reviewerId.trim() || !input.signOffNote.trim()) {
    return err(
      'VALIDATION_ERROR',
      'Reviewer ID and non-empty sign-off rationale note are required for supervised acceptance.'
    );
  }
  const uniqueEligible = [...new Set(input.eligiblePaperIds.filter((id) => id.trim().length > 0))];
  if (uniqueEligible.length === 0) {
    return err('VALIDATION_ERROR', 'No unanimous verified papers are eligible for supervised sign-off.');
  }
  const uniqueAudit = [...new Set(input.auditedSampleIds.filter((id) => id.trim().length > 0))];
  if (uniqueAudit.length === 0) {
    return err('VALIDATION_ERROR', 'An audited random sample is required before supervised sign-off.');
  }

  const verifiedSet = new Set(input.humanVerifiedPaperIds);
  const unverifiedSample = uniqueAudit.filter((id) => !verifiedSet.has(id));
  if (unverifiedSample.length > 0) {
    return err(
      'CONFLICT',
      `Audited random sample incomplete: ${unverifiedSample.length} sample paper(s) must be individually verified before supervised sign-off.`
    );
  }

  return ok(uniqueEligible.filter((id) => !verifiedSet.has(id)));
}

/** Computes transparent cohort provenance counts across authoritative human decisions. */
export function summarizeCohortProvenance(input: {
  readonly totalPaperIds: readonly string[];
  readonly authoritativeDecisions: ReadonlyArray<{
    readonly paperId: string;
    readonly decision: string;
    readonly provenanceBadge: ProvenanceBadge;
  }>;
}): ProvenanceSummary {
  const uniqueTotal = [...new Set(input.totalPaperIds)];
  const decidedIds = new Set<string>();
  let totalIncluded = 0;
  let humanVerifiedCount = 0;
  let humanSupervisedUnanimousCount = 0;

  for (const d of input.authoritativeDecisions) {
    decidedIds.add(d.paperId);
    if (d.decision.trim().toUpperCase() === 'INCLUDE') {
      totalIncluded += 1;
    }
    if (d.provenanceBadge === 'HUMAN_VERIFIED') {
      humanVerifiedCount += 1;
    } else if (d.provenanceBadge === 'HUMAN_SUPERVISED_UNANIMOUS') {
      humanSupervisedUnanimousCount += 1;
    }
  }

  const pendingCount = uniqueTotal.filter((id) => !decidedIds.has(id)).length;
  return {
    totalIncluded,
    humanVerifiedCount,
    humanSupervisedUnanimousCount,
    pendingCount,
  };
}

/** Computes deterministic SHA-256 over a review or consensus bundle excluding `bundleSha256`. */
export function computeReviewBundleSha256(bundle: Record<string, unknown>): string {
  const clone: Record<string, unknown> = { ...bundle };
  delete clone.bundleSha256;
  return sha256Hex(canonicalJsonStringify(clone));
}
