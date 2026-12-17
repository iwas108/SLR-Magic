import { SCHEMA_VERSION_V2, SlrReviewBundleV2Schema } from '@slr-magic/contracts';
import { computeReviewBundleSha256 } from '../sha256.js';
import {
  computeQaSummaryV2,
  getStageMeta,
  normalizeDecisionValue,
  resolveStageQaRubric,
} from './stageRubric.js';
import { normalizeVerifiedQuotes } from './paperValidationV2.js';

export async function parseSlrReviewV2Bundle(rawJson) {
  const parsed = SlrReviewBundleV2Schema.safeParse(rawJson);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const pathLabel = firstIssue?.path?.length ? `${firstIssue.path.join('.')}: ` : '';
    throw new Error(
      `Invalid .slr-review v2.0 bundle: ${pathLabel}${firstIssue?.message ?? parsed.error.message}`
    );
  }

  const bundle = parsed.data;
  if (bundle.bundleSha256) {
    const actualSha = computeReviewBundleSha256(bundle);
    if (actualSha !== bundle.bundleSha256) {
      throw new Error('Bundle SHA-256 verification failed; file may be corrupted or modified.');
    }
  }

  const decisionByPaper = new Map((bundle.decisions || []).map((d) => [d.paperId, d]));
  const stageMeta = getStageMeta(bundle.stage);

  const papers = bundle.blindedRecords.map((rec) => {
    const existing = decisionByPaper.get(rec.paperId);
    const extractedRaw = existing?.extracted && typeof existing.extracted === 'object'
      ? { ...existing.extracted }
      : {};
    let ecTrigger = '';
    if (typeof extractedRaw._exclusionCode === 'string') {
      ecTrigger = extractedRaw._exclusionCode;
      delete extractedRaw._exclusionCode;
    } else if (existing?.rationale) {
      const ecMatch = existing.rationale.match(/^\[([A-Za-z0-9_-]+)\]\s*/);
      if (ecMatch && existing.decision?.toUpperCase() === 'EXCLUDE') {
        ecTrigger = ecMatch[1];
      }
    }

    const qualityRaw = existing?.quality && typeof existing.quality === 'object'
      ? { ...existing.quality }
      : {};
    delete qualityRaw._summary;

    const decisionNormalized = existing?.decision
      ? existing.decision.toUpperCase() === 'INCLUDE'
        ? 'Include'
        : existing.decision.toUpperCase() === 'EXCLUDE'
          ? 'Exclude'
          : existing.decision
      : '';

    return {
      Paper_ID: rec.paperId,
      Title: rec.title,
      Abstract: rec.abstract || '',
      Year: rec.year !== null ? String(rec.year) : '',
      DOI: rec.doi || '',
      Human_Decision: decisionNormalized,
      Human_EC_Trigger: ecTrigger,
      Human_Rationale: existing?.rationale || '',
      Human_QA_Scores: qualityRaw,
      Extracted: extractedRaw,
      Verified_Quotes: Array.isArray(existing?.verifiedQuotes) ? existing.verifiedQuotes : [],
    };
  });

  const ecRules = bundle.protocol.exclusionCriteria.map((ec) => ({
    code: ec.id,
    description: ec.text,
  }));

  return {
    papers,
    metadata: {
      format: 'slr-review',
      schemaVersion: SCHEMA_VERSION_V2,
      projectId: bundle.projectId,
      projectName: `${bundle.protocol.domainContext} (v${bundle.protocol.version})`,
      poolType: stageMeta.code,
      stage: bundle.stage,
      reviewerSlotId: bundle.reviewerSlotId,
      protocol: bundle.protocol,
      originalBundle: bundle,
      sha256Verified: Boolean(bundle.bundleSha256),
      distributionScope: bundle.distributionScope || 'PUBLICATION_SAFE',
      embeddedPdfCount: Array.isArray(bundle.embeddedPdfs) ? bundle.embeddedPdfs.length : 0,
      hasEmbeddedPdfs: bundle.distributionScope === 'INTERNAL_ONLY_CONTAINS_PDFS' || (Array.isArray(bundle.embeddedPdfs) && bundle.embeddedPdfs.length > 0),
      ec_rules: ecRules,
      qa_rules: resolveStageQaRubric(bundle.protocol),
      qa_thresholds: bundle.protocol.qaThresholds || null,
      codebook_fields: bundle.protocol.codebook.fields,
      research_questions: bundle.protocol.researchQuestions,
      inclusion_criteria: bundle.protocol.inclusionCriteria,
    },
  };
}

export async function exportSlrReviewV2Bundle(
  session,
  papers,
  reviewerName,
  exportedAt = new Date().toISOString(),
  options = {}
) {
  const stripPdfs = options.stripPdfs !== false;
  const orig = session.metadata?.originalBundle;
  if (!orig) {
    throw new Error('Cannot export .slr-review v2.0 bundle: missing original protocol payload.');
  }
  const reviewerId = (reviewerName && reviewerName.trim()) || orig.reviewerSlotId || 'reviewer-1';
  const stage = Number(session.metadata?.stage ?? orig.stage ?? 1);
  const protocol = orig.protocol;
  const qaRubric = resolveStageQaRubric(protocol);

  const decisions = papers
    .map((paper) => {
      const paperId = paper.Paper_ID || paper.paperId;
      if (!paperId) return null;
      const app = paper.appraisal || {};
      const decision = normalizeDecisionValue(app.Human_Decision || app.Reviewer_Decision);
      if (!decision) return null;

      const ecCode = String(app.Human_EC_Trigger || app.Reviewer_EC_Code || '').trim();
      let rationale = String(app.Human_Rationale || app.Reviewer_Reasoning || '').trim();
      if (decision === 'EXCLUDE' && ecCode && !rationale.startsWith(`[${ecCode}]`)) {
        rationale = rationale ? `[${ecCode}] ${rationale}` : `[${ecCode}]`;
      }

      const extracted = app.Extracted && typeof app.Extracted === 'object' ? { ...app.Extracted } : {};
      if (decision === 'EXCLUDE' && ecCode) extracted._exclusionCode = ecCode;

      const quality = app.Human_QA_Scores && typeof app.Human_QA_Scores === 'object'
        ? { ...app.Human_QA_Scores }
        : {};
      if (stage === 3 && Object.keys(quality).length > 0) {
        quality._summary = computeQaSummaryV2(quality, qaRubric, protocol.qaThresholds);
      }

      return {
        id: `hd_${orig.projectId}_s${stage}_${paperId}_${reviewerId}`,
        projectId: orig.projectId,
        paperId,
        protocolVersionId: protocol.id,
        reviewerId,
        track: 'TRACK_A_BLIND',
        stage,
        decision,
        rationale,
        extracted,
        quality,
        verifiedQuotes: normalizeVerifiedQuotes(app.Verified_Quotes),
        provenanceBadge: 'HUMAN_VERIFIED',
        signedAt: exportedAt,
      };
    })
    .filter(Boolean);

  const keepEmbedded = !stripPdfs && Array.isArray(orig.embeddedPdfs) && orig.embeddedPdfs.length > 0;
  const basePayload = {
    schemaVersion: SCHEMA_VERSION_V2,
    format: 'slr-review',
    projectId: orig.projectId,
    protocol,
    stage,
    reviewerSlotId: reviewerId,
    blindedRecords: orig.blindedRecords,
    decisions,
    distributionScope: keepEmbedded ? 'INTERNAL_ONLY_CONTAINS_PDFS' : 'PUBLICATION_SAFE',
    ...(keepEmbedded ? { embeddedPdfs: orig.embeddedPdfs } : {}),
    exportedAt,
  };
  const bundleSha256 = computeReviewBundleSha256(basePayload);
  const validated = SlrReviewBundleV2Schema.parse({ ...basePayload, bundleSha256 });
  return JSON.stringify(validated, null, 2);
}
