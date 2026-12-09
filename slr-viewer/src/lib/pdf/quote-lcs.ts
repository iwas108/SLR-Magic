const MAX_LCS_DIM = 512;
const prevLcs = new Int32Array(MAX_LCS_DIM);
const currLcs = new Int32Array(MAX_LCS_DIM);

export function computeWordLcs(
  a: readonly string[],
  b: readonly string[],
  bOffset = 0,
  bLen = b.length
): number {
  const m = a.length;
  const n = Math.min(bLen, MAX_LCS_DIM - 1);
  prevLcs.fill(0, 0, n + 1);
  currLcs.fill(0, 0, n + 1);
  for (let i = 1; i <= m; i += 1) {
    const aWord = a[i - 1];
    for (let j = 1; j <= n; j += 1) {
      if (aWord === b[bOffset + j - 1]) {
        currLcs[j] = prevLcs[j - 1]! + 1;
      } else {
        const p = prevLcs[j]!;
        const c = currLcs[j - 1]!;
        currLcs[j] = p > c ? p : c;
      }
    }
    for (let j = 0; j <= n; j += 1) {
      prevLcs[j] = currLcs[j]!;
      currLcs[j] = 0;
    }
  }
  return prevLcs[n]!;
}
