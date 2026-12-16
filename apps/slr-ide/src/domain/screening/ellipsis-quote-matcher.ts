import type { QuoteMatchResult } from './quote-verifier';
import { extractWordTokens, normalizeTextForQuoteMatch } from './quote-verifier';

export function stripOuterQuoteMarks(raw: string): string {
  let s = raw.trim();
  const pairs: ReadonlyArray<readonly [string, string]> = [
    ['"', '"'],
    ["'", "'"],
    ['\u201C', '\u201D'], // “ ”
    ['\u2018', '\u2019'], // ‘ ’
    ['`', '`'],
  ];
  let changed = true;
  while (changed && s.length >= 2) {
    changed = false;
    for (const [open, close] of pairs) {
      if (s.startsWith(open) && s.endsWith(close)) {
        s = s.slice(open.length, s.length - close.length).trim();
        changed = true;
        break;
      }
    }
  }
  return s;
}

export function trimBoundaryEllipses(raw: string): string {
  let s = raw.trim();
  const leading = /^(?:\[\s*(?:\.{2,}|…)\s*\]|\(\s*(?:\.{2,}|…)\s*\)|\.{2,}|…)\s*/u;
  const trailing = /\s*(?:\[\s*(?:\.{2,}|…)\s*\]|\(\s*(?:\.{2,}|…)\s*\)|\.{2,}|…)$/u;
  let changed = true;
  while (changed) {
    changed = false;
    const s1 = s.replace(leading, '').trim();
    const s2 = s1.replace(trailing, '').trim();
    if (s2 !== s) {
      s = s2;
      changed = true;
    }
  }
  return s;
}

export function splitQuoteIntoEllipsisSegments(raw: string): readonly string[] {
  const unwrapped = stripOuterQuoteMarks(raw);
  const trimmed = trimBoundaryEllipses(unwrapped);
  if (!trimmed) return [];
  const splitter = /\s*(?:\[\s*(?:\.{2,}|…)\s*\]|\(\s*(?:\.{2,}|…)\s*\)|\.{2,}|…)\s*/gu;
  return trimmed
    .split(splitter)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

const MAX_LCS_DIM = 512;
const prevLcsArr = new Int32Array(MAX_LCS_DIM);
const currLcsArr = new Int32Array(MAX_LCS_DIM);

function wordLcs(a: readonly string[], b: readonly string[], bOffset: number, bLen: number): number {
  const m = a.length;
  const n = Math.min(bLen, MAX_LCS_DIM - 1);
  prevLcsArr.fill(0, 0, n + 1);
  currLcsArr.fill(0, 0, n + 1);
  for (let i = 1; i <= m; i += 1) {
    const aWord = a[i - 1];
    for (let j = 1; j <= n; j += 1) {
      if (aWord === b[bOffset + j - 1]) {
        currLcsArr[j] = prevLcsArr[j - 1]! + 1;
      } else {
        const p = prevLcsArr[j]!;
        const c = currLcsArr[j - 1]!;
        currLcsArr[j] = p > c ? p : c;
      }
    }
    for (let j = 0; j <= n; j += 1) {
      prevLcsArr[j] = currLcsArr[j]!;
      currLcsArr[j] = 0;
    }
  }
  return prevLcsArr[n]!;
}

interface SegmentMatch {
  readonly start: number;
  readonly end: number;
  readonly sim: number;
  readonly page: number | null;
}

function matchSegmentInWords(
  segmentWords: readonly string[],
  srcWords: readonly string[],
  searchOffset: number,
  srcPages: ReadonlyArray<number | null>
): SegmentMatch | null {
  const M = segmentWords.length;

  // 1. Exact match check
  for (let i = searchOffset; i <= srcWords.length - M; i += 1) {
    let exact = true;
    for (let j = 0; j < M; j += 1) {
      if (srcWords[i + j] !== segmentWords[j]) {
        exact = false;
        break;
      }
    }
    if (exact) {
      return { start: i, end: i + M, sim: 1, page: srcPages[i] ?? null };
    }
  }

  // 2. Fuzzy sliding window check
  const quoteNumbers = segmentWords.filter((w) => /\d/.test(w));
  const minW = Math.max(1, Math.floor(M * 0.8));
  const maxW = Math.ceil(M * 1.2);
  let bestSim = 0;
  let bestRange: SegmentMatch | null = null;

  for (let i = searchOffset; i <= srcWords.length - minW; i += 1) {
    const maxLen = Math.min(maxW, srcWords.length - i);
    for (let W = minW; W <= maxLen; W += 1) {
      if (quoteNumbers.length > 0) {
        let hasAll = true;
        for (const num of quoteNumbers) {
          let foundNum = false;
          for (let k = 0; k < W; k += 1) {
            if (srcWords[i + k] === num) {
              foundNum = true;
              break;
            }
          }
          if (!foundNum) {
            hasAll = false;
            break;
          }
        }
        if (!hasAll) continue;
      }
      const lcs = wordLcs(segmentWords, srcWords, i, W);
      const sim = Math.max((2 * lcs) / (M + W), lcs / Math.max(M, W));
      if (sim >= 0.90 && sim > bestSim) {
        bestSim = sim;
        bestRange = { start: i, end: i + W, sim, page: srcPages[i] ?? null };
      }
    }
  }

  return bestSim >= 0.90 ? bestRange : null;
}

export interface EllipsisQuoteMatchResult extends QuoteMatchResult {
  readonly matchedWordStart: number;
  readonly matchedWordEnd: number;
}

export function matchEllipsisQuote(params: {
  readonly quote: string;
  readonly srcWords: readonly string[];
  readonly srcPages: ReadonlyArray<number | null>;
  readonly hasPages: boolean;
}): EllipsisQuoteMatchResult | null {
  const segments = splitQuoteIntoEllipsisSegments(params.quote);
  if (segments.length < 2) return null;

  let searchOffset = 0;
  const matchedRanges: SegmentMatch[] = [];

  for (let sIdx = 0; sIdx < segments.length; sIdx += 1) {
    const segText = segments[sIdx]!;
    const segWords = extractWordTokens(normalizeTextForQuoteMatch(segText));
    if (segWords.length === 0) return null;

    const matched = matchSegmentInWords(segWords, params.srcWords, searchOffset, params.srcPages);
    if (!matched) return null;

    if (sIdx > 0) {
      const prev = matchedRanges[sIdx - 1]!;
      const tokenGap = matched.start - prev.end;
      const prevPage = prev.page;
      const currPage = matched.page;
      const pageJump = prevPage !== null && currPage !== null ? Math.abs(currPage - prevPage) : 0;
      if (params.hasPages && (tokenGap > 500 || pageJump > 1)) {
        return null;
      }
    }

    matchedRanges.push(matched);
    searchOffset = matched.end;
  }

  const avgSim = matchedRanges.reduce((acc, m) => acc + m.sim, 0) / matchedRanges.length;
  return {
    matchType: 'ELLIPSIS',
    similarityScore: Math.round(avgSim * 10000) / 10000,
    page: matchedRanges[0]!.page,
    quoteVerified: true,
    matchedWordStart: matchedRanges[0]!.start,
    matchedWordEnd: matchedRanges[matchedRanges.length - 1]!.end,
  };
}
