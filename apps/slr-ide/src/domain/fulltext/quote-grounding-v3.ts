import type { GroundingStatus, QuoteSpan } from '@slr-magic/contracts';
import { matchQuoteInFullText } from '../screening/quote-verifier';

export function formatPageTaggedDocumentV3(
  pages: ReadonlyArray<{ readonly pageNumber: number; readonly text: string }>
): string {
  return [...pages]
    .filter((p) => p.text.trim().length > 0)
    .sort((a, b) => a.pageNumber - b.pageNumber)
    .map((p) => `[Page ${p.pageNumber}]\n${p.text.trim()}`)
    .join('\n\n');
}

export interface QuoteGroundingVerificationSummary {
  readonly quoteSpans: readonly QuoteSpan[];
  readonly verifiedCount: number;
  readonly exactCount: number;
  readonly totalCount: number;
  readonly groundingStatus: GroundingStatus;
}

/** Verifies AI-emitted `[Page N]` quote citations against extracted page texts. */
export function verifyProposalQuotesAgainstPages(input: {
  readonly quotes: ReadonlyArray<{
    readonly fieldKey: string;
    readonly pageNumber: number | null;
    readonly quoteText: string;
  }>;
  readonly pages: ReadonlyArray<{ readonly pageNumber: number; readonly text: string }>;
}): QuoteGroundingVerificationSummary {
  const sourceText = formatPageTaggedDocumentV3(input.pages);
  const quoteSpans: QuoteSpan[] = [];
  let verifiedCount = 0;
  let exactCount = 0;

  for (const q of input.quotes) {
    const trimmedQuote = q.quoteText.trim();
    if (!trimmedQuote) {
      continue;
    }
    const match = matchQuoteInFullText({
      quote: trimmedQuote,
      sourceText,
      location: q.pageNumber !== null ? `p. ${q.pageNumber}` : undefined,
      pages: input.pages,
    });
    if (match.quoteVerified) verifiedCount += 1;
    if (match.matchType === 'EXACT') exactCount += 1;
    const resolvedPage =
      match.page !== null ? match.page : q.pageNumber !== null ? q.pageNumber : 1;
    quoteSpans.push({
      fieldKey: q.fieldKey,
      pageNumber: Math.max(1, resolvedPage),
      quoteText: trimmedQuote,
      verified: match.quoteVerified,
    });
  }

  const totalCount = quoteSpans.length;
  const groundingStatus: GroundingStatus =
    totalCount > 0 && verifiedCount === totalCount
      ? 'VERIFIED'
      : verifiedCount > 0
        ? 'PARTIAL'
        : 'UNVERIFIED';

  return {
    quoteSpans,
    verifiedCount,
    exactCount,
    totalCount,
    groundingStatus,
  };
}
