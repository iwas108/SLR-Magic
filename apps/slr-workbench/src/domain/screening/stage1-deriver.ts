import { verifyQuoteAgainstSource } from './quote-verifier';
import {
  mapStage1KeyToExclusionCode,
  type ExclusionCode,
  type NeedsHumanReason,
  type QuoteCheckResult,
  type ScreeningDecision,
  type Stage1CriterionKey,
  type Stage1DerivedResult,
  type Stage1Payload,
} from './types';

const ORDERED_STAGE1_KEYS: readonly Stage1CriterionKey[] = [
  'EC1',
  'EC2',
  'EC3',
];

export function deriveStage1ScreeningResult(params: {
  readonly payload: Stage1Payload;
  readonly title: string;
  readonly abstract: string;
}): Stage1DerivedResult {
  const sourceText = `${params.title}\n${params.abstract}`;
  const violatedCodes: ExclusionCode[] = [];
  const quoteChecks: QuoteCheckResult[] = [];
  let hasUnverifiedViolatedQuote = false;

  const criteriaKeys = Object.keys(params.payload.criteria);
  const orderedKeys = criteriaKeys.length > 0 ? criteriaKeys : ORDERED_STAGE1_KEYS;

  for (const key of orderedKeys) {
    const assessment = params.payload.criteria[key];
    if (!assessment) continue;
    const code = mapStage1KeyToExclusionCode(key);
    const check = verifyQuoteAgainstSource({
      criterionCode: code,
      status: assessment.status,
      quote: assessment.quote,
      sourceText,
    });
    quoteChecks.push(check);

    if (assessment.status === 'VIOLATED') {
      violatedCodes.push(code);
      if (!check.quoteVerified) {
        hasUnverifiedViolatedQuote = true;
      }
    }
  }

  const decision: ScreeningDecision =
    violatedCodes.length === 0 ? 'INCLUDE' : 'EXCLUDE';
  const primaryCode: ExclusionCode = violatedCodes[0] ?? 'NONE';

  const needsHumanReasons: NeedsHumanReason[] = [];
  if (hasUnverifiedViolatedQuote) {
    needsHumanReasons.push('UNVERIFIED_QUOTE');
  }
  if (decision === 'EXCLUDE' && params.payload.confidence === 'LOW') {
    needsHumanReasons.push('LOW_CONFIDENCE_EXCLUDE');
  }
  if (decision === 'EXCLUDE' && params.payload.abstract_missing) {
    needsHumanReasons.push('ABSTRACT_MISSING_EXCLUDE');
  }

  return {
    decision,
    primaryCode,
    allCodes: violatedCodes,
    needsHuman: needsHumanReasons.length > 0,
    needsHumanReasons,
    quoteChecks,
  };
}
