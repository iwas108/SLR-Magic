import { STAGE3_ITEM_KEYS } from '@/domain/screening/stage3-validator';
import {
  mapStage3KeyToQaCode,
  type Stage3ItemKey,
} from '@/domain/screening/types';

export interface QuoteCheckParsed {
  readonly criterion?: unknown;
  readonly criterionCode?: unknown;
  readonly quoteVerified?: unknown;
  readonly matchType?: unknown;
}

export function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes('"') || str.includes(',') || str.includes('\r') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatProtocolVersionCell(semver: unknown, versionId: unknown): string {
  if (semver) return `v${String(semver)}`;
  return String(versionId ?? '');
}

export function getStage3DecisionsCsvHeaders(
  qaItemKeys?: readonly string[]
): readonly string[] {
  const effectiveKeys = qaItemKeys && qaItemKeys.length > 0 ? qaItemKeys : STAGE3_ITEM_KEYS;
  const qaHeaders: string[] = [];
  for (const key of effectiveKeys) {
    const prefix = key.toLowerCase();
    qaHeaders.push(
      `${prefix}_model_score`,
      `${prefix}_human_score`,
      `${prefix}_agreement`,
      `${prefix}_quote`,
      `${prefix}_quote_verified`,
      `${prefix}_match_type`,
      `${prefix}_reasoning`
    );
  }
  return [
    'record_id',
    'identification_arm',
    'title',
    'year',
    'doi',
    'venue',
    'tags',
    ...qaHeaders,
    'qa_total',
    'qa_band',
    'model_qa_total',
    'model_qa_band',
    'human_qa_total',
    'human_qa_band',
    'verification_status',
    'sensitivity_analysis_exclude_low_quality',
    'sensitivity_include',
    'human_rationale',
    'human_protocol_version',
    'human_decided_at',
    'effective_source',
    'protocol_version',
    'protocol_sha256',
    'run_id',
    'llm_call_id',
    'model_id',
    'service_tier',
    'thinking_level',
    'temperature',
    'input_tokens',
    'output_tokens',
    'thinking_tokens',
    'cost_usd',
    'result_created_at',
    'v1_reference_decision',
    'v1_reference_code',
  ];
}

export function parseStage3Item(
  items: Record<
    string,
    {
      score?: unknown;
      quotes?: readonly { quote?: unknown; location?: unknown }[];
      reasoning?: unknown;
    }
  >,
  humanScores: Record<string, unknown> | null,
  quoteChecks: QuoteCheckParsed[],
  key: Stage3ItemKey
) {
  const item = items[key];
  const qaCode = mapStage3KeyToQaCode(key);
  const matchingChecks = quoteChecks.filter(
    (x) => x.criterionCode === qaCode || x.criterion === key || x.criterionCode === key
  );
  const modelScoreStr = item?.score !== undefined && item?.score !== null ? String(item.score) : '';
  const humanScoreVal =
    humanScores && humanScores[key] !== undefined && humanScores[key] !== null
      ? String(humanScores[key])
      : '';
  let agreementStr = '';
  if (modelScoreStr !== '' && humanScoreVal !== '') {
    agreementStr = parseFloat(modelScoreStr) === parseFloat(humanScoreVal) ? 'true' : 'false';
  }

  const quotesArr = Array.isArray(item?.quotes) ? item.quotes : [];
  const quoteStr = quotesArr
    .map((q) => (typeof q?.quote === 'string' ? q.quote : ''))
    .filter((q) => q.length > 0)
    .join(' | ');

  const firstCheck = matchingChecks[0];
  const allNotRequired =
    matchingChecks.length > 0 &&
    matchingChecks.every((x) => x.matchType === 'NOT_REQUIRED');

  let quoteVerifiedCell = '';
  let matchType = '';
  if (allNotRequired) {
    quoteVerifiedCell = 'not_required';
    matchType = 'NOT_REQUIRED';
  } else if (matchingChecks.length > 0) {
    const allChecksPass = matchingChecks.every((x) => Boolean(x.quoteVerified));
    const unverifiedCheck = matchingChecks.find((x) => !x.quoteVerified);
    const representativeCheck = unverifiedCheck ?? firstCheck!;
    quoteVerifiedCell = String(allChecksPass);
    matchType = String(representativeCheck.matchType ?? '');
  } else if (quoteStr) {
    quoteVerifiedCell = 'false';
    matchType = 'UNVERIFIED';
  } else if (modelScoreStr === '0.0' || modelScoreStr === '0') {
    quoteVerifiedCell = 'not_required';
    matchType = 'NOT_REQUIRED';
  }

  const reasoning = String(item?.reasoning ?? '');

  return {
    modelScore: modelScoreStr,
    humanScore: humanScoreVal,
    agreement: agreementStr,
    quote: quoteStr,
    quoteVerifiedCell,
    matchType,
    reasoning,
  };
}

export function formatStage3DecisionRow(
  r: Record<string, unknown>,
  qaItemKeys?: readonly string[]
): string {
  const isModelNotAssessed = r.model_outcome_status === 'NOT_ASSESSED';
  const isEffectiveNotAssessed = r.effective_outcome_status === 'NOT_ASSESSED';
  const payload = !isModelNotAssessed && r.payload_json
    ? (JSON.parse(String(r.payload_json)) as {
        items?: Record<
          string,
          {
            score?: unknown;
            quotes?: readonly { quote?: unknown; location?: unknown }[];
            reasoning?: unknown;
          }
        >;
      })
    : null;
  const items = payload?.items ?? {};
  const quoteChecks = !isModelNotAssessed && r.quote_checks_json
    ? (JSON.parse(String(r.quote_checks_json)) as QuoteCheckParsed[])
    : [];
  const humanQaScores = r.human_qa_scores_json
    ? (JSON.parse(String(r.human_qa_scores_json)) as Record<string, unknown>)
    : null;

  const effectiveKeys = qaItemKeys && qaItemKeys.length > 0 ? qaItemKeys : STAGE3_ITEM_KEYS;
  const qaItemCells: unknown[] = [];
  for (const key of effectiveKeys) {
    const parsed = parseStage3Item(items, humanQaScores, quoteChecks, key);
    qaItemCells.push(
      parsed.modelScore,
      parsed.humanScore,
      parsed.agreement,
      parsed.quote,
      parsed.quoteVerifiedCell,
      parsed.matchType,
      parsed.reasoning
    );
  }

  const verificationStatus =
    r.human_qa_total !== null && r.human_qa_total !== undefined
      ? 'VERIFIED'
      : isModelNotAssessed
        ? 'NOT_ASSESSED'
        : r.model_qa_total !== null && r.model_qa_total !== undefined
          ? 'AWAITING_VERIFICATION'
          : 'UNSCREENED';

  const effectiveQaTotal = isEffectiveNotAssessed ? '' : (r.effective_qa_total ?? '');
  const effectiveQaBand = isEffectiveNotAssessed ? '' : (r.effective_qa_band ?? '');
  const hasQaBand =
    effectiveQaBand !== null &&
    effectiveQaBand !== undefined &&
    effectiveQaBand !== '';
  const isLowQuality = effectiveQaBand === 'LOW';
  const sensitivityExclude = hasQaBand ? (isLowQuality ? 'true' : 'false') : '';
  const sensitivityInclude = hasQaBand ? (!isLowQuality ? 'true' : 'false') : '';

  const values: unknown[] = [
    r.record_id,
    r.identification_arm ?? 'DATABASES',
    r.title,
    r.year,
    r.doi,
    r.venue,
    r.tags_str,
    ...qaItemCells,
    effectiveQaTotal,
    effectiveQaBand,
    isModelNotAssessed ? '' : (r.model_qa_total ?? ''),
    isModelNotAssessed ? '' : (r.model_qa_band ?? ''),
    r.human_qa_total ?? '',
    r.human_qa_band ?? '',
    verificationStatus,
    sensitivityExclude,
    sensitivityInclude,
    r.human_rationale ?? '',
    formatProtocolVersionCell(r.human_protocol_semver, r.human_protocol_version_id),
    r.hd_created_at ?? '',
    r.effective_source ?? '',
    formatProtocolVersionCell(r.run_protocol_semver, r.run_protocol_version_id),
    r.run_protocol_sha256 ?? '',
    r.run_id ?? '',
    r.llm_call_id ?? '',
    r.run_model_id ?? '',
    r.run_service_tier ?? '',
    r.run_thinking_level ?? '',
    r.run_temperature ?? '',
    r.input_tokens ?? '',
    r.output_tokens ?? '',
    r.thinking_tokens ?? '',
    r.cost_usd ?? '',
    r.sr_created_at ?? '',
    r.v1_decision ?? '',
    r.v1_exclusion_code ?? '',
  ];

  return values.map(escapeCsvCell).join(',') + '\r\n';
}
