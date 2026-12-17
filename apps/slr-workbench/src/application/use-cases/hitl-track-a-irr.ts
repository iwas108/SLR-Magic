import {
  SlrReviewBundleV2Schema,
  type SlrReviewBundleV2,
} from '@slr-magic/contracts';
import { computeReviewBundleSha256 } from '@/domain/hitl/hitl-governance';
import { err, ok, type Result } from '@/domain/shared/result';
import { computeBinaryAgreement } from '@/domain/validation/agreement-stats';
import type { BinaryDecisionPair } from '@/domain/validation/types';
import {
  computeFleissKappa,
  computeKrippendorffAlphaNominal,
} from '@/domain/validation/model-consistency';
import type { HitlUseCaseDeps } from './hitl-shared';

export interface TrackAAgreementSummary {
  readonly reviewerIds: readonly string[];
  readonly evaluatedPaperCount: number;
  readonly percentAgreement: number;
  readonly cohensKappa: number | null;
  readonly fleissKappa: number | null;
  readonly krippendorffAlpha: number | null;
  readonly unanimousPaperIds: readonly string[];
  readonly disagreementPaperIds: readonly string[];
}

/**
 * Validates and ingests H >= 2 blinded `.slr-review` v2.0 bundles idempotently
 * and computes Track A inter-rater agreement metrics.
 */
export function computeTrackAInterRaterAgreement(
  deps: Pick<HitlUseCaseDeps, 'projects' | 'protocols' | 'hitlDecisions'>,
  input: {
    readonly projectId: string;
    readonly protocolVersionId: string;
    readonly stage: number;
    readonly reviewerBundles: readonly unknown[];
  }
): Result<TrackAAgreementSummary> {
  if (!deps.projects.findById(input.projectId)) {
    return err('NOT_FOUND', `Project not found (${input.projectId}).`);
  }
  const protocol = deps.protocols.findById(input.projectId, input.protocolVersionId);
  if (!protocol) return err('NOT_FOUND', `Protocol version not found (${input.protocolVersionId}).`);

  const parsedBundles: SlrReviewBundleV2[] = [];
  const reviewerIds = new Set<string>();

  for (const raw of input.reviewerBundles) {
    const parsed = SlrReviewBundleV2Schema.safeParse(raw);
    if (!parsed.success) {
      return err('VALIDATION_ERROR', `Invalid .slr-review v2.0 bundle: ${parsed.error.message}`);
    }
    const bundle = parsed.data;
    if (bundle.projectId !== input.projectId || bundle.protocol.id !== input.protocolVersionId) {
      return err('VALIDATION_ERROR', 'Review bundle projectId or protocolId does not match target.');
    }
    if (bundle.stage !== input.stage) {
      return err('VALIDATION_ERROR', `Review bundle stage (${bundle.stage}) does not match requested stage (${input.stage}).`);
    }
    if (bundle.bundleSha256) {
      const actual = computeReviewBundleSha256(bundle as unknown as Record<string, unknown>);
      if (actual !== bundle.bundleSha256) {
        return err('VALIDATION_ERROR', `Tampered .slr-review bundle checksum for reviewer ${bundle.reviewerSlotId}.`);
      }
    }
    if (reviewerIds.has(bundle.reviewerSlotId)) {
      return err('VALIDATION_ERROR', `Duplicate reviewerSlotId in submission: ${bundle.reviewerSlotId}`);
    }
    reviewerIds.add(bundle.reviewerSlotId);
    parsedBundles.push(bundle);
  }

  if (parsedBundles.length < 2) {
    return err('VALIDATION_ERROR', 'Track A inter-rater agreement requires at least 2 distinct reviewers.');
  }

  const decisionsByPaper = new Map<string, Map<string, string>>();
  for (const bundle of parsedBundles) {
    for (const d of bundle.decisions) {
      const existing = deps.hitlDecisions.findByProjectPaperStageReviewer(
        input.projectId,
        d.paperId,
        input.protocolVersionId,
        input.stage,
        bundle.reviewerSlotId
      );
      if (!existing) {
        deps.hitlDecisions.insertDecision(input.projectId, {
          ...d,
          projectId: input.projectId,
          protocolVersionId: input.protocolVersionId,
          reviewerId: bundle.reviewerSlotId,
          track: 'TRACK_A_BLIND',
          stage: input.stage,
          provenanceBadge: 'HUMAN_VERIFIED',
        });
      }
      let perReviewer = decisionsByPaper.get(d.paperId);
      if (!perReviewer) {
        perReviewer = new Map<string, string>();
        decisionsByPaper.set(d.paperId, perReviewer);
      }
      perReviewer.set(bundle.reviewerSlotId, d.decision.trim().toUpperCase());
    }
  }

  const orderedReviewers = [...reviewerIds].sort();
  const paperIds = [...decisionsByPaper.keys()].sort();
  const completeMatrix: string[][] = [];
  const alphaUnits: Array<Array<string | null>> = [];
  const unanimousPaperIds: string[] = [];
  const disagreementPaperIds: string[] = [];

  for (const paperId of paperIds) {
    const rowMap = decisionsByPaper.get(paperId)!;
    const unit = orderedReviewers.map((rId) => rowMap.get(rId) ?? null);
    alphaUnits.push(unit);
    const nonNull = unit.filter((x): x is string => x !== null);
    if (nonNull.length >= 2) {
      if (new Set(nonNull).size === 1) unanimousPaperIds.push(paperId);
      else disagreementPaperIds.push(paperId);
    }
    if (nonNull.length === orderedReviewers.length) {
      completeMatrix.push(nonNull);
    }
  }

  let cohensKappa: number | null = null;
  if (orderedReviewers.length === 2) {
    const pairs: BinaryDecisionPair[] = [];
    for (const row of completeMatrix) {
      const a = row[0]!;
      const b = row[1]!;
      if ((a === 'INCLUDE' || a === 'EXCLUDE') && (b === 'INCLUDE' || b === 'EXCLUDE')) {
        pairs.push({ recordId: 'pair', referenceDecision: a, testDecision: b });
      }
    }
    if (pairs.length > 0) {
      cohensKappa = computeBinaryAgreement(pairs).cohensKappa;
    }
  }

  const multiCount = unanimousPaperIds.length + disagreementPaperIds.length;
  const percentAgreement = multiCount > 0 ? Math.round((unanimousPaperIds.length / multiCount) * 10000) / 10000 : 0;

  return ok({
    reviewerIds: orderedReviewers,
    evaluatedPaperCount: paperIds.length,
    percentAgreement,
    cohensKappa,
    fleissKappa: computeFleissKappa(completeMatrix),
    krippendorffAlpha: computeKrippendorffAlphaNominal(alphaUnits),
    unanimousPaperIds,
    disagreementPaperIds,
  });
}
