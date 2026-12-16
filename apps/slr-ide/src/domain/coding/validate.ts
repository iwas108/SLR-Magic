import { matchQuoteInFullText } from '../screening/quote-verifier';
import { evaluateConsistencyRule } from './consistency-evaluator';
import { isEdgeDtCodebook } from './generic-consistency-dsl';
import { validateFieldCodes } from './validate-rules';
import {
  isStage4FieldItemList,
  type CodingValidationFlag,
  type CodingValidationResult,
  type CodingValidationStatus,
  type QuoteVerificationStatus,
  type Stage4EvidenceItem,
  type Stage4FieldEntry,
  type Stage4Payload,
} from './types';

export interface CodebookCodeDef {
  readonly code: string;
  readonly label?: string;
  readonly definition?: string;
}

export interface CodebookItemFieldDef {
  readonly type?: 'text' | 'boolean' | 'single_choice' | 'evidence_ref' | string;
  readonly definition?: string;
  readonly required?: boolean;
  readonly codes?: readonly CodebookCodeDef[];
}

export interface CodebookFieldDef {
  readonly id: string;
  readonly section?: string;
  readonly rq?: string;
  readonly type: 'single_choice' | 'multi_choice' | 'item_list' | 'measurement' | string;
  readonly question?: string;
  readonly codes?: readonly CodebookCodeDef[];
  readonly item_fields?: Readonly<Record<string, CodebookItemFieldDef>>;
  readonly decision_rules?: readonly string[];
  readonly consistency?: readonly string[];
  readonly tier_order_low_to_high?: readonly string[];
  readonly derived?: readonly string[] | Readonly<Record<string, string>>;
  readonly optional?: boolean;
}

export interface CodebookDef {
  readonly codebook_id?: string;
  readonly version?: string;
  readonly fields: readonly CodebookFieldDef[];
}

function findQuoteProperty(obj: unknown): { readonly description?: unknown; readonly pattern?: unknown } | null {
  if (!obj || typeof obj !== 'object') return null;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const found = findQuoteProperty(item);
      if (found) return found;
    }
    return null;
  }
  const rec = obj as Record<string, unknown>;
  const props = rec.properties;
  if (props && typeof props === 'object' && !Array.isArray(props)) {
    const q = (props as Record<string, unknown>).quote;
    if (q && typeof q === 'object' && !Array.isArray(q)) {
      return q as { readonly description?: unknown; readonly pattern?: unknown };
    }
  }
  for (const val of Object.values(rec)) {
    const found = findQuoteProperty(val);
    if (found) return found;
  }
  return null;
}

export function extractMaxQuoteWordsFromStage4Schema(schema?: Record<string, unknown>): number {
  if (!schema || typeof schema !== 'object') throw new Error('Stage 4 schema is missing or invalid.');
  const quoteProp = findQuoteProperty(schema);
  if (!quoteProp) throw new Error('Stage 4 schema is missing "quote" property definition.');
  if (typeof quoteProp.pattern === 'string') {
    const m = /\{0,(\d+)\}/.exec(quoteProp.pattern);
    if (m && m[1]) {
      const p = parseInt(m[1], 10);
      if (!Number.isNaN(p) && p >= 0) return p + 1;
    }
  }
  if (typeof quoteProp.description === 'string') {
    const m = /(?:max(?:imum)?|up\s+to|under|at\s+most)\s+(\d+)\s+words/i.exec(quoteProp.description);
    if (m && m[1]) {
      const p = parseInt(m[1], 10);
      if (!Number.isNaN(p) && p > 0) return p;
    }
  }
  return 50;
}

export function verifyEvidenceQuotesAgainstFullText(
  evidence: readonly Stage4EvidenceItem[],
  fullText: string,
  _maxWords?: number
): {
  readonly verifiedEvidence: readonly Stage4EvidenceItem[];
  readonly unverifiedQuotes: readonly string[];
} {
  const unverified: string[] = [];
  const verifiedEvidence = evidence.map((item) => {
    const rawQuote = item.quote ?? '';
    if (!rawQuote.trim()) {
      unverified.push(item.id);
      return { ...item, quote_verified: 'UNVERIFIED' as const, page: null };
    }
    const match = matchQuoteInFullText({
      quote: rawQuote,
      sourceText: fullText,
      location: item.location,
    });
    if (!match.quoteVerified) unverified.push(item.id);
    return {
      ...item,
      quote_verified: match.matchType as QuoteVerificationStatus,
      page: match.page,
    };
  });
  return { verifiedEvidence, unverifiedQuotes: unverified };
}

export function validateCodingPayload(params: {
  readonly payload: Stage4Payload;
  readonly codebook: CodebookDef;
  readonly fullText?: string;
  readonly maxQuoteWords?: number;
  readonly verifyQuotes?: boolean;
}): {
  readonly validation: CodingValidationResult;
  readonly verifiedPayload: Stage4Payload;
} {
  const flags: CodingValidationFlag[] = [];
  const fullText = params.fullText ?? '';
  const shouldVerifyQuotes = params.verifyQuotes !== false;

  const { verifiedEvidence, unverifiedQuotes } = shouldVerifyQuotes
    ? verifyEvidenceQuotesAgainstFullText(
        params.payload.evidence ?? [],
        fullText,
        params.maxQuoteWords
      )
    : {
        verifiedEvidence: [...(params.payload.evidence ?? [])],
        unverifiedQuotes: [] as string[],
      };

  const evidenceIdsSet = new Set(verifiedEvidence.map((e) => e.id));
  const unverifiedSet = new Set(unverifiedQuotes);

  if (params.maxQuoteWords !== undefined && params.maxQuoteWords > 0) {
    for (const ev of params.payload.evidence ?? []) {
      const words = (ev.quote ?? '').trim().split(/\s+/).filter(Boolean).length;
      if (words > params.maxQuoteWords) {
        flags.push({
          rule: 'QUOTE_LENGTH_EXCEEDED',
          message: `Evidence quote '${ev.id}' exceeds limit of ${params.maxQuoteWords} words (got ${words}).`,
          severity: 'WARNING',
        });
      }
    }
  }

  const fieldCodesMap: Record<string, readonly string[]> = {};
  for (const [key, entry] of Object.entries(params.payload.fields ?? {})) {
    if (!isStage4FieldItemList(entry)) {
      fieldCodesMap[key] = entry.codes ?? [];
    }
  }

  const hwEntry = params.payload.fields?.['hardware_units'];
  const validUnitIds = new Set<string>();
  if (hwEntry && isStage4FieldItemList(hwEntry)) {
    for (const it of hwEntry.items) {
      if (typeof it.unit_id === 'string' && it.unit_id.trim()) {
        validUnitIds.add(it.unit_id.trim());
      }
    }
  }

  const isEdgeDt = isEdgeDtCodebook(params.codebook);
  for (const fieldDef of params.codebook.fields) {
    const fieldEntry = params.payload.fields[fieldDef.id];
    if (!fieldEntry) {
      if (!fieldDef.optional) {
        flags.push({
          fieldId: fieldDef.id,
          rule: 'FIELD_MISSING',
          message: `Field '${fieldDef.id}' is missing from output.`,
          severity: 'ERROR',
        });
      }
      continue;
    }

    validateFieldCodes(
      fieldDef,
      fieldEntry,
      evidenceIdsSet,
      unverifiedSet,
      flags,
      validUnitIds,
      isEdgeDt
    );

    if (fieldDef.consistency && fieldDef.consistency.length > 0) {
      for (const rule of fieldDef.consistency) {
        const satisfied = evaluateConsistencyRule(rule, fieldCodesMap);
        if (!satisfied) {
          flags.push({
            fieldId: fieldDef.id,
            rule: 'CONSISTENCY_VIOLATION',
            message: `Consistency rule violated: ${rule}`,
            severity: 'ERROR',
          });
        }
      }
    }
  }

  const hasError = flags.some((f) => f.severity === 'ERROR');
  const hasWarning = flags.some((f) => f.severity === 'WARNING');
  const status: CodingValidationStatus = hasError
    ? 'INVALID'
    : hasWarning || unverifiedQuotes.length > 0
      ? 'VALID_WITH_FLAGS'
      : 'VALID';

  const updatedFields: Record<string, Stage4FieldEntry> = {};
  for (const [key, entry] of Object.entries(params.payload.fields ?? {})) {
    const hasUnverified = isStage4FieldItemList(entry)
      ? entry.items.some((it) =>
          (it.evidence_ids ?? []).some((eid) => unverifiedSet.has(eid))
        )
      : (entry.evidence_ids ?? []).some((eid) => unverifiedSet.has(eid));
    const hasFieldFlag = flags.some((f) => f.fieldId === key);
    updatedFields[key] = {
      ...entry,
      needs_review: entry.needs_review || hasUnverified || hasFieldFlag,
    };
  }

  return {
    validation: { status, flags, unverifiedQuotes },
    verifiedPayload: { evidence: verifiedEvidence, fields: updatedFields },
  };
}
