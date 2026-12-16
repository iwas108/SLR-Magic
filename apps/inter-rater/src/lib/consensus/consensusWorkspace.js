import { normalizeDecisionValue } from '../slrReviewV2.js';
import {
  computeCohenKappa,
  computeFleissKappa,
  computeKrippendorffAlphaNominal,
  round4,
} from './irrStatistics.js';
import { detectFieldDiscrepancies } from './bundleMergeValidator.js';

function mergeUniqueQuotes(reviewerEntries) {
  const seenQuoteKeys = new Set();
  const mergedQuotes = [];
  for (const e of reviewerEntries) {
    for (const q of e.verifiedQuotes || []) {
      const k = `${q.fieldKey}::${q.pageNumber}::${q.quoteText}`;
      if (!seenQuoteKeys.has(k)) {
        seenQuoteKeys.add(k);
        mergedQuotes.push(q);
      }
    }
  }
  return mergedQuotes;
}

/**
 * Builds IRR metrics, per-paper comparison rows, and initial resolutions for consensus adjudication.
 */
export function buildConsensusWorkspace(validatedBundles) {
  const first = validatedBundles[0];
  const stage = first.stage;
  const protocol = first.protocol;
  const reviewerIds = validatedBundles.map((b) => b.reviewerSlotId).sort();

  const recordMap = new Map();
  const decisionByPaper = new Map();

  for (const bundle of validatedBundles) {
    for (const rec of bundle.blindedRecords) {
      if (!recordMap.has(rec.paperId)) recordMap.set(rec.paperId, rec);
    }
    for (const d of bundle.decisions || []) {
      let mapForPaper = decisionByPaper.get(d.paperId);
      if (!mapForPaper) {
        mapForPaper = new Map();
        decisionByPaper.set(d.paperId, mapForPaper);
      }
      mapForPaper.set(bundle.reviewerSlotId, d);
    }
  }

  const allPaperIds = Array.from(new Set([...recordMap.keys(), ...decisionByPaper.keys()])).sort();
  const completeMatrix = [];
  const alphaUnits = [];
  const unanimousPaperIds = [];
  const disagreementPaperIds = [];
  const rows = [];

  for (const paperId of allPaperIds) {
    const rec = recordMap.get(paperId) || { paperId, title: paperId, abstract: '', year: null, doi: null };
    const perReviewer = decisionByPaper.get(paperId) || new Map();

    const reviewerEntries = reviewerIds.map((rId) => {
      const d = perReviewer.get(rId);
      return {
        reviewerId: rId,
        decision: d ? normalizeDecisionValue(d.decision) : null,
        rationale: d?.rationale || '',
        extracted: d?.extracted || {},
        quality: d?.quality || {},
        verifiedQuotes: d?.verifiedQuotes || [],
      };
    });

    const unit = reviewerEntries.map((e) => e.decision);
    alphaUnits.push(unit);

    const nonNull = unit.filter((x) => x !== null);
    let status = 'INCOMPLETE';
    const fieldDiscrepancies = detectFieldDiscrepancies(stage, protocol, reviewerEntries);

    if (nonNull.length >= 2) {
      if (new Set(nonNull).size === 1 && fieldDiscrepancies.length === 0) {
        status = 'UNANIMOUS';
        unanimousPaperIds.push(paperId);
      } else {
        status = 'DISAGREEMENT';
        disagreementPaperIds.push(paperId);
      }
    }
    if (nonNull.length === reviewerIds.length) completeMatrix.push(nonNull);

    const firstValid = reviewerEntries.find((e) => e.decision);
    const mergedExtracted = Object.assign({}, ...reviewerEntries.map((e) => e.extracted || {}));
    const mergedQuality = Object.assign({}, ...reviewerEntries.map((e) => e.quality || {}));
    const mergedQuotes = mergeUniqueQuotes(reviewerEntries);
    const isUnanimous = status === 'UNANIMOUS' && firstValid;

    rows.push({
      paperId,
      title: rec.title,
      year: rec.year,
      doi: rec.doi,
      abstract: rec.abstract,
      status,
      fieldDiscrepancies,
      reviewerEntries,
      initialResolution: {
        decision: isUnanimous ? firstValid.decision : '',
        rationale: isUnanimous
          ? firstValid.rationale || `Unanimous Track A agreement across ${reviewerIds.join(', ')}`
          : '',
        extracted: mergedExtracted,
        quality: mergedQuality,
        verifiedQuotes: mergedQuotes,
      },
    });
  }

  let cohensKappa = null;
  if (reviewerIds.length === 2) {
    cohensKappa = computeCohenKappa(
      completeMatrix.map((row) => ({ referenceDecision: row[0], testDecision: row[1] }))
    );
  }

  const multiCount = unanimousPaperIds.length + disagreementPaperIds.length;
  const percentAgreement = multiCount > 0 ? round4(unanimousPaperIds.length / multiCount) : 0;

  return {
    projectId: first.projectId,
    protocolVersionId: protocol.id,
    protocol,
    stage,
    reviewerIds,
    evaluatedPaperCount: allPaperIds.length,
    percentAgreement,
    cohensKappa,
    fleissKappa: computeFleissKappa(completeMatrix),
    krippendorffAlpha: computeKrippendorffAlphaNominal(alphaUnits),
    unanimousPaperIds,
    disagreementPaperIds,
    rows,
  };
}
