import type {
  CriterionViolationStatus,
  QuoteCheckResult,
  QuoteCriterionCode,
  QuoteMatchType,
} from './quote-types';
export {
  matchEllipsisQuote,
  splitQuoteIntoEllipsisSegments,
  stripOuterQuoteMarks,
  trimBoundaryEllipses,
} from './ellipsis-quote-matcher';
import { matchEllipsisQuote, stripOuterQuoteMarks, trimBoundaryEllipses } from './ellipsis-quote-matcher';
export { normalizeTextForQuoteMatch, extractWordTokens, computeQuoteTokenSetRatio } from './quote-text-normalizer';
import { normalizeTextForQuoteMatch, extractWordTokens } from './quote-text-normalizer';
export { normalizeLatex } from './quote-latex-normalizer';
import { normalizeLatex } from './quote-latex-normalizer';
import { computeWordLcs } from './quote-lcs';
import {
  buildSrcWordIndex,
  matchCompactQuote,
  matchGapTolerantQuote,
  resolveGlobalWordRangeOffsets,
} from './quote-compact-matcher';
import { matchTableCellsQuote } from './quote-table-matcher';

export interface QuoteSourcePage {
  readonly pageNumber: number;
  readonly text: string;
}

export function extractPagesFromFullText(sourceText: string): readonly QuoteSourcePage[] {
  const pageRegex = /\[Page\s+(\d+)\]/gi;
  const matches = [...sourceText.matchAll(pageRegex)];
  if (matches.length === 0) return [];
  const pages: QuoteSourcePage[] = [];
  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i]!;
    const pageNum = Number.parseInt(m[1]!, 10);
    const start = m.index! + m[0]!.length;
    const end = i + 1 < matches.length ? matches[i + 1]!.index! : sourceText.length;
    pages.push({ pageNumber: pageNum, text: sourceText.slice(start, end) });
  }
  return pages;
}

export interface QuoteMatchResult {
  readonly matchType: QuoteMatchType;
  readonly similarityScore: number;
  readonly page: number | null;
  readonly quoteVerified: boolean;
  readonly matchStart?: number | null;
  readonly matchEnd?: number | null;
}

function findExactOffsetsInPage(pageText: string, quote: string): { start: number; end: number } | null {
  const idx = pageText.toLowerCase().indexOf(quote.toLowerCase());
  if (idx !== -1) {
    return { start: idx, end: idx + quote.length };
  }
  return null;
}

export function matchQuoteInFullText(params: {
  readonly quote: string;
  readonly sourceText: string;
  readonly location?: string;
  readonly pages?: readonly QuoteSourcePage[];
  readonly isNormalizedAttempt?: boolean;
}): QuoteMatchResult {
  const trimmed = params.quote.trim();
  if (!trimmed) {
    return { matchType: 'UNVERIFIED', similarityScore: 0, page: null, quoteVerified: false };
  }
  const cleaned = trimBoundaryEllipses(stripOuterQuoteMarks(trimmed));
  if (!cleaned) {
    return { matchType: 'UNVERIFIED', similarityScore: 0, page: null, quoteVerified: false };
  }

  const pages = params.pages && params.pages.length > 0
    ? params.pages
    : extractPagesFromFullText(params.sourceText);
  let cleanSource = params.sourceText.replace(/\[Page\s+\d+\]/gi, ' ');
  if (!cleanSource.trim() && pages.length > 0) {
    cleanSource = pages.map((p) => p.text).join('\n');
  }
  const normQuote = normalizeTextForQuoteMatch(cleaned);
  const normSource = normalizeTextForQuoteMatch(cleanSource);
  if (!normQuote || !normSource) {
    return { matchType: 'UNVERIFIED', similarityScore: 0, page: null, quoteVerified: false };
  }

  const { srcWords, srcPages, pageMetaByNum } = buildSrcWordIndex(pages, normSource);
  const resolveOffsets = (pageNum: number | null, wordStart: number, wordCount: number) =>
    resolveGlobalWordRangeOffsets({
      pageMetaByNum, pageNum, cleanSource, srcWords, globalWordStart: wordStart, wordCount,
    });

  const ellipsisMatch = matchEllipsisQuote({
    quote: trimmed,
    srcWords,
    srcPages,
    hasPages: pages.length > 0,
  });
  if (ellipsisMatch) {
    const offsets = resolveOffsets(
      ellipsisMatch.page,
      ellipsisMatch.matchedWordStart,
      ellipsisMatch.matchedWordEnd - ellipsisMatch.matchedWordStart
    );
    return {
      matchType: ellipsisMatch.matchType,
      similarityScore: ellipsisMatch.similarityScore,
      page: ellipsisMatch.page,
      quoteVerified: ellipsisMatch.quoteVerified,
      matchStart: offsets.start,
      matchEnd: offsets.end,
    };
  }

  const quoteWords = extractWordTokens(normQuote);
  const M = quoteWords.length;
  if (M === 0 || srcWords.length === 0) {
    return { matchType: 'UNVERIFIED', similarityScore: 0, page: null, quoteVerified: false };
  }

  for (let i = 0; i <= srcWords.length - M; i += 1) {
    let exact = true;
    for (let j = 0; j < M; j += 1) {
      if (srcWords[i + j] !== quoteWords[j]) {
        exact = false;
        break;
      }
    }
    if (exact) {
      const pageNum = srcPages[i]!;
      const pageObj = pageNum !== null ? pages.find((p) => p.pageNumber === pageNum) : null;
      const offsets = (pageObj ? findExactOffsetsInPage(pageObj.text, cleaned) : null)
        ?? resolveOffsets(pageNum, i, M);
      return {
        matchType: 'EXACT',
        similarityScore: 1,
        page: pageNum,
        quoteVerified: true,
        matchStart: offsets.start,
        matchEnd: offsets.end,
      };
    }
  }

  const quoteNumbers = quoteWords.filter((w) => /\d/.test(w));
  const quoteWordsSet = new Set(quoteWords);
  const minW = Math.max(1, Math.floor(M * 0.8));
  const maxW = Math.ceil(M * 1.2);
  let bestSim = 0;
  let bestPage: number | null = null;
  let bestI = 0;
  let bestW = 0;

  for (let i = 0; i <= srcWords.length - minW; i += 1) {
    if (
      !quoteWordsSet.has(srcWords[i]!) &&
      !quoteWordsSet.has(srcWords[i + 1] ?? '') &&
      !quoteWordsSet.has(srcWords[i + 2] ?? '')
    ) {
      continue;
    }

    const maxLen = Math.min(maxW, srcWords.length - i);
    for (let W = minW; W <= maxLen; W += 1) {
      if (
        quoteNumbers.length > 0 &&
        !quoteNumbers.every((num) => {
          for (let k = 0; k < W; k += 1) if (srcWords[i + k] === num) return true;
          return false;
        })
      ) continue;

      let inSet = 0;
      for (let k = 0; k < W; k += 1) {
        if (quoteWordsSet.has(srcWords[i + k]!)) inSet += 1;
      }
      if (inSet < Math.ceil(0.45 * (M + W))) continue;

      const lcs = computeWordLcs(quoteWords, srcWords, i, W);
      const sim = Math.max((2 * lcs) / (M + W), lcs / Math.max(M, W));
      if (sim >= 0.90 && sim > bestSim) {
        bestSim = sim;
        bestPage = srcPages[i]!;
        bestI = i;
        bestW = W;
      }
    }
  }

  if (bestSim >= 0.90) {
    const offsets = resolveOffsets(bestPage, bestI, bestW);
    return {
      matchType: 'FUZZY',
      similarityScore: Math.round(bestSim * 10000) / 10000,
      page: bestPage,
      quoteVerified: true,
      matchStart: offsets.start,
      matchEnd: offsets.end,
    };
  }

  if (!params.isNormalizedAttempt) {
    const latexQuote = normalizeLatex(cleaned);
    const latexCleanSource = normalizeLatex(cleanSource);
    if (latexQuote !== cleaned || latexCleanSource !== cleanSource) {
      const latexPages = pages.map((p) => ({ ...p, text: normalizeLatex(p.text) }));
      const latexMatch = matchQuoteInFullText({
        quote: latexQuote,
        sourceText: latexCleanSource,
        location: params.location,
        pages: latexPages,
        isNormalizedAttempt: true,
      });
      if (latexMatch.quoteVerified) {
        const reuse = latexCleanSource === cleanSource;
        return {
          ...latexMatch,
          matchType: 'NORMALISED',
          matchStart: reuse ? latexMatch.matchStart : null,
          matchEnd: reuse ? latexMatch.matchEnd : null,
        };
      }
    }
  }

  const compactMatch = matchCompactQuote(cleaned, pages);
  if (compactMatch) {
    return compactMatch;
  }

  const gapMatch = matchGapTolerantQuote(cleaned, params.sourceText, pages);
  if (gapMatch) {
    return gapMatch;
  }

  const tableMatch = matchTableCellsQuote({
    quote: cleaned,
    pages,
    location: params.location,
  });
  if (tableMatch) {
    return tableMatch;
  }

  const isVisual = params.location && /\b(table|fig(ure)?)\b/i.test(params.location);
  return {
    matchType: isVisual ? 'CHECK_IN_PDF_VISUAL' : 'UNVERIFIED',
    similarityScore: Math.round(bestSim * 10000) / 10000,
    page: bestPage,
    quoteVerified: false,
  };
}

export function findPageForQuote(params: {
  readonly quote: string; readonly sourceText: string; readonly pages?: readonly QuoteSourcePage[];
}): number | null {
  const result = matchQuoteInFullText({ quote: params.quote, sourceText: params.sourceText, pages: params.pages });
  return result.quoteVerified ? result.page : null;
}

export function verifyQuoteAgainstSource(params: {
  readonly criterionCode: QuoteCriterionCode; readonly status: CriterionViolationStatus;
  readonly quote: string; readonly location?: string; readonly sourceText: string;
  readonly pages?: readonly QuoteSourcePage[];
}): QuoteCheckResult {
  const trimmedQuote = params.quote.trim();
  const locProp = params.location !== undefined ? { location: params.location } : {};
  if (params.status === 'NOT_VIOLATED' && trimmedQuote.length === 0) {
    return {
      criterionCode: params.criterionCode, quote: params.quote, ...locProp,
      quoteVerified: true, matchType: 'NOT_REQUIRED', similarityScore: 1, page: null,
    };
  }
  const match = matchQuoteInFullText({
    quote: params.quote, sourceText: params.sourceText, location: params.location, pages: params.pages,
  });
  return {
    criterionCode: params.criterionCode, quote: params.quote, ...locProp,
    quoteVerified: match.quoteVerified, matchType: match.matchType,
    similarityScore: match.similarityScore, page: match.page,
    matchStart: match.matchStart, matchEnd: match.matchEnd,
  };
}
