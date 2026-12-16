import { extractWordTokens, normalizeTextForQuoteMatch, toCompactMatchString } from './quote-text-normalizer';
import type { QuoteMatchResult, QuoteSourcePage } from './quote-verifier';

export interface CompactCharMap {
  readonly compact: string;
  readonly charIndices: readonly number[];
}

export function buildCompactCharMap(rawText: string): CompactCharMap {
  const charIndices: number[] = [];
  let compact = '';
  const regex = /[\p{L}\p{N}]/u;

  for (let i = 0; i < rawText.length; ) {
    const cp = rawText.codePointAt(i)!;
    const rawCh = String.fromCodePoint(cp);
    const step = rawCh.length;
    if (rawCh !== '\u00BC' && rawCh !== '\u00AD') {
      const normPiece = (rawCh === '\u0D75' ? 'ff' : rawCh.normalize('NFKC')).toLowerCase();
      for (let k = 0; k < normPiece.length; k += 1) {
        const ch = normPiece[k]!;
        if (regex.test(ch)) {
          compact += ch;
          charIndices.push(i);
        }
      }
    }
    i += step;
  }

  return { compact, charIndices };
}

export function resolveWordWindowOffsetsInPage(
  pageText: string,
  pageWords: readonly string[],
  localWordStart: number,
  localWordCount: number
): { readonly start: number; readonly end: number } | null {
  if (localWordCount <= 0 || localWordStart < 0 || localWordStart + localWordCount > pageWords.length) {
    return null;
  }
  let compactStart = 0;
  for (let i = 0; i < localWordStart; i += 1) {
    compactStart += pageWords[i]!.length;
  }
  let compactLen = 0;
  for (let i = localWordStart; i < localWordStart + localWordCount; i += 1) {
    compactLen += pageWords[i]!.length;
  }
  const { charIndices } = buildCompactCharMap(pageText);
  if (compactLen <= 0 || compactStart + compactLen > charIndices.length) {
    return null;
  }
  const start = charIndices[compactStart]!;
  const endIdx = charIndices[compactStart + compactLen - 1]!;
  const end = endIdx + String.fromCodePoint(pageText.codePointAt(endIdx)!).length;
  return { start, end };
}

export interface PageWordSpanMeta {
  readonly pageNumber: number;
  readonly text: string;
  readonly words: readonly string[];
  readonly globalStart: number;
}

export interface SrcWordIndex {
  readonly srcWords: readonly string[];
  readonly srcPages: ReadonlyArray<number | null>;
  readonly pageMetaByNum: ReadonlyMap<number, PageWordSpanMeta>;
}

export function buildSrcWordIndex(
  pages: readonly QuoteSourcePage[],
  normSource: string
): SrcWordIndex {
  const srcWords: string[] = [];
  const srcPages: Array<number | null> = [];
  const pageMetaByNum = new Map<number, PageWordSpanMeta>();
  if (pages.length > 0) {
    for (const page of pages) {
      const globalStart = srcWords.length;
      const words = extractWordTokens(normalizeTextForQuoteMatch(page.text));
      pageMetaByNum.set(page.pageNumber, { pageNumber: page.pageNumber, text: page.text, words, globalStart });
      for (const w of words) {
        srcWords.push(w);
        srcPages.push(page.pageNumber);
      }
    }
  } else {
    for (const w of extractWordTokens(normSource)) {
      srcWords.push(w);
      srcPages.push(null);
    }
  }
  return { srcWords, srcPages, pageMetaByNum };
}

export function resolveGlobalWordRangeOffsets(params: {
  readonly pageMetaByNum: ReadonlyMap<number, PageWordSpanMeta>;
  readonly pageNum: number | null;
  readonly cleanSource: string;
  readonly srcWords: readonly string[];
  readonly globalWordStart: number;
  readonly wordCount: number;
}): { readonly start: number | null; readonly end: number | null } {
  const { pageMetaByNum, pageNum, cleanSource, srcWords, globalWordStart, wordCount } = params;
  if (pageNum !== null) {
    const meta = pageMetaByNum.get(pageNum);
    if (!meta) return { start: null, end: null };
    const localStart = globalWordStart - meta.globalStart;
    const clampedCount = Math.min(wordCount, meta.words.length - localStart);
    return resolveWordWindowOffsetsInPage(meta.text, meta.words, localStart, clampedCount) ?? { start: null, end: null };
  }
  return resolveWordWindowOffsetsInPage(cleanSource, srcWords, globalWordStart, wordCount) ?? { start: null, end: null };
}

export function matchCompactQuoteOnPage(
  quote: string,
  pageText: string,
  pageNumber: number | null
): QuoteMatchResult | null {
  const rawSegments = quote.split(/\.{3,}|…/);
  const segments: string[] = [];

  for (const seg of rawSegments) {
    const compactSeg = toCompactMatchString(seg);
    if (!compactSeg) continue;
    if (compactSeg.length < 25) {
      return null;
    }
    segments.push(compactSeg);
  }

  if (segments.length === 0) return null;

  const { compact, charIndices } = buildCompactCharMap(pageText);
  if (!compact) return null;

  let currentSearchPos = 0;
  let firstMatchCompactStart = -1;
  let lastMatchCompactEnd = -1;

  for (const seg of segments) {
    const idx = compact.indexOf(seg, currentSearchPos);
    if (idx === -1) {
      return null;
    }
    if (firstMatchCompactStart === -1) {
      firstMatchCompactStart = idx;
    }
    lastMatchCompactEnd = idx + seg.length;
    currentSearchPos = lastMatchCompactEnd;
  }

  const matchStart = charIndices[firstMatchCompactStart]!;
  const matchEnd = charIndices[lastMatchCompactEnd - 1]! + 1;

  return {
    matchType: 'NORMALISED',
    similarityScore: 1,
    page: pageNumber,
    quoteVerified: true,
    matchStart,
    matchEnd,
  };
}

function hasValidGapInterruption(interveningText: string): boolean {
  if (/\[Page\s+\d+\]/i.test(interveningText)) {
    return true;
  }
  if (/(?:^|\n)\s*(?:Fig(?:\.|ure)?|Table)\b/i.test(interveningText)) {
    return true;
  }
  const lines = interveningText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    if (line.length >= 8 && line.length <= 100 && /^[A-Z0-9\s.,–-]+$/.test(line)) {
      return true;
    }
  }
  return false;
}

export function matchGapTolerantQuote(
  quote: string,
  fullText: string,
  pages: readonly QuoteSourcePage[]
): QuoteMatchResult | null {
  if (/\.{3,}|…/.test(quote)) return null;

  const rawClauses = quote
    .split(/[,;.]/)
    .map((c) => c.trim())
    .filter(Boolean);

  if (rawClauses.length < 2) return null;

  const mergedClauses: string[] = [];
  let buffer = '';

  for (const clause of rawClauses) {
    const combined = buffer ? `${buffer}, ${clause}` : clause;
    if (toCompactMatchString(combined).length < 25) {
      buffer = combined;
    } else {
      mergedClauses.push(combined);
      buffer = '';
    }
  }

  if (buffer) {
    if (mergedClauses.length === 0) return null;
    const last = mergedClauses.pop()!;
    mergedClauses.push(`${last}, ${buffer}`);
  }

  if (mergedClauses.length < 2) return null;

  const firstClause = mergedClauses[0]!;
  const firstCompact = toCompactMatchString(firstClause);

  const { compact, charIndices } = buildCompactCharMap(fullText);
  if (!compact) return null;

  let searchPos = 0;
  const clauseSpans: Array<{ start: number; end: number }> = [];

  for (const clause of mergedClauses) {
    const clauseCompact = toCompactMatchString(clause);
    const idx = compact.indexOf(clauseCompact, searchPos);
    if (idx === -1) return null;
    const clauseEnd = idx + clauseCompact.length;
    clauseSpans.push({ start: idx, end: clauseEnd });
    searchPos = clauseEnd;
  }

  for (let i = 0; i < clauseSpans.length - 1; i += 1) {
    const curr = clauseSpans[i]!;
    const next = clauseSpans[i + 1]!;
    const origStart = charIndices[curr.end - 1]! + 1;
    const origEnd = charIndices[next.start]!;
    const gapLength = origEnd - origStart;

    if (gapLength > 600) {
      return null;
    }

    const intervening = fullText.slice(origStart, origEnd);
    if (!hasValidGapInterruption(intervening)) {
      return null;
    }
  }

  const firstSpan = clauseSpans[0]!;
  const lastSpan = clauseSpans[clauseSpans.length - 1]!;
  const startChar = charIndices[firstSpan.start]!;
  const endChar = charIndices[lastSpan.end - 1]! + 1;

  let matchedPage: number | null = null;
  if (pages.length > 0) {
    for (const p of pages) {
      if (toCompactMatchString(p.text).includes(firstCompact)) {
        matchedPage = p.pageNumber;
        break;
      }
    }
  }

  return {
    matchType: 'NORMALISED',
    similarityScore: 1,
    page: matchedPage,
    quoteVerified: true,
    matchStart: startChar,
    matchEnd: endChar,
  };
}

export function matchCompactQuote(
  quote: string,
  pages: readonly QuoteSourcePage[]
): QuoteMatchResult | null {
  for (const page of pages) {
    const res = matchCompactQuoteOnPage(quote, page.text, page.pageNumber);
    if (res) return res;
  }
  return null;
}

