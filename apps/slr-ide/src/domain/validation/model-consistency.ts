import type { GroundingStatus } from '@slr-magic/contracts';
import { err, ok, type Result } from '../shared/result';
import { round4 } from './agreement-intervals';

export interface PeerModelProposalInput {
  readonly paperId: string;
  readonly modelProfileId: string;
  readonly decision: string | null;
  readonly schemaValid: boolean;
  readonly groundingStatus: GroundingStatus;
  readonly verifiedQuoteCount: number;
  readonly totalQuoteCount: number;
  readonly costUsd: number;
  readonly durationMs: number;
}

export interface PairwiseModelAgreement {
  readonly modelA: string;
  readonly modelB: string;
  readonly comparedCount: number;
  readonly agreementRate: number;
}

export interface ModelQuoteGroundingEntry {
  readonly modelProfileId: string;
  readonly totalProposals: number;
  readonly schemaValidCount: number;
  readonly verifiedQuotes: number;
  readonly totalQuotes: number;
  readonly groundingRate: number;
  readonly totalCostUsd: number;
  readonly meanDurationMs: number;
}

export interface ModelConsistencyReport {
  readonly modelProfileIds: readonly string[];
  readonly evaluatedPaperCount: number;
  readonly fleissKappa: number | null;
  readonly krippendorffAlpha: number | null;
  readonly percentAgreement: number;
  readonly unanimousPaperIds: readonly string[];
  readonly disagreementPaperIds: readonly string[];
  readonly pairwiseAgreement: readonly PairwiseModelAgreement[];
  readonly quoteGroundingScoreboard: readonly ModelQuoteGroundingEntry[];
  readonly overallQuoteGroundingRate: number;
}

/** Validates that at least 2 distinct models belong to the exact same peer class. */
export function assertSamePeerClass(
  profiles: ReadonlyArray<{ readonly id: string; readonly peerClass: string }>
): Result<string> {
  if (profiles.length < 2) {
    return err(
      'VALIDATION_ERROR',
      'Same-class inter-model evaluation requires at least 2 peer models.'
    );
  }
  const seenIds = new Set<string>();
  let normalizedClass: string | null = null;

  for (const p of profiles) {
    const id = p.id.trim();
    if (!id || seenIds.has(id)) {
      return err('VALIDATION_ERROR', 'Each peer model profile must have a unique non-empty ID.');
    }
    seenIds.add(id);

    const cls = p.peerClass.trim().toLowerCase();
    if (!cls) {
      return err('VALIDATION_ERROR', `Model profile "${id}" is missing peerClass.`);
    }
    if (normalizedClass === null) {
      normalizedClass = cls;
    } else if (cls !== normalizedClass) {
      return err(
        'VALIDATION_ERROR',
        `Peer class mismatch: "${id}" belongs to "${cls}", expected "${normalizedClass}".`
      );
    }
  }

  return ok(normalizedClass!);
}

function incrementMapCount(map: Map<string, number>, key: string): void {
  const prev = map.get(key);
  map.set(key, (prev !== undefined ? prev : 0) + 1);
}

/**
 * Computes Fleiss' kappa across N subjects rated by identical k >= 2 raters.
 * Returns null if N === 0, k < 2, row lengths differ, or chance agreement is 1.
 */
export function computeFleissKappa(
  matrix: ReadonlyArray<readonly string[]>
): number | null {
  const n = matrix.length;
  if (n === 0) return null;
  const k = matrix[0]!.length;
  if (k < 2) return null;

  const categoryTotals = new Map<string, number>();
  let pBarSum = 0;

  for (const row of matrix) {
    if (row.length !== k) return null;
    const rowCounts = new Map<string, number>();
    for (const label of row) {
      incrementMapCount(rowCounts, label);
      incrementMapCount(categoryTotals, label);
    }
    let sumSq = 0;
    for (const cnt of rowCounts.values()) {
      sumSq += cnt * cnt;
    }
    pBarSum += (sumSq - k) / (k * (k - 1));
  }

  const pBar = pBarSum / n;
  const totalAssignments = n * k;
  let pe = 0;
  for (const total of categoryTotals.values()) {
    const pj = total / totalAssignments;
    pe += pj * pj;
  }

  const denom = 1 - pe;
  if (denom <= 1e-12) return null;
  return round4((pBar - pe) / denom);
}

/**
 * Computes nominal Krippendorff's alpha (`1 - D_o / D_e`) supporting missing (`null`) ratings.
 */
export function computeKrippendorffAlphaNominal(
  units: ReadonlyArray<ReadonlyArray<string | null>>
): number | null {
  let pairableTokens = 0;
  let observedDisagreeNumerator = 0;
  const globalCounts = new Map<string, number>();

  for (const unit of units) {
    const valid = unit.filter((v): v is string => v !== null && v.trim().length > 0);
    const m = valid.length;
    if (m < 2) continue;

    pairableTokens += m;
    const counts = new Map<string, number>();
    for (const val of valid) {
      incrementMapCount(counts, val);
      incrementMapCount(globalCounts, val);
    }

    let unitDisagree = 0;
    for (const c of counts.values()) {
      unitDisagree += c * (m - c);
    }
    observedDisagreeNumerator += unitDisagree / (m - 1);
  }

  if (pairableTokens < 2) return null;
  const dO = observedDisagreeNumerator / pairableTokens;

  let expectedDisagreeNumerator = 0;
  for (const nC of globalCounts.values()) {
    expectedDisagreeNumerator += nC * (pairableTokens - nC);
  }
  const dE = expectedDisagreeNumerator / (pairableTokens * (pairableTokens - 1));
  if (dE <= 1e-12) return null;

  return round4(1 - dO / dE);
}

/** Aggregates Fleiss' kappa, Krippendorff's alpha, pairwise agreement, and quote grounding. */
export function computeModelConsistencyReport(input: {
  readonly modelProfileIds: readonly string[];
  readonly proposals: readonly PeerModelProposalInput[];
}): ModelConsistencyReport {
  const modelIds = [...input.modelProfileIds];
  const byPaper = new Map<string, Map<string, PeerModelProposalInput>>();

  for (const p of input.proposals) {
    let inner = byPaper.get(p.paperId);
    if (!inner) {
      inner = new Map<string, PeerModelProposalInput>();
      byPaper.set(p.paperId, inner);
    }
    inner.set(p.modelProfileId, p);
  }

  const paperIds = [...byPaper.keys()].sort();
  const completeMatrix: string[][] = [];
  const alphaUnits: Array<Array<string | null>> = [];
  const unanimousPaperIds: string[] = [];
  const disagreementPaperIds: string[] = [];
  let multiRatedPapers = 0;

  for (const paperId of paperIds) {
    const rowMap = byPaper.get(paperId)!;
    const unit = modelIds.map((mId) => rowMap.get(mId)?.decision ?? null);
    alphaUnits.push(unit);

    const nonNull = unit.filter((d): d is string => d !== null);
    if (nonNull.length >= 2) {
      multiRatedPapers += 1;
      if (new Set(nonNull).size === 1) {
        unanimousPaperIds.push(paperId);
      } else {
        disagreementPaperIds.push(paperId);
      }
    }
    if (nonNull.length === modelIds.length) {
      completeMatrix.push(nonNull);
    }
  }

  const pairwiseAgreement: PairwiseModelAgreement[] = [];
  for (let i = 0; i < modelIds.length; i += 1) {
    for (let j = i + 1; j < modelIds.length; j += 1) {
      const mA = modelIds[i]!;
      const mB = modelIds[j]!;
      let compared = 0;
      let agreed = 0;
      for (const paperId of paperIds) {
        const dA = byPaper.get(paperId)?.get(mA)?.decision ?? null;
        const dB = byPaper.get(paperId)?.get(mB)?.decision ?? null;
        if (dA !== null && dB !== null) {
          compared += 1;
          if (dA === dB) agreed += 1;
        }
      }
      pairwiseAgreement.push({
        modelA: mA,
        modelB: mB,
        comparedCount: compared,
        agreementRate: compared > 0 ? round4(agreed / compared) : 0,
      });
    }
  }

  let totalVerifiedAll = 0;
  let totalQuotesAll = 0;
  const quoteGroundingScoreboard: ModelQuoteGroundingEntry[] = modelIds.map((mId) => {
    const modelProps = input.proposals.filter((p) => p.modelProfileId === mId);
    let schemaValidCount = 0;
    let verifiedQuotes = 0;
    let totalQuotes = 0;
    let totalCostUsd = 0;
    let totalDurationMs = 0;

    for (const p of modelProps) {
      if (p.schemaValid) schemaValidCount += 1;
      verifiedQuotes += p.verifiedQuoteCount;
      totalQuotes += p.totalQuoteCount;
      totalCostUsd += p.costUsd;
      totalDurationMs += p.durationMs;
    }

    totalVerifiedAll += verifiedQuotes;
    totalQuotesAll += totalQuotes;

    return {
      modelProfileId: mId,
      totalProposals: modelProps.length,
      schemaValidCount,
      verifiedQuotes,
      totalQuotes,
      groundingRate: totalQuotes > 0 ? round4(verifiedQuotes / totalQuotes) : 0,
      totalCostUsd: Math.round(totalCostUsd * 1e6) / 1e6,
      meanDurationMs:
        modelProps.length > 0 ? Math.round(totalDurationMs / modelProps.length) : 0,
    };
  });

  const percentAgreement =
    multiRatedPapers > 0 ? round4(unanimousPaperIds.length / multiRatedPapers) : 0;
  const overallQuoteGroundingRate =
    totalQuotesAll > 0 ? round4(totalVerifiedAll / totalQuotesAll) : 0;

  return {
    modelProfileIds: modelIds,
    evaluatedPaperCount: paperIds.length,
    fleissKappa: computeFleissKappa(completeMatrix),
    krippendorffAlpha: computeKrippendorffAlphaNominal(alphaUnits),
    percentAgreement,
    unanimousPaperIds,
    disagreementPaperIds,
    pairwiseAgreement,
    quoteGroundingScoreboard,
    overallQuoteGroundingRate,
  };
}
