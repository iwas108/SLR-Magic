import type { Stage3ItemKey } from './types';

export type { Stage3ItemKey };

export const STAGE3_ITEM_KEYS: readonly Stage3ItemKey[] = [
  'QA1',
  'QA2',
  'QA3',
  'QA4',
  'QA5',
  'QA6',
  'QA7',
  'QA8',
] as const;

export interface Stage3ScorePair {
  readonly scoreA: number;
  readonly scoreB: number;
}

export interface Stage3AgreementMetric {
  readonly n: number;
  readonly percentAgreement: number;
  readonly kappa: number | 'NA';
}

export interface Stage3ItemAgreementItem {
  readonly item: Stage3ItemKey;
  readonly n: number;
  readonly percentAgreement: number;
  readonly weightedKappa: number | 'NA';
}

export interface Stage3BandAgreementItem {
  readonly n: number;
  readonly percentAgreement: number;
  readonly kappa: number | 'NA';
}

export interface Stage3RecordAgreementDetail {
  readonly recordId: string;
  readonly item: string;
  readonly humanScore: string | number;
  readonly modelScore: string | number;
}

const QA_CATEGORIES = [0.0, 0.5, 1.0] as const;

function linearWeight(a: number, b: number, span = 1.0): number {
  if (span <= 0) return a === b ? 1.0 : 0;
  return Math.max(0, 1.0 - Math.abs(a - b) / span);
}

function round4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

function roundPercent(matches: number, total: number): number {
  return Math.round((matches / total) * 1000) / 10;
}

function incrementCount<K>(map: Map<K, number>, key: K): void {
  const current = map.get(key);
  map.set(key, current === undefined ? 1 : current + 1);
}

function getCount<K>(map: Map<K, number>, key: K): number {
  const val = map.get(key);
  return val === undefined ? 0 : val;
}

export function computeLinearWeightedKappa(
  pairs: readonly Stage3ScorePair[],
  allowedCategories?: readonly number[]
): Stage3AgreementMetric {
  const n = pairs.length;
  if (n === 0) {
    return { n: 0, percentAgreement: 0, kappa: 'NA' };
  }

  const categories =
    allowedCategories && allowedCategories.length > 0
      ? allowedCategories
      : QA_CATEGORIES;
  const span = Math.max(...categories) - Math.min(...categories);

  let exactMatches = 0;
  let totalObservedWeight = 0;
  const countA = new Map<number, number>();
  const countB = new Map<number, number>();

  for (const p of pairs) {
    if (p.scoreA === p.scoreB) exactMatches += 1;
    totalObservedWeight += linearWeight(p.scoreA, p.scoreB, span);
    incrementCount(countA, p.scoreA);
    incrementCount(countB, p.scoreB);
  }

  const percentAgreement = roundPercent(exactMatches, n);

  if (n < 2) {
    return { n, percentAgreement, kappa: 'NA' };
  }

  // Check if both raters only ever used a single category across all ratings
  const uniqueScores = new Set<number>();
  for (const p of pairs) {
    uniqueScores.add(p.scoreA);
    uniqueScores.add(p.scoreB);
  }
  if (uniqueScores.size <= 1) {
    return { n, percentAgreement, kappa: 'NA' };
  }

  const pO = totalObservedWeight / n;

  let pE = 0;
  for (const c1 of categories) {
    const p1 = getCount(countA, c1) / n;
    if (p1 === 0) continue;
    for (const c2 of categories) {
      const p2 = getCount(countB, c2) / n;
      if (p2 === 0) continue;
      pE += linearWeight(c1, c2, span) * p1 * p2;
    }
  }

  const rawKappa = (pO - pE) / (1.0 - pE);
  return {
    n,
    percentAgreement,
    kappa: round4(rawKappa),
  };
}

export interface Stage3StudyScores {
  readonly recordId: string;
  readonly humanScores: Partial<Record<Stage3ItemKey, number>>;
  readonly modelScores: Partial<Record<Stage3ItemKey, number>>;
}

export function computeStage3ItemAgreement(
  studies: readonly Stage3StudyScores[],
  itemKeys?: readonly Stage3ItemKey[],
  allowedScoresByKey?: Readonly<Record<string, readonly number[]>>
): readonly Stage3ItemAgreementItem[] {
  const keys = itemKeys && itemKeys.length > 0 ? itemKeys : STAGE3_ITEM_KEYS;
  return keys.map((key) => {
    const pairs: Stage3ScorePair[] = [];
    for (const s of studies) {
      const a = s.humanScores[key];
      const b = s.modelScores[key];
      if (a !== undefined && b !== undefined && !Number.isNaN(a) && !Number.isNaN(b)) {
        pairs.push({ scoreA: a, scoreB: b });
      }
    }
    const res = computeLinearWeightedKappa(pairs, allowedScoresByKey?.[key]);
    return {
      item: key,
      n: res.n,
      percentAgreement: res.percentAgreement,
      weightedKappa: res.kappa,
    };
  });
}

export function computeStage3BandAgreement(
  pairs: readonly { readonly humanBand: string; readonly modelBand: string }[]
): Stage3BandAgreementItem {
  const n = pairs.length;
  if (n === 0) {
    return { n: 0, percentAgreement: 0, kappa: 'NA' };
  }

  let exactMatches = 0;
  const countA = new Map<string, number>();
  const countB = new Map<string, number>();

  for (const p of pairs) {
    if (p.humanBand === p.modelBand) exactMatches += 1;
    incrementCount(countA, p.humanBand);
    incrementCount(countB, p.modelBand);
  }

  const percentAgreement = roundPercent(exactMatches, n);

  if (n < 2) {
    return { n, percentAgreement, kappa: 'NA' };
  }

  const uniqueBands = new Set<string>();
  for (const p of pairs) {
    uniqueBands.add(p.humanBand);
    uniqueBands.add(p.modelBand);
  }
  if (uniqueBands.size <= 1) {
    return { n, percentAgreement, kappa: 'NA' };
  }

  const pO = exactMatches / n;

  const allBands = ['HIGH', 'MODERATE', 'LOW'] as const;
  let pE = 0;
  for (const b of allBands) {
    const pA = getCount(countA, b) / n;
    const pB = getCount(countB, b) / n;
    pE += pA * pB;
  }

  const rawKappa = (pO - pE) / (1.0 - pE);
  return {
    n,
    percentAgreement,
    kappa: round4(rawKappa),
  };
}

export interface Stage3AgreementCsvMetadata {
  readonly protocolSemver?: string;
  readonly runIds?: readonly string[];
}

export function generateStage3AgreementCsv(
  items: readonly Stage3ItemAgreementItem[],
  bandItem?: Stage3BandAgreementItem,
  recordDetails?: readonly Stage3RecordAgreementDetail[],
  metadata?: Stage3AgreementCsvMetadata
): string {
  const lines: string[] = [];
  if (metadata) {
    if (metadata.protocolSemver) {
      lines.push(`# Protocol: v${metadata.protocolSemver}`);
    }
    if (metadata.runIds && metadata.runIds.length > 0) {
      lines.push(`# Run IDs: ${metadata.runIds.join(', ')}`);
    }
  }
  lines.push('item,n,percent_agreement,weighted_kappa');
  for (const it of items) {
    lines.push(`${it.item.toUpperCase()},${it.n},${it.percentAgreement},${it.weightedKappa}`);
  }
  if (bandItem) {
    lines.push(`QA_BAND,${bandItem.n},${bandItem.percentAgreement},${bandItem.kappa}`);
  }

  if (recordDetails && recordDetails.length > 0) {
    lines.push('');
    lines.push('record_id,item,human_score,model_score');
    for (const d of recordDetails) {
      lines.push(`${d.recordId},${d.item},${d.humanScore},${d.modelScore}`);
    }
  }

  return lines.join('\n') + '\n';
}
