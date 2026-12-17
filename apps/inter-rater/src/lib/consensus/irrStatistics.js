export function round4(value) {
  return Math.round(value * 10000) / 10000;
}

export function incrementCount(map, key) {
  map.set(key, (map.get(key) ?? 0) + 1);
}

/**
 * Exact two-rater Cohen's kappa over pairs `{ referenceDecision, testDecision }`.
 */
export function computeCohenKappa(pairs) {
  const n = pairs.length;
  if (n === 0) return null;

  let agree = 0;
  const countsA = new Map();
  const countsB = new Map();

  for (const pair of pairs) {
    const a = String(pair.referenceDecision).trim().toUpperCase();
    const b = String(pair.testDecision).trim().toUpperCase();
    if (a === b) agree += 1;
    incrementCount(countsA, a);
    incrementCount(countsB, b);
  }

  const po = agree / n;
  let pe = 0;
  for (const [label, cA] of countsA.entries()) {
    const cB = countsB.get(label) ?? 0;
    pe += (cA / n) * (cB / n);
  }

  const denom = 1 - pe;
  if (denom <= 1e-12) return null;
  return round4((po - pe) / denom);
}

/**
 * Exact Fleiss' kappa across N subjects rated by k >= 2 raters (matches @slr-magic/workbench).
 */
export function computeFleissKappa(matrix) {
  const n = matrix.length;
  if (n === 0) return null;
  const k = matrix[0].length;
  if (k < 2) return null;

  const categoryTotals = new Map();
  let pBarSum = 0;

  for (const row of matrix) {
    if (row.length !== k) return null;
    const rowCounts = new Map();
    for (const label of row) {
      incrementCount(rowCounts, label);
      incrementCount(categoryTotals, label);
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
 * Exact nominal Krippendorff's alpha supporting missing (null) ratings (matches @slr-magic/workbench).
 */
export function computeKrippendorffAlphaNominal(units) {
  let pairableTokens = 0;
  let observedDisagreeNumerator = 0;
  const globalCounts = new Map();

  for (const unit of units) {
    const valid = unit.filter((v) => v !== null && String(v).trim().length > 0);
    const m = valid.length;
    if (m < 2) continue;

    pairableTokens += m;
    const counts = new Map();
    for (const val of valid) {
      incrementCount(counts, val);
      incrementCount(globalCounts, val);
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
