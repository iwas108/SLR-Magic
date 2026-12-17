import {
  HumanDecisionSchema,
  type HumanDecision,
  type ProvenanceSummary,
  type QuoteSpan,
  type TrackBVerificationMode,
} from '@slr-magic/contracts';
import type { StoredLlmProposal } from '@/application/ports/model-consistency-ports';
import {
  assertCalibrationCompleteBeforeReveal,
  assertSupervisedSignOffEligible,
  classifyPaperForTrackB,
  type TrackBPaperGatingResult,
} from '@/domain/hitl/hitl-governance';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import {
  exportAuthoritativeCohort,
  validateProjectAndFrozenProtocol,
  type HitlUseCaseDeps,
} from './hitl-shared';

export { exportAuthoritativeCohort, type HitlUseCaseDeps };

/** Records a Track B single-human blind calibration decision (`HUMAN_VERIFIED`). */
export function recordTrackBBlindCalibration(
  deps: HitlUseCaseDeps,
  input: {
    readonly projectId: string;
    readonly protocolVersionId: string;
    readonly stage: number;
    readonly paperId: string;
    readonly reviewerId: string;
    readonly decision: string;
    readonly rationale: string;
    readonly extracted?: Record<string, unknown>;
    readonly quality?: Record<string, unknown>;
    readonly verifiedQuotes?: readonly QuoteSpan[];
  }
): Result<HumanDecision> {
  const precheck = validateProjectAndFrozenProtocol(deps, input.projectId, input.protocolVersionId);
  if (!precheck.ok) return precheck;
  if (!input.reviewerId.trim() || !input.decision.trim() || !input.rationale.trim()) {
    return err('VALIDATION_ERROR', 'reviewerId, decision, and rationale are required.');
  }

  const nowIso = deps.clock.nowIso();
  const stored = HumanDecisionSchema.parse({
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    projectId: input.projectId,
    paperId: input.paperId,
    protocolVersionId: input.protocolVersionId,
    reviewerId: input.reviewerId.trim(),
    track: 'TRACK_B_CALIBRATION',
    stage: input.stage,
    decision: input.decision.trim(),
    rationale: input.rationale.trim(),
    extracted: input.extracted ?? {},
    quality: input.quality ?? {},
    verifiedQuotes: [...(input.verifiedQuotes ?? [])],
    provenanceBadge: 'HUMAN_VERIFIED',
    signedAt: nowIso,
  });
  deps.hitlDecisions.insertDecision(input.projectId, stored);

  deps.auditEvents.insertProjectScoped(input.projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'HITL_TRACK_B_CALIBRATION_RECORDED',
    entityType: 'hitl_decision',
    entityId: stored.id,
    payloadJson: JSON.stringify({ paperId: stored.paperId, stage: stored.stage, reviewerId: stored.reviewerId }),
    createdAt: nowIso,
  });

  return ok(stored);
}

/** Reveals AI proposals and deterministic Track B gating buckets strictly after blind calibration completes. */
export function revealProposalsAfterCalibration(
  deps: HitlUseCaseDeps,
  input: {
    readonly projectId: string;
    readonly protocolVersionId: string;
    readonly stage: number;
    readonly runGroupId: string;
    readonly reviewerId: string;
    readonly calibrationPaperIds: readonly string[];
  }
): Result<{
  readonly proposals: readonly StoredLlmProposal[];
  readonly gatingResults: readonly TrackBPaperGatingResult[];
  readonly mandatoryAdjudicationIds: readonly string[];
  readonly eligibleUnanimousIds: readonly string[];
  readonly insufficientModelsIds: readonly string[];
}> {
  const precheck = validateProjectAndFrozenProtocol(deps, input.projectId, input.protocolVersionId);
  if (!precheck.ok) return precheck;

  const existingHuman = deps.hitlDecisions.listByProtocolStage(input.projectId, input.protocolVersionId, input.stage);
  const humanCalibratedIds = existingHuman
    .filter((d) => d.track === 'TRACK_B_CALIBRATION' && d.reviewerId === input.reviewerId.trim())
    .map((d) => d.paperId);

  const calCheck = assertCalibrationCompleteBeforeReveal({
    calibrationPaperIds: input.calibrationPaperIds,
    humanCalibratedPaperIds: humanCalibratedIds,
    reviewerId: input.reviewerId,
  });
  if (!calCheck.ok) return calCheck;

  const proposals = deps.llmProposals.listByRunGroup(input.projectId, input.runGroupId);
  const mismatched = proposals.find(
    (p) => p.protocolVersionId !== input.protocolVersionId || p.stage !== input.stage
  );
  if (mismatched) {
    return err(
      'VALIDATION_ERROR',
      `Run group ${input.runGroupId} belongs to protocol ${mismatched.protocolVersionId} stage ${mismatched.stage}, not ${input.protocolVersionId} stage ${input.stage}.`
    );
  }
  const byPaper = new Map<string, StoredLlmProposal[]>();
  for (const p of proposals) {
    const arr = byPaper.get(p.paperId);
    if (arr) arr.push(p);
    else byPaper.set(p.paperId, [p]);
  }

  const gatingResults: TrackBPaperGatingResult[] = [];
  const mandatoryAdjudicationIds: string[] = [];
  const eligibleUnanimousIds: string[] = [];
  const insufficientModelsIds: string[] = [];

  for (const paperId of [...byPaper.keys()].sort()) {
    const res = classifyPaperForTrackB({ paperId, proposals: byPaper.get(paperId)! });
    gatingResults.push(res);
    if (res.category === 'MANDATORY_ADJUDICATION') mandatoryAdjudicationIds.push(paperId);
    else if (res.category === 'ELIGIBLE_UNANIMOUS') eligibleUnanimousIds.push(paperId);
    else insufficientModelsIds.push(paperId);
  }

  return ok({ proposals, gatingResults, mandatoryAdjudicationIds, eligibleUnanimousIds, insufficientModelsIds });
}

/** Records an authoritative `HUMAN_VERIFIED` Track B adjudication or rapid proof-verify decision. */
export function adjudicateOrVerifyPaperTrackB(
  deps: HitlUseCaseDeps,
  input: {
    readonly projectId: string;
    readonly protocolVersionId: string;
    readonly stage: number;
    readonly paperId: string;
    readonly reviewerId: string;
    readonly decision: string;
    readonly rationale: string;
    readonly extracted?: Record<string, unknown>;
    readonly quality?: Record<string, unknown>;
    readonly verifiedQuotes?: readonly QuoteSpan[];
  }
): Result<HumanDecision> {
  const precheck = validateProjectAndFrozenProtocol(deps, input.projectId, input.protocolVersionId);
  if (!precheck.ok) return precheck;
  if (!input.reviewerId.trim() || !input.decision.trim() || !input.rationale.trim()) {
    return err('VALIDATION_ERROR', 'reviewerId, decision, and rationale are required.');
  }

  const nowIso = deps.clock.nowIso();
  const stored = HumanDecisionSchema.parse({
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    projectId: input.projectId,
    paperId: input.paperId,
    protocolVersionId: input.protocolVersionId,
    reviewerId: input.reviewerId.trim(),
    track: 'TRACK_B_ADJUDICATION',
    stage: input.stage,
    decision: input.decision.trim(),
    rationale: input.rationale.trim(),
    extracted: input.extracted ?? {},
    quality: input.quality ?? {},
    verifiedQuotes: [...(input.verifiedQuotes ?? [])],
    provenanceBadge: 'HUMAN_VERIFIED',
    signedAt: nowIso,
  });
  deps.hitlDecisions.insertDecision(input.projectId, stored);

  deps.auditEvents.insertProjectScoped(input.projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'HITL_TRACK_B_HUMAN_VERIFIED',
    entityType: 'hitl_decision',
    entityId: stored.id,
    payloadJson: JSON.stringify({ paperId: stored.paperId, stage: stored.stage, reviewerId: stored.reviewerId }),
    createdAt: nowIso,
  });

  return ok(stored);
}

/**
 * Executes Mode (ii) Supervised Sample Sign-Off, stamping remaining unanimous-verified
 * papers as `HUMAN_SUPERVISED_UNANIMOUS` only after the audited sample is `HUMAN_VERIFIED`.
 */
export function signOffSupervisedUnanimousTrackB(
  deps: HitlUseCaseDeps,
  input: {
    readonly projectId: string;
    readonly protocolVersionId: string;
    readonly stage: number;
    readonly runGroupId: string;
    readonly mode: TrackBVerificationMode;
    readonly auditedSampleIds: readonly string[];
    readonly reviewerId: string;
    readonly signOffNote: string;
    readonly cohortPaperIds: readonly string[];
  }
): Result<{ readonly signedPaperIds: readonly string[]; readonly provenanceSummary: ProvenanceSummary }> {
  const precheck = validateProjectAndFrozenProtocol(deps, input.projectId, input.protocolVersionId);
  if (!precheck.ok) return precheck;

  const proposals = deps.llmProposals.listByRunGroup(input.projectId, input.runGroupId);
  const mismatched = proposals.find(
    (p) => p.protocolVersionId !== input.protocolVersionId || p.stage !== input.stage
  );
  if (mismatched) {
    return err(
      'VALIDATION_ERROR',
      `Run group ${input.runGroupId} belongs to protocol ${mismatched.protocolVersionId} stage ${mismatched.stage}, not ${input.protocolVersionId} stage ${input.stage}.`
    );
  }
  const byPaper = new Map<string, StoredLlmProposal[]>();
  for (const p of proposals) {
    const arr = byPaper.get(p.paperId);
    if (arr) arr.push(p);
    else byPaper.set(p.paperId, [p]);
  }

  const unanimousByPaper = new Map<string, StoredLlmProposal[]>();
  for (const [paperId, props] of byPaper) {
    const gating = classifyPaperForTrackB({ paperId, proposals: props });
    if (gating.category === 'ELIGIBLE_UNANIMOUS' && gating.unanimousDecision) {
      unanimousByPaper.set(paperId, props);
    }
  }

  const existingHuman = deps.hitlDecisions.listByProtocolStage(input.projectId, input.protocolVersionId, input.stage);
  const humanVerifiedIds = existingHuman
    .filter((d) => d.provenanceBadge === 'HUMAN_VERIFIED')
    .map((d) => d.paperId);

  const eligibleRes = assertSupervisedSignOffEligible({
    mode: input.mode,
    eligiblePaperIds: [...unanimousByPaper.keys()],
    auditedSampleIds: input.auditedSampleIds,
    humanVerifiedPaperIds: humanVerifiedIds,
    reviewerId: input.reviewerId,
    signOffNote: input.signOffNote,
  });
  if (!eligibleRes.ok) return eligibleRes;

  const nowIso = deps.clock.nowIso();
  for (const paperId of eligibleRes.value) {
    const firstProp = unanimousByPaper.get(paperId)![0]!;
    const decision = HumanDecisionSchema.parse({
      id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
      projectId: input.projectId,
      paperId,
      protocolVersionId: input.protocolVersionId,
      reviewerId: input.reviewerId.trim(),
      track: 'TRACK_B_SUPERVISED',
      stage: input.stage,
      decision: firstProp.decision!,
      rationale: input.signOffNote.trim(),
      extracted: firstProp.extracted,
      quality: firstProp.quality,
      verifiedQuotes: firstProp.quoteSpans,
      provenanceBadge: 'HUMAN_SUPERVISED_UNANIMOUS',
      signedAt: nowIso,
    });
    deps.hitlDecisions.insertDecision(input.projectId, decision);
  }

  deps.auditEvents.insertProjectScoped(input.projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'HITL_TRACK_B_SUPERVISED_SIGNED_OFF',
    entityType: 'protocol_version',
    entityId: input.protocolVersionId,
    payloadJson: JSON.stringify({ stage: input.stage, signedCount: eligibleRes.value.length }),
    createdAt: nowIso,
  });

  const exported = exportAuthoritativeCohort(deps, {
    projectId: input.projectId,
    protocolVersionId: input.protocolVersionId,
    stage: input.stage,
    cohortPaperIds: input.cohortPaperIds,
  });
  if (!exported.ok) return exported;

  return ok({ signedPaperIds: eligibleRes.value, provenanceSummary: exported.value.provenanceSummary });
}
