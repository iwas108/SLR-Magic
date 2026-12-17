import type { RawStageResultForReverify } from '@/application/ports/quote-verification-ports';
import type { Stage4Payload } from '@/domain/coding/types';
import { verifyQuoteAgainstSource, type QuoteSourcePage } from '@/domain/screening/quote-verifier';
import { buildStage2QuoteChecks, type Stage2QuoteCheckItem } from '@/domain/screening/stage2-deriver';
import {
  mapStage3KeyToQaCode,
  type QuoteCheckResult,
  type Stage2Payload,
  type Stage3Payload,
} from '@/domain/screening/types';

export interface StageQuoteCheckBuildResult {
  readonly quoteChecks: QuoteCheckResult[];
  readonly perQuoteChecks: Stage2QuoteCheckItem[];
  readonly hasUnverifiedQuote: boolean;
  readonly preserveNeedsHumanTrue: boolean;
}

/**
 * Computes fresh quote verification checks for Stage 2, Stage 3, and Stage 4
 * stage_results rows against current page texts.
 */
export function buildQuoteChecksForStageResult(
  sr: RawStageResultForReverify,
  fullText: string,
  pages: readonly QuoteSourcePage[]
): StageQuoteCheckBuildResult | null {
  if (sr.stage === 'STAGE_3') {
    let payload: Stage3Payload | null = null;
    try { payload = JSON.parse(sr.payloadJson) as Stage3Payload; } catch { payload = null; }
    if (!payload?.items) return null;
    const quoteChecks: QuoteCheckResult[] = [];
    const perQuoteChecks: Stage2QuoteCheckItem[] = [];
    let hasUnverifiedQuote = false;
    for (const [key, item] of Object.entries(payload.items)) {
      if (!item) continue;
      const qaCode = mapStage3KeyToQaCode(key);
      const numScore = Number(item.score);
      if (numScore > 0 && item.quotes.length === 0) {
        quoteChecks.push({ criterionCode: qaCode, quote: '', quoteVerified: false, matchType: 'UNVERIFIED', similarityScore: 0, page: null });
        hasUnverifiedQuote = true;
      } else if (item.quotes.length === 0) {
        quoteChecks.push({ criterionCode: qaCode, quote: '', quoteVerified: true, matchType: 'NOT_REQUIRED', similarityScore: 1, page: null });
      } else {
        item.quotes.forEach((q, qIdx) => {
          const check = verifyQuoteAgainstSource({
            criterionCode: qaCode, status: 'VIOLATED', quote: q.quote, location: q.location, sourceText: fullText, pages,
          });
          quoteChecks.push(check);
          perQuoteChecks.push({ criterionCode: qaCode, quoteIndex: qIdx, check });
          if (!check.quoteVerified) hasUnverifiedQuote = true;
        });
      }
    }
    return { quoteChecks, perQuoteChecks, hasUnverifiedQuote, preserveNeedsHumanTrue: true };
  }

  if (sr.stage === 'STAGE_4') {
    let payload: Stage4Payload | null = null;
    try { payload = JSON.parse(sr.payloadJson) as Stage4Payload; } catch { payload = null; }
    if (!payload?.evidence) return null;
    const quoteChecks: QuoteCheckResult[] = [];
    const perQuoteChecks: Stage2QuoteCheckItem[] = [];
    const idxByField = new Map<string, number>();
    let hasUnverifiedQuote = false;
    for (const ev of payload.evidence) {
      const check = verifyQuoteAgainstSource({
        criterionCode: 'NONE', status: 'VIOLATED', quote: ev.quote, location: ev.location, sourceText: fullText, pages,
      });
      const fieldKey = ev.id || 'STAGE_4';
      const prevIdx = idxByField.get(fieldKey);
      const qIdx = typeof prevIdx === 'number' ? prevIdx : 0;
      idxByField.set(fieldKey, qIdx + 1);
      quoteChecks.push(check);
      perQuoteChecks.push({ criterionCode: fieldKey, quoteIndex: qIdx, check });
      if (!check.quoteVerified) hasUnverifiedQuote = true;
    }
    return { quoteChecks, perQuoteChecks, hasUnverifiedQuote, preserveNeedsHumanTrue: true };
  }

  let payload: Stage2Payload | null = null;
  try { payload = JSON.parse(sr.payloadJson) as Stage2Payload; } catch { payload = null; }
  if (!payload?.criteria) return null;
  const s2 = buildStage2QuoteChecks({ criteria: payload.criteria, fullText, pages });
  return { ...s2, preserveNeedsHumanTrue: false };
}
