import {
  mapCriterionKeyToExclusionCode,
  type Stage1CriterionKey,
  type Stage2CriterionKey,
  type Stage3ItemKey,
} from '@/domain/screening/types';
import { STAGE1_CRITERION_KEYS } from '@/domain/screening/stage1-validator';
import { STAGE2_CRITERION_KEYS } from '@/domain/screening/stage2-validator';
import { STAGE3_ITEM_KEYS } from '@/domain/screening/stage3-validator';
import {
  escapeCsvCell,
  formatProtocolVersionCell,
  formatStage3DecisionRow,
  getStage3DecisionsCsvHeaders,
} from './stage3-decisions-export-formatter';

const PRE_CRITERION_HEADERS: readonly string[] = [
  'record_id', 'identification_arm', 'title', 'year', 'doi', 'venue', 'tags',
  'model_decision', 'model_primary_code', 'model_all_codes', 'confidence',
  'twin_label', 'needs_human', 'needs_human_reasons',
];

const POST_CRITERION_HEADERS: readonly string[] = [
  'human_decision', 'human_codes', 'human_rationale', 'human_protocol_version',
  'human_decided_at', 'effective_decision', 'effective_source', 'protocol_version',
  'protocol_sha256', 'run_id', 'llm_call_id', 'model_id', 'service_tier',
  'thinking_level', 'temperature', 'input_tokens', 'output_tokens',
  'thinking_tokens', 'cost_usd', 'result_created_at',
  'v1_reference_decision', 'v1_reference_code',
];

export function getCriterionKeysForStage(
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3'
): readonly (Stage1CriterionKey | Stage2CriterionKey | Stage3ItemKey)[] {
  if (stage === 'STAGE_3') return STAGE3_ITEM_KEYS;
  return stage === 'STAGE_2' ? STAGE2_CRITERION_KEYS : STAGE1_CRITERION_KEYS;
}

export function getStageDecisionsCsvHeaders(
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' = 'STAGE_1',
  criterionKeys?: readonly string[]
): readonly string[] {
  if (stage === 'STAGE_3') {
    return getStage3DecisionsCsvHeaders(criterionKeys);
  }

  const critKeys = criterionKeys && criterionKeys.length > 0
    ? criterionKeys
    : (getCriterionKeysForStage(stage) as readonly (Stage1CriterionKey | Stage2CriterionKey)[]);
  const critHeaders: string[] = [];
  for (const key of critKeys) {
    const prefix = key.toLowerCase();
    critHeaders.push(
      `${prefix}_status`,
      `${prefix}_quote`,
      `${prefix}_quote_verified`,
      `${prefix}_match_type`,
      `${prefix}_reasoning`
    );
  }
  return [...PRE_CRITERION_HEADERS, ...critHeaders, ...POST_CRITERION_HEADERS];
}

interface CriterionAssessmentParsed {
  readonly status?: unknown;
  readonly quote?: unknown;
  readonly quotes?: ReadonlyArray<{ readonly quote?: unknown; readonly location?: unknown }>;
  readonly reasoning?: unknown;
}

interface QuoteCheckParsed {
  readonly criterion?: unknown;
  readonly criterionCode?: unknown;
  readonly quoteVerified?: unknown;
  readonly matchType?: unknown;
}

function extractCriterionQuoteText(c: CriterionAssessmentParsed | undefined): string {
  if (!c) return '';
  if (typeof c.quote === 'string') return c.quote;
  if (Array.isArray(c.quotes)) {
    return c.quotes
      .map((item) => (typeof item?.quote === 'string' ? item.quote : ''))
      .filter((q) => q.length > 0)
      .join(' | ');
  }
  return '';
}

function parseCriterion(
  criteria: Record<string, CriterionAssessmentParsed>,
  quotes: readonly QuoteCheckParsed[],
  critKey: Stage1CriterionKey | Stage2CriterionKey
) {
  const c = criteria[critKey];
  const exclusionCode = mapCriterionKeyToExclusionCode(critKey);
  const matchingChecks = quotes.filter(
    (x) => x.criterionCode === exclusionCode || x.criterion === critKey
  );
  const quoteStr = extractCriterionQuoteText(c);
  if (!c && matchingChecks.length === 0) {
    return {
      status: '',
      quote: '',
      quoteVerifiedCell: '',
      matchType: '',
      reasoning: '',
    };
  }

  const firstCheck = matchingChecks[0];
  const allNotRequired =
    matchingChecks.length > 0 &&
    matchingChecks.every((x) => x.matchType === 'NOT_REQUIRED');

  if (allNotRequired) {
    return {
      status: String(c?.status ?? ''),
      quote: quoteStr,
      quoteVerifiedCell: 'not_required',
      matchType: 'NOT_REQUIRED',
      reasoning: String(c?.reasoning ?? ''),
    };
  }

  if (matchingChecks.length > 0) {
    const allChecksPass = matchingChecks.every((x) => Boolean(x.quoteVerified));
    const unverifiedCheck = matchingChecks.find((x) => !x.quoteVerified);
    const representativeCheck = unverifiedCheck ?? firstCheck!;
    return {
      status: String(c?.status ?? ''),
      quote: quoteStr,
      quoteVerifiedCell: String(allChecksPass),
      matchType: String(representativeCheck.matchType ?? ''),
      reasoning: String(c?.reasoning ?? ''),
    };
  }

  return {
    status: String(c?.status ?? ''),
    quote: quoteStr,
    quoteVerifiedCell: quoteStr ? 'false' : '',
    matchType: '',
    reasoning: String(c?.reasoning ?? ''),
  };
}

function formatJsonArrayCell(raw: unknown): string {
  if (!raw) return '';
  const arr = JSON.parse(String(raw)) as string[];
  return arr.join('; ');
}

export function formatStageDecisionRow(
  r: Record<string, unknown>,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' = 'STAGE_1',
  criterionKeys?: readonly string[]
): string {
  if (stage === 'STAGE_3') {
    return formatStage3DecisionRow(r, criterionKeys);
  }

  const isModelNotAssessed = r.model_outcome_status === 'NOT_ASSESSED';
  const isEffectiveNotAssessed = r.effective_outcome_status === 'NOT_ASSESSED';
  const payload = !isModelNotAssessed && r.payload_json
    ? (JSON.parse(String(r.payload_json)) as { criteria?: Record<string, CriterionAssessmentParsed> })
    : null;
  const criteria = payload?.criteria ?? {};
  const quoteChecks = !isModelNotAssessed && r.quote_checks_json
    ? (JSON.parse(String(r.quote_checks_json)) as QuoteCheckParsed[])
    : [];

  const critKeys = criterionKeys && criterionKeys.length > 0
    ? criterionKeys
    : (getCriterionKeysForStage(stage) as readonly (Stage1CriterionKey | Stage2CriterionKey)[]);
  const criterionCells: unknown[] = [];
  for (const key of critKeys) {
    const parsed = parseCriterion(criteria, quoteChecks, key);
    criterionCells.push(parsed.status, parsed.quote, parsed.quoteVerifiedCell, parsed.matchType, parsed.reasoning);
  }

  const rawModelCodes = isModelNotAssessed ? '' : formatJsonArrayCell(r.model_all_codes_json);
  const rawHumanCodes = formatJsonArrayCell(r.human_all_codes_json);
  const rawReasons = formatJsonArrayCell(r.needs_human_reasons_json);

  const values: unknown[] = [
    r.record_id, r.identification_arm ?? 'DATABASES', r.title, r.year, r.doi, r.venue, r.tags_str,
    isModelNotAssessed ? 'NOT_ASSESSED' : r.model_decision,
    isModelNotAssessed ? (r.model_error_code ?? '') : r.model_primary_code,
    rawModelCodes,
    isModelNotAssessed ? '' : r.model_confidence,
    isModelNotAssessed ? '' : r.model_twin_label,
    isModelNotAssessed ? 'true' : (r.model_needs_human !== null && r.model_needs_human !== undefined ? String(Boolean(r.model_needs_human)) : ''),
    rawReasons, ...criterionCells, r.human_decision, rawHumanCodes, r.human_rationale,
    formatProtocolVersionCell(r.human_protocol_semver, r.human_protocol_version_id),
    r.hd_created_at,
    isEffectiveNotAssessed ? 'NOT_ASSESSED' : r.effective_decision,
    r.effective_source,
    formatProtocolVersionCell(r.run_protocol_semver, r.run_protocol_version_id),
    r.run_protocol_sha256,
    r.run_id,
    r.llm_call_id,
    r.run_model_id,
    r.run_service_tier,
    r.run_thinking_level,
    r.run_temperature,
    r.input_tokens,
    r.output_tokens,
    r.thinking_tokens,
    r.cost_usd,
    r.sr_created_at,
    r.v1_decision,
    r.v1_exclusion_code,
  ];

  return values.map(escapeCsvCell).join(',') + '\r\n';
}
