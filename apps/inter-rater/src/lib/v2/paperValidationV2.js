import { QuoteSpanSchema } from '@slr-magic/contracts';
import { normalizeDecisionValue, resolveStageQaRubric } from './stageRubric.js';

export function normalizeVerifiedQuotes(quotes) {
  if (!Array.isArray(quotes)) return [];
  const valid = [];
  for (const q of quotes) {
    const parsed = QuoteSpanSchema.safeParse({
      fieldKey: String(q?.fieldKey || 'general').trim() || 'general',
      pageNumber: Number(q?.pageNumber),
      quoteText: String(q?.quoteText || '').trim(),
      verified: q?.verified !== false,
    });
    if (parsed.success) {
      valid.push(parsed.data);
    }
  }
  return valid;
}

function hasValidQuoteForField(quotes, fieldKey) {
  return (Array.isArray(quotes) ? quotes : []).some(
    (q) =>
      q &&
      q.fieldKey === fieldKey &&
      Number.isInteger(Number(q.pageNumber)) &&
      Number(q.pageNumber) >= 1 &&
      String(q.quoteText || '').trim().length > 0
  );
}

function validateCodebookFieldValue(field, value, quotes) {
  if (field.required === false && (value === undefined || value === null || value === '')) {
    return null;
  }

  switch (field.type) {
    case 'enum': {
      const str = typeof value === 'string' ? value.trim() : '';
      if (!str) return `${field.label}: select an option.`;
      if (Array.isArray(field.enumValues) && field.enumValues.length > 0 && !field.enumValues.includes(str)) {
        return `${field.label}: select a valid enum option.`;
      }
      break;
    }
    case 'multi_enum': {
      if (!Array.isArray(value) || value.length === 0) {
        return `${field.label}: select at least one option.`;
      }
      break;
    }
    case 'number_with_unit': {
      const rawNum = value && typeof value === 'object' && 'value' in value ? value.value : value;
      if (rawNum === '' || rawNum === null || rawNum === undefined || !Number.isFinite(Number(rawNum))) {
        return `${field.label}: enter a valid numeric value.`;
      }
      break;
    }
    case 'boolean': {
      if (typeof value !== 'boolean') {
        return `${field.label}: choose Yes or No.`;
      }
      break;
    }
    case 'string':
    case 'quote_anchored_text': {
      const str = typeof value === 'string' ? value.trim() : '';
      if (!str) return `${field.label}: enter a non-empty value.`;
      break;
    }
    default:
      break;
  }

  if ((field.type === 'quote_anchored_text' || field.requireQuoteGrounding === true) && !hasValidQuoteForField(quotes, field.key)) {
    return `${field.label}: add a [Page N] verbatim quote.`;
  }

  return null;
}

export function getPaperValidationIssuesV2(paper, metadata = {}) {
  if (!paper) return ['No active paper'];
  const app = paper.appraisal || {};
  const protocol = metadata.protocol || metadata.originalBundle?.protocol || {};
  const stage = Number(metadata.stage || metadata.originalBundle?.stage || 1);
  const decision = normalizeDecisionValue(app.Human_Decision || app.Reviewer_Decision);
  const rationale = String(app.Human_Rationale || app.Reviewer_Reasoning || '').trim();
  const ecTrigger = String(app.Human_EC_Trigger || app.Reviewer_EC_Code || '').trim();
  const quotes = Array.isArray(app.Verified_Quotes) ? app.Verified_Quotes : [];
  const ecRules = Array.isArray(protocol.exclusionCriteria) ? protocol.exclusionCriteria : [];

  const issues = [];
  if (decision !== 'INCLUDE' && decision !== 'EXCLUDE') {
    issues.push('Select an Include or Exclude decision.');
    return issues;
  }

  if (decision === 'EXCLUDE') {
    if (ecRules.length > 0 && !ecTrigger) issues.push('Select an exclusion criterion code.');
    if (!rationale) issues.push('Provide an exclusion rationale.');
    return issues;
  }

  if (stage === 1 || stage === 2) {
    if (!rationale) issues.push('Provide a brief inclusion rationale.');
    if (stage === 2) {
      for (const q of quotes) {
        if (q && (String(q.quoteText || '').trim() || q.pageNumber)) {
          const p = Number(q.pageNumber);
          if (!Number.isInteger(p) || p < 1 || !String(q.quoteText || '').trim()) {
            issues.push('Every quote span needs a page number (>= 1) and quote text.');
            break;
          }
        }
      }
    }
    return issues;
  }

  if (stage === 3) {
    const rubric = resolveStageQaRubric(protocol);
    const qaScores = app.Human_QA_Scores || {};
    for (const item of rubric) {
      const entry = qaScores[item.code];
      const val = entry && typeof entry === 'object' ? entry.value : entry;
      const numVal = val === undefined || val === null || val === '' ? NaN : Number(val);
      let isValidScore = false;
      let rangeHint = '1.0, 0.5, or 0.0';
      if (Array.isArray(item.options) && item.options.length > 0) {
        const allowed = item.options.map((o) => Number(o)).filter((n) => Number.isFinite(n));
        isValidScore = Number.isFinite(numVal) && allowed.includes(numVal);
        rangeHint = item.options.join(', ');
      } else if (Number.isFinite(Number(item.minScore)) && Number.isFinite(Number(item.maxScore))) {
        const min = Number(item.minScore);
        const max = Number(item.maxScore);
        isValidScore = Number.isFinite(numVal) && numVal >= min && numVal <= max;
        rangeHint = `${min}..${max}`;
      } else {
        isValidScore = Number.isFinite(numVal) && [0, 0.5, 1].includes(numVal);
      }
      if (!isValidScore) {
        issues.push(`${item.code}: choose score ${rangeHint}.`);
      } else {
        const evidence = entry && typeof entry === 'object' ? String(entry.evidence || '').trim() : '';
        if (!evidence && !rationale) issues.push(`${item.code}: add supporting evidence or overall rationale.`);
      }
    }
    return issues;
  }

  if (stage === 4) {
    const fields = protocol.codebook?.fields || [];
    const extracted = app.Extracted || {};
    for (const field of fields) {
      const msg = validateCodebookFieldValue(field, extracted[field.key], quotes);
      if (msg) issues.push(msg);
    }
  }

  return issues;
}

export function isPaperCompleteV2(paper, metadata = {}) {
  return getPaperValidationIssuesV2(paper, metadata).length === 0;
}
