import { SCHEMA_VERSION_V2, SignedConsensusBundleV2Schema } from '@slr-magic/contracts';
import { computeReviewBundleSha256 } from '../sha256.js';
import { normalizeDecisionValue } from '../slrReviewV2.js';

/**
 * Signs and exports a `SignedConsensusBundleV2` compatible with @slr-magic/workbench `importSignedTrackAConsensus`.
 */
export function buildSignedConsensusBundleV2({
  workspace,
  resolutions,
  chairReviewerId = 'consensus-chair',
  signedAt = new Date().toISOString(),
}) {
  const chair = String(chairReviewerId || '').trim();
  if (!chair) {
    throw new Error('Adjudication Chair ID is required to sign the consensus bundle.');
  }

  const decisions = [];
  for (const row of workspace.rows) {
    const res = resolutions?.[row.paperId] || row.initialResolution;
    const dec = normalizeDecisionValue(res?.decision);
    const rationale = String(res?.rationale || '').trim();

    if (row.status === 'DISAGREEMENT') {
      if (dec !== 'INCLUDE' && dec !== 'EXCLUDE') {
        throw new Error(`Resolve disagreement decision for paper "${row.paperId}" before exporting.`);
      }
      if (!rationale) {
        throw new Error(`Provide an adjudication rationale for paper "${row.paperId}" before exporting.`);
      }
    }

    if (dec === 'INCLUDE' || dec === 'EXCLUDE') {
      decisions.push({
        id: `hd_consensus_${workspace.projectId}_s${workspace.stage}_${row.paperId}`,
        projectId: workspace.projectId,
        paperId: row.paperId,
        protocolVersionId: workspace.protocolVersionId,
        reviewerId: chair,
        track: 'TRACK_A_BLIND',
        stage: workspace.stage,
        decision: dec,
        rationale: rationale || `Unanimous Track A consensus (${workspace.reviewerIds.join(', ')})`,
        extracted: res?.extracted && typeof res.extracted === 'object' ? res.extracted : {},
        quality: res?.quality && typeof res.quality === 'object' ? res.quality : {},
        verifiedQuotes: Array.isArray(res?.verifiedQuotes) ? res.verifiedQuotes : [],
        provenanceBadge: 'HUMAN_VERIFIED',
        signedAt,
      });
    }
  }

  if (decisions.length === 0) {
    throw new Error('At least one decided paper is required to export a consensus bundle.');
  }

  const basePayload = {
    schemaVersion: SCHEMA_VERSION_V2,
    format: 'slr-review-consensus',
    projectId: workspace.projectId,
    protocolVersionId: workspace.protocolVersionId,
    stage: workspace.stage,
    reviewerIds: workspace.reviewerIds,
    decisions,
    signedAt,
  };
  const bundleSha256 = computeReviewBundleSha256(basePayload);
  const bundle = SignedConsensusBundleV2Schema.parse({
    ...basePayload,
    bundleSha256,
  });

  return {
    bundle,
    json: JSON.stringify(bundle, null, 2),
  };
}
