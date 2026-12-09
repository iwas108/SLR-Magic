import { extractEvidenceQuote } from '@/lib/services/trace-normalizer';
import { normalizeTextForQuoteMatch } from './quote-text-normalizer';

export type PdfHighlightSource = 'ai' | 'manual' | 'reviewer';

export interface PdfHighlightSpan {
  readonly id?: string;
  readonly pageNumber: number;
  readonly quote?: string;
  readonly matchStart?: number | null;
  readonly matchEnd?: number | null;
  readonly matchType?: string;
  readonly similarityScore?: number;
  readonly label?: string;
  readonly criterionLabel?: string;
  readonly criterionCode?: string;
  readonly source?: PdfHighlightSource;
}

const PLACEHOLDER_RE = /^(?:n\/?a|none|not\s+reported|not\s+applicable|not\s+specified|null|undefined|-+)$/i;

function isUsableQuote(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length < 12) return false;
  return !PLACEHOLDER_RE.test(trimmed);
}

function parseJsonObjectSafe(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('{')) return null;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function formatCriterionCode(key: string, fallback: string): string {
  const qaMatch = /^qa[-_]?(\d+)/i.exec(key);
  if (qaMatch) return `QA${qaMatch[1]}`;
  const rqMatch = /^(rq\d+[a-z]?)/i.exec(key);
  if (rqMatch) return rqMatch[1]!.toUpperCase();
  return fallback;
}

function formatReadableLabel(key: string, labelPrefix?: string): string {
  const code = formatCriterionCode(key, key.toUpperCase());
  return labelPrefix ? `${labelPrefix} · ${code}` : code;
}

export function extractPageHintFromText(text?: string | null): number {
  if (!text || typeof text !== 'string') return 1;
  const patterns = [
    /\[Page\s+(\d+)\]/i,
    /\(\s*pp?\.\s*(\d+)(?:\s*[-–]\s*\d+)?\s*\)/i,
    /\bpage\s+(\d+)\b/i,
  ];
  for (const pat of patterns) {
    const m = pat.exec(text);
    if (m && m[1]) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n >= 1) return n;
    }
  }
  return 1;
}

export function extractQuotedSpansFromRationale(
  text: string,
  criterionCode?: string,
  label?: string,
  source: PdfHighlightSource = 'ai'
): PdfHighlightSpan[] {
  if (!text || typeof text !== 'string') return [];
  const quoteRegex = /["\u201C]([^"\u201D]{20,})["\u201D]/g;
  const spans: PdfHighlightSpan[] = [];
  const defaultPage = extractPageHintFromText(text);
  let match: RegExpExecArray | null;
  while ((match = quoteRegex.exec(text)) !== null) {
    const q = match[1]?.trim() ?? '';
    if (!isUsableQuote(q)) continue;
    spans.push({
      pageNumber: defaultPage,
      quote: q,
      criterionCode: criterionCode || 'EC-1',
      label: label || criterionCode || 'Screening Rationale',
      source,
    });
  }
  return spans;
}

export function buildSingleQuoteHighlight(params: {
  readonly quote: string;
  readonly criterionCode?: string;
  readonly label?: string;
  readonly pageNumber?: number;
  readonly source?: PdfHighlightSource;
}): PdfHighlightSpan | null {
  const trimmed = (params.quote ?? '').trim();
  if (!isUsableQuote(trimmed)) return null;
  const pageNumber =
    typeof params.pageNumber === 'number' && Number.isFinite(params.pageNumber) && params.pageNumber >= 1
      ? Math.floor(params.pageNumber)
      : extractPageHintFromText(trimmed);
  return {
    pageNumber,
    quote: trimmed,
    criterionCode: params.criterionCode,
    label: params.label ?? params.criterionCode ?? 'Evidence Quote',
    source: params.source ?? 'ai',
  };
}

export function buildHighlightSpansFromRecord(input: {
  readonly rationale?: string | null;
  readonly exclusionCode?: string | null;
  readonly qualityAssessment?: unknown;
  readonly extractedData?: unknown;
  readonly locateMapping?: Record<string, unknown>;
  readonly source?: PdfHighlightSource;
  readonly labelPrefix?: string;
}): PdfHighlightSpan[] {
  const source: PdfHighlightSource = input.source ?? 'ai';
  const results: PdfHighlightSpan[] = [];
  const seen = new Set<string>();

  const pushSpan = (span: PdfHighlightSpan) => {
    const normQuote = normalizeTextForQuoteMatch(span.quote ?? '');
    if (!normQuote) return;
    const dedupeKey = `${span.criterionCode ?? ''}::${normQuote}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    results.push(span);
  };

  if (input.rationale) {
    const ecCode = input.exclusionCode?.trim() || 'EC-1';
    const label = input.labelPrefix ? `${input.labelPrefix} · ${ecCode}` : ecCode;
    for (const span of extractQuotedSpansFromRationale(input.rationale, ecCode, label, source)) {
      pushSpan(span);
    }
  }

  const qaObj = parseJsonObjectSafe(input.qualityAssessment);
  if (qaObj) {
    const qaScores =
      parseJsonObjectSafe(qaObj.qa_scores) ??
      parseJsonObjectSafe(qaObj.scores) ??
      qaObj;
    const qaLogic = parseJsonObjectSafe(qaObj.logic_trace);
    const qaMapping =
      parseJsonObjectSafe(qaLogic?.appraisal_reasoning) ??
      parseJsonObjectSafe(qaObj.appraisal_reasoning) ??
      qaLogic ??
      input.locateMapping;

    for (const [key, val] of Object.entries(qaScores)) {
      if (
        key.startsWith('_') ||
        key === 'logic_trace' ||
        key === 'total_score' ||
        key === 'overall_score' ||
        key === 'summary' ||
        key === 'qa_scores' ||
        key === 'scores' ||
        key === 'final_evaluation'
      ) {
        continue;
      }
      const quote = extractEvidenceQuote(key, val, qaMapping as Record<string, any> | undefined);
      if (!isUsableQuote(quote)) continue;
      const criterionCode = formatCriterionCode(key, 'QA');
      pushSpan({
        pageNumber: extractPageHintFromText(quote),
        quote,
        criterionCode,
        label: formatReadableLabel(key, input.labelPrefix),
        source,
      });
    }
  }

  const extObj = parseJsonObjectSafe(input.extractedData);
  if (extObj) {
    const extFields = parseJsonObjectSafe(extObj.extracted_data) ?? extObj;
    const extLogic = parseJsonObjectSafe(extObj.logic_trace);
    const nestedMapping =
      parseJsonObjectSafe(extObj.extraction_mapping) ??
      parseJsonObjectSafe(extLogic?.extraction_mapping) ??
      extLogic ??
      input.locateMapping;
    for (const [key, val] of Object.entries(extFields)) {
      if (
        key.startsWith('_') ||
        key === 'logic_trace' ||
        key === 'extraction_mapping' ||
        key === 'extracted_data'
      ) {
        continue;
      }
      const quote = extractEvidenceQuote(key, val, nestedMapping as Record<string, any> | undefined);
      if (!isUsableQuote(quote)) continue;
      const criterionCode = formatCriterionCode(key, 'CODING');
      pushSpan({
        pageNumber: extractPageHintFromText(quote),
        quote,
        criterionCode,
        label: formatReadableLabel(key, input.labelPrefix),
        source,
      });
    }
  }

  return results;
}

function hasUsablePayload(val: unknown): boolean {
  if (!val) return false;
  if (typeof val === 'string') {
    const t = val.trim();
    return t.length > 2 && t !== '{}' && t !== '[]';
  }
  if (typeof val === 'object') {
    return Object.keys(val as Record<string, unknown>).length > 0;
  }
  return false;
}

export function buildStageDominantPaperHighlights(paper: {
  readonly ai_stage?: number | null;
  readonly manual_stage?: number | null;
  readonly ai_exclusion_code?: string | null;
  readonly manual_exclusion_code?: string | null;
  readonly ai_rationale?: string | null;
  readonly manual_rationale?: string | null;
  readonly ai_quality_assessment?: unknown;
  readonly manual_quality_assessment?: unknown;
  readonly ai_extracted_data?: unknown;
  readonly manual_extracted_data?: unknown;
}): PdfHighlightSpan[] {
  const aiStage = Number(paper.ai_stage ?? 0);
  const manualStage = Number(paper.manual_stage ?? 0);
  const preferManual = manualStage >= aiStage && manualStage > 0;

  const useManualQa = preferManual && hasUsablePayload(paper.manual_quality_assessment);
  const useManualExt = preferManual && hasUsablePayload(paper.manual_extracted_data);
  const useManualRat = preferManual && Boolean(paper.manual_rationale?.trim());

  const spans: PdfHighlightSpan[] = [];
  if (useManualQa || useManualExt || useManualRat) {
    spans.push(
      ...buildHighlightSpansFromRecord({
        rationale: useManualRat ? paper.manual_rationale : null,
        exclusionCode: useManualRat ? paper.manual_exclusion_code : null,
        qualityAssessment: useManualQa ? paper.manual_quality_assessment : null,
        extractedData: useManualExt ? paper.manual_extracted_data : null,
        source: 'manual',
        labelPrefix: 'Manual',
      })
    );
  }

  spans.push(
    ...buildHighlightSpansFromRecord({
      rationale: !useManualRat ? paper.ai_rationale : null,
      exclusionCode: !useManualRat ? paper.ai_exclusion_code : null,
      qualityAssessment: !useManualQa ? paper.ai_quality_assessment : null,
      extractedData: !useManualExt ? paper.ai_extracted_data : null,
      source: 'ai',
    })
  );

  return spans;
}
