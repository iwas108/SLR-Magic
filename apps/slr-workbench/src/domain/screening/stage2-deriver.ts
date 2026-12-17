import { verifyQuoteAgainstSource, type QuoteSourcePage } from './quote-verifier';
import {
  collectStage2QuoteLengthWarnings,
  STAGE2_CRITERION_KEYS,
} from './stage2-validator';
import {
  mapStage2KeyToExclusionCode,
  type ExclusionCode,
  type NeedsHumanReason,
  type QuoteCheckResult,
  type ScreeningDecision,
  type Stage2DerivedResult,
  type Stage2Payload,
} from './types';

export interface Stage2QuoteCheckItem {
  readonly criterionCode: string;
  readonly quoteIndex: number;
  readonly check: QuoteCheckResult;
}

export function buildStage2QuoteChecks(params: {
  readonly criteria: Stage2Payload['criteria'];
  readonly fullText: string;
  readonly pages?: readonly QuoteSourcePage[];
}): {
  readonly quoteChecks: QuoteCheckResult[];
  readonly perQuoteChecks: Stage2QuoteCheckItem[];
  readonly hasUnverifiedQuote: boolean;
} {
  const quoteChecks: QuoteCheckResult[] = [];
  const perQuoteChecks: Stage2QuoteCheckItem[] = [];
  let hasUnverifiedQuote = false;

  const keys = Object.keys(params.criteria);
  const orderedKeys = keys.length > 0 ? keys : STAGE2_CRITERION_KEYS;

  for (const key of orderedKeys) {
    const assessment = params.criteria[key];
    if (!assessment) continue;
    const code = mapStage2KeyToExclusionCode(key);

    if (assessment.quotes.length === 0) {
      quoteChecks.push({
        criterionCode: code,
        quote: '',
        quoteVerified: true,
        matchType: 'NOT_REQUIRED',
        similarityScore: 1,
        page: null,
      });
    } else {
      assessment.quotes.forEach((item, qIdx) => {
        const check = verifyQuoteAgainstSource({
          criterionCode: code,
          status: assessment.status,
          quote: item.quote,
          location: item.location,
          sourceText: params.fullText,
          pages: params.pages,
        });
        quoteChecks.push(check);
        perQuoteChecks.push({
          criterionCode: code,
          quoteIndex: qIdx,
          check,
        });
        if (!check.quoteVerified) {
          hasUnverifiedQuote = true;
        }
      });
    }
  }

  return { quoteChecks, perQuoteChecks, hasUnverifiedQuote };
}

export function deriveStage2ScreeningResult(params: {
  readonly payload: Stage2Payload;
  readonly fullText: string;
  readonly isFullTextGarbledOrShort?: boolean;
  readonly pages?: readonly QuoteSourcePage[];
  readonly maxQuoteWords?: number;
}): Stage2DerivedResult {
  const violatedCodes: ExclusionCode[] = [];
  let hasCriterionNeedsHuman = false;
  let hasMissingEvidence = false;

  const keys = Object.keys(params.payload.criteria);
  const orderedKeys = keys.length > 0 ? keys : STAGE2_CRITERION_KEYS;

  for (const key of orderedKeys) {
    const assessment = params.payload.criteria[key];
    if (!assessment) continue;
    const code = mapStage2KeyToExclusionCode(key);

    if (assessment.needs_human) {
      hasCriterionNeedsHuman = true;
    }

    if (assessment.status === 'VIOLATED') {
      violatedCodes.push(code);
      if (assessment.quotes.length === 0 && key !== 'EC6' && key !== 'EC7') {
        hasMissingEvidence = true;
      }
    }
  }

  const { quoteChecks, hasUnverifiedQuote } = buildStage2QuoteChecks({
    criteria: params.payload.criteria,
    fullText: params.fullText,
    pages: params.pages,
  });

  const decision: ScreeningDecision =
    violatedCodes.length === 0 ? 'INCLUDE' : 'EXCLUDE';
  const primaryCode: ExclusionCode = violatedCodes[0] ?? 'NONE';

  const needsHumanReasons: NeedsHumanReason[] = [];
  if (hasUnverifiedQuote) {
    needsHumanReasons.push('UNVERIFIED_QUOTE');
  }
  if (hasCriterionNeedsHuman) {
    needsHumanReasons.push('CRITERION_NEEDS_HUMAN');
  }
  if (hasMissingEvidence) {
    needsHumanReasons.push('MISSING_EVIDENCE');
  }
  if (params.isFullTextGarbledOrShort) {
    needsHumanReasons.push('GARBLED_FULLTEXT');
  }

  const quoteLengthWarnings = collectStage2QuoteLengthWarnings(
    params.payload,
    params.maxQuoteWords ?? 40
  );

  return {
    decision,
    primaryCode,
    allCodes: violatedCodes,
    needsHuman: needsHumanReasons.length > 0,
    needsHumanReasons,
    quoteChecks,
    ...(quoteLengthWarnings.length > 0 ? { quoteLengthWarnings } : {}),
  };
}
