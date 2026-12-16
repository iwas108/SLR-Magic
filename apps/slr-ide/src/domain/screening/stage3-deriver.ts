import type { QaThresholds } from '../protocol/protocol-version';
import { verifyQuoteAgainstSource } from './quote-verifier';
import {
  collectStage3QuoteLengthWarnings,
  STAGE3_ITEM_KEYS,
} from './stage3-validator';
import {
  mapStage3KeyToQaCode,
  type NeedsHumanReason,
  type QaBand,
  type QuoteCheckResult,
  type Stage3DerivedResult,
  type Stage3ItemKey,
  type Stage3Payload,
} from './types';

export function computeQaBand(
  qaTotal: number,
  thresholds: QaThresholds
): QaBand {
  if (qaTotal >= thresholds.highMin) {
    return 'HIGH';
  }
  if (qaTotal >= thresholds.moderateMin) {
    return 'MODERATE';
  }
  return 'LOW';
}

export function deriveStage3QualityResult(params: {
  readonly payload: Stage3Payload;
  readonly fullText: string;
  readonly qaThresholds: QaThresholds;
  readonly maxQuoteWords?: number;
}): Stage3DerivedResult {
  const numericScores = {} as Record<Stage3ItemKey, number>;
  const quoteChecks: QuoteCheckResult[] = [];
  let sum = 0;
  let hasUnverifiedQuote = false;

  const keys = Object.keys(params.payload.items);
  const orderedKeys = keys.length > 0 ? keys : STAGE3_ITEM_KEYS;

  for (const key of orderedKeys) {
    const item = params.payload.items[key];
    if (!item) continue;
    const qaCode = mapStage3KeyToQaCode(key);
    const numScore = Number(item.score);
    numericScores[key] = numScore;
    sum += numScore;

    if (numScore > 0 && item.quotes.length === 0) {
      quoteChecks.push({
        criterionCode: qaCode,
        quote: '',
        quoteVerified: false,
        matchType: 'UNVERIFIED',
        similarityScore: 0,
        page: null,
      });
      hasUnverifiedQuote = true;
    } else if (item.quotes.length === 0) {
      quoteChecks.push({
        criterionCode: qaCode,
        quote: '',
        quoteVerified: true,
        matchType: 'NOT_REQUIRED',
        similarityScore: 1,
        page: null,
      });
    } else {
      for (const q of item.quotes) {
        const check = verifyQuoteAgainstSource({
          criterionCode: qaCode,
          status: 'VIOLATED',
          quote: q.quote,
          location: q.location,
          sourceText: params.fullText,
        });
        quoteChecks.push(check);
        if (!check.quoteVerified) {
          hasUnverifiedQuote = true;
        }
      }
    }
  }

  const qaTotal = Math.round(sum * 100) / 100;
  const qaBand = computeQaBand(qaTotal, params.qaThresholds);
  const needsHumanReasons: NeedsHumanReason[] = [];
  if (hasUnverifiedQuote) {
    needsHumanReasons.push('UNVERIFIED_QUOTE');
  }

  const quoteLengthWarnings = collectStage3QuoteLengthWarnings(
    params.payload,
    params.maxQuoteWords ?? 40
  );

  return {
    qaTotal,
    qaBand,
    numericScores,
    thresholdsUsed: {
      highMin: params.qaThresholds.highMin,
      moderateMin: params.qaThresholds.moderateMin,
    },
    needsHuman: true,
    needsHumanReasons,
    quoteChecks,
    ...(quoteLengthWarnings.length > 0 ? { quoteLengthWarnings } : {}),
  };
}
