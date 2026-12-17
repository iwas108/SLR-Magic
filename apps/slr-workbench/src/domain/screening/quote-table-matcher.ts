import type { QuoteMatchResult, QuoteSourcePage } from './quote-verifier';
import {
  extractWordTokens,
  normalizeTextForQuoteMatch,
} from './quote-text-normalizer';

export interface TableRegion {
  readonly pageNumber: number;
  readonly caption: string;
  readonly text: string;
  readonly startChar: number;
  readonly endChar: number;
}

/**
 * Heuristic for locating table regions on a page:
 * Starts at a line matching "Table <number|roman numeral>" and extends through
 * the table content up to the next body paragraph (two newlines followed by
 * capitalized sentence), the next table/figure caption, or the end of the page.
 */
export function extractTableRegionsFromPage(
  pageText: string,
  pageNumber: number
): readonly TableRegion[] {
  const tableRegex =
    /(?:^|\n)[ \t]*(Table\s+(?:[0-9]+|[IVXLCDM]+)[^\n]*)([\s\S]*?)(?=(?:\n[ \t]*\n[ \t]*[A-Z][a-z]|\n[ \t]*(?:Table|Figure|Fig\.)\s+(?:[0-9]+|[IVXLCDM]+)|$))/gi;

  const regions: TableRegion[] = [];
  const matches = [...pageText.matchAll(tableRegex)];

  for (const m of matches) {
    const fullMatch = m[0]!;
    const caption = m[1]!.trim();
    const matchIndex = m.index;
    const leadingWhitespaceLen = Math.max(0, fullMatch.indexOf(m[1]!));
    const startChar = matchIndex + leadingWhitespaceLen;
    const endChar = matchIndex + fullMatch.length;

    regions.push({
      pageNumber,
      caption,
      text: fullMatch.slice(leadingWhitespaceLen),
      startChar,
      endChar,
    });
  }

  return regions;
}

export function matchTableCellsQuote(params: {
  readonly quote: string;
  readonly pages: readonly QuoteSourcePage[];
  readonly location?: string;
}): QuoteMatchResult | null {
  const normQuote = normalizeTextForQuoteMatch(params.quote);
  const quoteTokens = extractWordTokens(normQuote);
  if (quoteTokens.length === 0) return null;

  const numberTokens = quoteTokens.filter((tok) => /\d/.test(tok));

  // Search each page's table regions
  for (const page of params.pages) {
    const regions = extractTableRegionsFromPage(page.text, page.pageNumber);
    for (const region of regions) {
      const normRegion = normalizeTextForQuoteMatch(region.text);
      const regionTokens = new Set(extractWordTokens(normRegion));

      // 1. Every number-bearing token must appear in the table region
      let allNumbersPresent = true;
      for (const numTok of numberTokens) {
        if (!regionTokens.has(numTok)) {
          allNumbersPresent = false;
          break;
        }
      }
      if (!allNumbersPresent) continue;

      // 2. >= 80% of word tokens must appear in the table region
      let matchedWords = 0;
      for (const tok of quoteTokens) {
        if (regionTokens.has(tok)) {
          matchedWords += 1;
        }
      }

      const ratio = matchedWords / quoteTokens.length;
      if (ratio >= 0.80) {
        return {
          matchType: 'TABLE_CELLS',
          similarityScore: Math.round(ratio * 10000) / 10000,
          page: region.pageNumber,
          quoteVerified: false, // Stays a visual check, never verified automatically
          matchStart: region.startChar,
          matchEnd: region.endChar,
        };
      }
    }
  }

  return null;
}
