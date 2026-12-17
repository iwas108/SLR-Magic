import type { GroundTruthBinaryLabel, GroundTruthStage } from '@/domain/prompt-lab/ground-truth-types';
import { computeBinaryAgreement, round4 } from '@/domain/validation/agreement-stats';
import {
  assertSamePeerClass,
  computeFleissKappa,
  computeKrippendorffAlphaNominal,
} from '@/domain/validation/model-consistency';
import type { BinaryDecisionPair } from '@/domain/validation/types';

export type ConsistencyVote = GroundTruthBinaryLabel | 'UNPARSEABLE';
export type BenchSourceKind = 'EDGE_CASES' | 'GROUND_TRUTH';

export interface IntraModelItemStability {
  readonly itemId: string;
  readonly title: string;
  readonly expectedDecision?: GroundTruthBinaryLabel | null;
  readonly votes: readonly ConsistencyVote[];
  readonly majorityDecision: ConsistencyVote;
  readonly flipCount: number;
  readonly agreementRatio: number;
  readonly isUnstable: boolean;
}

export interface IntraModelStabilityReport {
  readonly modelProfileId: string;
  readonly modelLabel: string;
  readonly repeatCount: number;
  readonly temperatureUsed: number;
  readonly evaluatedItems: number;
  readonly exactStabilityRate: number;
  readonly meanPairwiseAgreement: number;
  readonly fleissKappa: number | null;
  readonly krippendorffAlpha: number | null;
  readonly unstableItemIds: readonly string[];
  readonly totalCostUsd: number;
  readonly totalDurationMs: number;
  readonly items: readonly IntraModelItemStability[];
}

export interface InterModelPairwiseEntry {
  readonly modelAId: string;
  readonly modelALabel: string;
  readonly modelBId: string;
  readonly modelBLabel: string;
  readonly comparedCount: number;
  readonly percentAgreement: number;
  readonly cohensKappa: number | null;
  readonly disagreementCount: number;
}

export interface InterModelScoreEntry {
  readonly modelProfileId: string;
  readonly modelLabel: string;
  readonly provider: string;
  readonly peerClass: string;
  readonly evaluatedCount: number;
  readonly parseErrors: number;
  readonly includeCount: number;
  readonly excludeCount: number;
  readonly recallVsGroundTruth: number | null;
  readonly precisionVsGroundTruth: number | null;
  readonly f1VsGroundTruth: number | null;
  readonly totalCostUsd: number;
  readonly meanDurationMs: number;
}

export interface InterModelItemDisagreement {
  readonly itemId: string;
  readonly title: string;
  readonly expectedDecision?: GroundTruthBinaryLabel | null;
  readonly decisionsByModel: Readonly<Record<string, ConsistencyVote>>;
  readonly isUnanimous: boolean;
  readonly majorityDecision: ConsistencyVote;
}

export interface InterModelMatrixReport {
  readonly modelProfileIds: readonly string[];
  readonly samePeerClassEligible: boolean;
  readonly peerClassSummary: string;
  readonly evaluatedItems: number;
  readonly unanimousAgreementRate: number;
  readonly fleissKappa: number | null;
  readonly krippendorffAlpha: number | null;
  readonly pairwiseMatrix: readonly InterModelPairwiseEntry[];
  readonly modelScoreboard: readonly InterModelScoreEntry[];
  readonly disagreementItemIds: readonly string[];
  readonly items: readonly InterModelItemDisagreement[];
  readonly totalCostUsd: number;
}

export type ConsistencyBenchRun = {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly stage: GroundTruthStage;
  readonly sourceKind: BenchSourceKind;
  readonly createdAt: string;
} & (
  | { readonly kind: 'INTRA_STABILITY'; readonly intraReport: IntraModelStabilityReport }
  | { readonly kind: 'INTER_MATRIX'; readonly interReport: InterModelMatrixReport }
);

function pickMajority(votes: readonly ConsistencyVote[]): { readonly majority: ConsistencyVote; readonly maxCount: number } {
  const counts = new Map<ConsistencyVote, number>();
  for (const v of votes) {
    const prev = counts.get(v);
    counts.set(v, (prev !== undefined ? prev : 0) + 1);
  }
  let majority: ConsistencyVote = votes[0] ?? 'UNPARSEABLE';
  let maxCount = 0;
  for (const [vote, count] of counts.entries()) {
    if (count > maxCount) {
      maxCount = count;
      majority = vote;
    }
  }
  return { majority, maxCount };
}

export function scoreIntraModelStability(input: {
  readonly modelProfileId: string;
  readonly modelLabel: string;
  readonly repeatCount: number;
  readonly temperatureUsed: number;
  readonly items: ReadonlyArray<{
    readonly itemId: string;
    readonly title: string;
    readonly expectedDecision?: GroundTruthBinaryLabel | null;
    readonly votes: readonly ConsistencyVote[];
    readonly totalCostUsd: number;
    readonly totalDurationMs: number;
  }>;
}): IntraModelStabilityReport {
  const rows: IntraModelItemStability[] = [];
  const unstableItemIds: string[] = [];
  const fleissMatrix: string[][] = [];
  const alphaUnits: (string | null)[][] = [];
  let pairwiseSum = 0;
  let totalCostUsd = 0;
  let totalDurationMs = 0;

  for (const item of input.items) {
    totalCostUsd += item.totalCostUsd;
    totalDurationMs += item.totalDurationMs;
    const { majority, maxCount } = pickMajority(item.votes);
    const flipCount = item.votes.length - maxCount;
    const isUnstable = flipCount > 0 || item.votes.includes('UNPARSEABLE');
    if (isUnstable) unstableItemIds.push(item.itemId);

    const r = item.votes.length;
    let agreePairs = 0;
    let totalPairs = 0;
    for (let i = 0; i < r; i++) {
      for (let j = i + 1; j < r; j++) {
        totalPairs += 1;
        if (item.votes[i] === item.votes[j] && item.votes[i] !== 'UNPARSEABLE') agreePairs += 1;
      }
    }
    const agreementRatio = totalPairs > 0 ? round4(agreePairs / totalPairs) : 1;
    pairwiseSum += agreementRatio;
    fleissMatrix.push([...item.votes]);
    alphaUnits.push(item.votes.map((v) => (v === 'UNPARSEABLE' ? null : v)));
    rows.push({
      itemId: item.itemId,
      title: item.title,
      expectedDecision: item.expectedDecision ?? null,
      votes: item.votes,
      majorityDecision: majority,
      flipCount,
      agreementRatio,
      isUnstable,
    });
  }

  const n = rows.length;
  const stableCount = rows.filter((r) => !r.isUnstable).length;
  return {
    modelProfileId: input.modelProfileId,
    modelLabel: input.modelLabel,
    repeatCount: input.repeatCount,
    temperatureUsed: input.temperatureUsed,
    evaluatedItems: n,
    exactStabilityRate: n > 0 ? round4(stableCount / n) : 0,
    meanPairwiseAgreement: n > 0 ? round4(pairwiseSum / n) : 0,
    fleissKappa: computeFleissKappa(fleissMatrix),
    krippendorffAlpha: computeKrippendorffAlphaNominal(alphaUnits),
    unstableItemIds,
    totalCostUsd: Math.round(totalCostUsd * 1_000_000) / 1_000_000,
    totalDurationMs: Math.round(totalDurationMs),
    items: rows,
  };
}

export function scoreInterModelMatrix(input: {
  readonly profiles: ReadonlyArray<{ readonly id: string; readonly label: string; readonly provider: string; readonly peerClass: string }>;
  readonly items: ReadonlyArray<{
    readonly itemId: string;
    readonly title: string;
    readonly expectedDecision?: GroundTruthBinaryLabel | null;
    readonly votesByModel: Readonly<Record<string, { readonly decision: ConsistencyVote; readonly costUsd: number; readonly durationMs: number }>>;
  }>;
}): InterModelMatrixReport {
  const peerCheck = assertSamePeerClass(input.profiles);
  const fleissMatrix: string[][] = [];
  const alphaUnits: (string | null)[][] = [];
  const disagreementItemIds: string[] = [];
  const itemRows: InterModelItemDisagreement[] = [];

  for (const item of input.items) {
    const rowVotes: ConsistencyVote[] = [];
    const decMap: Record<string, ConsistencyVote> = {};
    for (const p of input.profiles) {
      const v = item.votesByModel[p.id]?.decision ?? 'UNPARSEABLE';
      decMap[p.id] = v;
      rowVotes.push(v);
    }
    const { majority } = pickMajority(rowVotes);
    const validVotes = rowVotes.filter((v) => v !== 'UNPARSEABLE');
    const isUnanimous = validVotes.length === input.profiles.length && new Set(validVotes).size === 1;
    if (!isUnanimous) disagreementItemIds.push(item.itemId);
    fleissMatrix.push(rowVotes);
    alphaUnits.push(rowVotes.map((v) => (v === 'UNPARSEABLE' ? null : v)));
    itemRows.push({ itemId: item.itemId, title: item.title, expectedDecision: item.expectedDecision ?? null, decisionsByModel: decMap, isUnanimous, majorityDecision: majority });
  }

  const pairwiseMatrix: InterModelPairwiseEntry[] = [];
  for (let i = 0; i < input.profiles.length; i++) {
    for (let j = i + 1; j < input.profiles.length; j++) {
      const a = input.profiles[i]!;
      const b = input.profiles[j]!;
      const pairs: BinaryDecisionPair[] = [];
      let disagree = 0;
      for (const row of itemRows) {
        const va = row.decisionsByModel[a.id];
        const vb = row.decisionsByModel[b.id];
        if ((va === 'INCLUDE' || va === 'EXCLUDE') && (vb === 'INCLUDE' || vb === 'EXCLUDE')) {
          pairs.push({ recordId: row.itemId, referenceDecision: va, testDecision: vb });
          if (va !== vb) disagree += 1;
        }
      }
      const report = computeBinaryAgreement(pairs);
      pairwiseMatrix.push({
        modelAId: a.id, modelALabel: a.label, modelBId: b.id, modelBLabel: b.label,
        comparedCount: pairs.length, percentAgreement: report.percentAgreement, cohensKappa: report.cohensKappa, disagreementCount: disagree,
      });
    }
  }

  let totalCostUsd = 0;
  const modelScoreboard: InterModelScoreEntry[] = input.profiles.map((p) => {
    let parseErrors = 0;
    let includeCount = 0;
    let excludeCount = 0;
    let costSum = 0;
    let durSum = 0;
    const gtPairs: BinaryDecisionPair[] = [];
    for (const item of input.items) {
      const rec = item.votesByModel[p.id];
      const dec = rec?.decision ?? 'UNPARSEABLE';
      if (rec) { costSum += rec.costUsd; durSum += rec.durationMs; }
      if (dec === 'INCLUDE') includeCount += 1;
      else if (dec === 'EXCLUDE') excludeCount += 1;
      else parseErrors += 1;
      if ((dec === 'INCLUDE' || dec === 'EXCLUDE') && item.expectedDecision) {
        gtPairs.push({ recordId: item.itemId, referenceDecision: item.expectedDecision, testDecision: dec });
      }
    }
    totalCostUsd += costSum;
    const gtReport = gtPairs.length > 0 ? computeBinaryAgreement(gtPairs) : null;
    const nItems = input.items.length;
    return {
      modelProfileId: p.id, modelLabel: p.label, provider: p.provider, peerClass: p.peerClass,
      evaluatedCount: nItems, parseErrors, includeCount, excludeCount,
      recallVsGroundTruth: gtReport ? gtReport.sensitivityRecall : null,
      precisionVsGroundTruth: gtReport ? gtReport.precisionPpv : null,
      f1VsGroundTruth: gtReport ? gtReport.f1Score : null,
      totalCostUsd: Math.round(costSum * 1_000_000) / 1_000_000,
      meanDurationMs: nItems > 0 ? Math.round(durSum / nItems) : 0,
    };
  });

  const n = itemRows.length;
  return {
    modelProfileIds: input.profiles.map((p) => p.id),
    samePeerClassEligible: peerCheck.ok,
    peerClassSummary: peerCheck.ok ? `Same peer class (${peerCheck.value})` : peerCheck.error,
    evaluatedItems: n,
    unanimousAgreementRate: n > 0 ? round4((n - disagreementItemIds.length) / n) : 0,
    fleissKappa: computeFleissKappa(fleissMatrix),
    krippendorffAlpha: computeKrippendorffAlphaNominal(alphaUnits),
    pairwiseMatrix,
    modelScoreboard,
    disagreementItemIds,
    items: itemRows,
    totalCostUsd: Math.round(totalCostUsd * 1_000_000) / 1_000_000,
  };
}
