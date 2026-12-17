import { computeWilsonCi95 } from '../validation/agreement-stats';
import { createMulberry32Prng, hashSeedToUint32 } from '../validation/sampling';

export interface SingleChoiceKappaResult {
  readonly n: number;
  readonly percentAgreement: number;
  readonly percentAgreementCi95: { readonly lower: number; readonly upper: number };
  readonly expectedAgreement: number;
  readonly kappa: number;
  readonly kappaCi95: { readonly lower: number; readonly upper: number } | null;
  readonly ci95Lower: number;
  readonly ci95Upper: number;
}

function computeRawKappa(pairs: ReadonlyArray<{ readonly raterA: string; readonly raterB: string }>): number {
  const n = pairs.length;
  let agreed = 0;
  const countsA = new Map<string, number>();
  const countsB = new Map<string, number>();
  const categories = new Set<string>();
  for (const p of pairs) {
    categories.add(p.raterA);
    categories.add(p.raterB);
    countsA.set(p.raterA, (countsA.get(p.raterA) ?? 0) + 1); // invariant-ok: frequency counter fallback to 0
    countsB.set(p.raterB, (countsB.get(p.raterB) ?? 0) + 1); // invariant-ok: frequency counter fallback to 0
    if (p.raterA === p.raterB) agreed += 1;
  }
  const pO = agreed / n;
  let pE = 0;
  for (const cat of categories) {
    pE += ((countsA.get(cat) ?? 0) / n) * ((countsB.get(cat) ?? 0) / n); // invariant-ok: probability marginal fallback to 0
  }
  return pE < 1 ? (pO - pE) / (1 - pE) : 1;
}

export function computeCategoricalKappaBootstrapCi95(
  pairs: ReadonlyArray<{ readonly raterA: string; readonly raterB: string }>,
  iterations = 1000,
  seed = 'slr-coding-kappa-bootstrap'
): { readonly lower: number; readonly upper: number } | null {
  const n = pairs.length;
  if (n === 0) return null;
  const rng = createMulberry32Prng(hashSeedToUint32(seed));
  const kappas: number[] = [];
  for (let b = 0; b < iterations; b += 1) {
    const resample: Array<{ raterA: string; raterB: string }> = [];
    for (let i = 0; i < n; i += 1) {
      resample.push(pairs[Math.floor(rng() * n)]!);
    }
    kappas.push(computeRawKappa(resample));
  }
  kappas.sort((a, b) => a - b);
  const lowIdx = Math.max(0, Math.floor(iterations * 0.025));
  const highIdx = Math.min(iterations - 1, Math.ceil(iterations * 0.975));
  return {
    lower: Math.round(Math.max(-1, Math.min(1, kappas[lowIdx]!)) * 10000) / 10000,
    upper: Math.round(Math.max(-1, Math.min(1, kappas[highIdx]!)) * 10000) / 10000,
  };
}

export function computeCohenKappaCategorical(
  pairs: ReadonlyArray<{ readonly raterA: string; readonly raterB: string }>,
  seed = 'slr-coding-kappa-bootstrap'
): SingleChoiceKappaResult {
  const n = pairs.length;
  if (n === 0) {
    return {
      n: 0,
      percentAgreement: 1,
      percentAgreementCi95: { lower: 1, upper: 1 },
      expectedAgreement: 1,
      kappa: 1,
      kappaCi95: { lower: 1, upper: 1 },
      ci95Lower: 1,
      ci95Upper: 1,
    };
  }

  let agreed = 0;
  const countsA = new Map<string, number>();
  const countsB = new Map<string, number>();
  const categories = new Set<string>();

  for (const p of pairs) {
    categories.add(p.raterA);
    categories.add(p.raterB);
    countsA.set(p.raterA, (countsA.get(p.raterA) ?? 0) + 1); // invariant-ok: frequency map counter initialization
    countsB.set(p.raterB, (countsB.get(p.raterB) ?? 0) + 1); // invariant-ok: frequency map counter initialization
    if (p.raterA === p.raterB) {
      agreed += 1;
    }
  }

  const pO = agreed / n;

  let pE = 0;
  for (const cat of categories) {
    const pA = (countsA.get(cat) ?? 0) / n; // invariant-ok: frequency map counter lookup
    const pB = (countsB.get(cat) ?? 0) / n; // invariant-ok: frequency map counter lookup
    pE += pA * pB;
  }

  const kappa = pE < 1 ? (pO - pE) / (1 - pE) : 1;
  const roundedKappa = Math.round(Math.max(-1, Math.min(1, kappa)) * 10000) / 10000;
  const wilson = computeWilsonCi95(agreed, n);
  const bootstrapKappa = computeCategoricalKappaBootstrapCi95(pairs, 1000, seed);

  return {
    n,
    percentAgreement: Math.round(pO * 10000) / 10000,
    percentAgreementCi95: wilson,
    expectedAgreement: Math.round(pE * 10000) / 10000,
    kappa: roundedKappa,
    kappaCi95: bootstrapKappa,
    ci95Lower: wilson.lower,
    ci95Upper: wilson.upper,
  };
}

export function computeJaccardSimilarity(
  setA: ReadonlySet<string>,
  setB: ReadonlySet<string>
): number {
  if (setA.size === 0 && setB.size === 0) {
    return 1;
  }
  let intersectionSize = 0;
  for (const item of setA) {
    if (setB.has(item)) {
      intersectionSize += 1;
    }
  }
  const unionSize = setA.size + setB.size - intersectionSize;
  return Math.round((intersectionSize / unionSize) * 10000) / 10000;
}

export interface MultiChoiceAgreementResult {
  readonly n: number;
  readonly meanJaccard: number;
  readonly perCodeKappa: Readonly<Record<string, number>>;
  readonly averageKappa: number;
}

export function computeMultiChoiceAgreement(
  pairs: ReadonlyArray<{
    readonly raterA: readonly string[];
    readonly raterB: readonly string[];
  }>,
  allCodes: readonly string[]
): MultiChoiceAgreementResult {
  const n = pairs.length;
  if (n === 0) {
    return {
      n: 0,
      meanJaccard: 1,
      perCodeKappa: {},
      averageKappa: 1,
    };
  }

  let totalJaccard = 0;
  for (const p of pairs) {
    const sA = new Set(p.raterA);
    const sB = new Set(p.raterB);
    totalJaccard += computeJaccardSimilarity(sA, sB);
  }
  const meanJaccard = Math.round((totalJaccard / n) * 10000) / 10000;

  const perCodeKappa: Record<string, number> = {};
  let kappaSum = 0;
  let codeCount = 0;

  for (const code of allCodes) {
    const binaryPairs = pairs.map((p) => ({
      raterA: p.raterA.includes(code) ? 'YES' : 'NO',
      raterB: p.raterB.includes(code) ? 'YES' : 'NO',
    }));
    const k = computeCohenKappaCategorical(binaryPairs).kappa;
    perCodeKappa[code] = k;
    kappaSum += k;
    codeCount += 1;
  }

  const averageKappa =
    codeCount > 0 ? Math.round((kappaSum / codeCount) * 10000) / 10000 : 1;

  return {
    n,
    meanJaccard,
    perCodeKappa,
    averageKappa,
  };
}

export interface FieldAgreementReportItem {
  readonly fieldId: string;
  readonly fieldType: string;
  readonly n: number;
  readonly percentAgreement: number;
  readonly percentAgreementCi95?: { readonly lower: number; readonly upper: number };
  readonly kappa: number;
  readonly kappaCi95?: { readonly lower: number; readonly upper: number } | null;
  readonly meanJaccard?: number;
  readonly flagLowAgreement: boolean;
  readonly agreementMeasure?: string;
}

export interface ExcludedIncompletePair {
  readonly recordId: string;
  readonly reason: string;
}

export function generateAgreementReportCsv(
  items: readonly FieldAgreementReportItem[],
  excludedIncomplete: readonly ExcludedIncompletePair[] = []
): string {
  const headers = [
    'field_id',
    'field_type',
    'n',
    'percent_agreement',
    'wilson_ci95_lower',
    'wilson_ci95_upper',
    'cohen_kappa',
    'kappa_bootstrap_ci95_lower',
    'kappa_bootstrap_ci95_upper',
    'mean_jaccard',
    'flag_low_agreement',
    'agreement_measure',
    'excluded_incomplete_count',
    'excluded_incomplete_reason',
  ];
  const lines: string[] = [headers.join(',')];
  const excludedCount = excludedIncomplete.length;
  const excludedReason =
    excludedCount > 0
      ? excludedIncomplete.map((e) => `${e.recordId}: ${e.reason}`).join(' | ')
      : '';

  for (const item of items) {
    const measure = item.agreementMeasure ?? (
      item.fieldType === 'single_choice'
        ? "Cohen's kappa (unweighted, categorical)"
        : item.fieldType === 'multi_choice'
          ? "Mean Jaccard and Average per-code Cohen's kappa"
          : item.fieldType === 'measurement'
            ? 'Normalized duration match (seconds)'
            : 'Unit-level paired attribute match'
    );
    const wilsonLower = item.percentAgreementCi95
      ? item.percentAgreementCi95.lower.toFixed(4)
      : '';
    const wilsonUpper = item.percentAgreementCi95
      ? item.percentAgreementCi95.upper.toFixed(4)
      : '';
    const kappaBootLower = item.kappaCi95
      ? item.kappaCi95.lower.toFixed(4)
      : '';
    const kappaBootUpper = item.kappaCi95
      ? item.kappaCi95.upper.toFixed(4)
      : '';

    lines.push(
      [
        JSON.stringify(item.fieldId),
        JSON.stringify(item.fieldType),
        item.n,
        (item.percentAgreement * 100).toFixed(1),
        wilsonLower,
        wilsonUpper,
        item.kappa.toFixed(4),
        kappaBootLower,
        kappaBootUpper,
        item.meanJaccard !== undefined ? item.meanJaccard.toFixed(4) : '',
        item.flagLowAgreement ? 'FLAG_KAPPA_UNDER_0_6' : 'OK',
        JSON.stringify(measure),
        excludedCount,
        JSON.stringify(excludedReason),
      ].join(',')
    );
  }

  return lines.join('\n');
}
