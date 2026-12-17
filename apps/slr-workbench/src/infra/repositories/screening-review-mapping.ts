import type {
  ReviewQueueItemDto,
  ReviewQueueSort,
} from '@/application/use-cases/screening-dto';
import type {
  ExclusionCode,
  EffectiveScreeningStatus,
  HumanDecision,
  NeedsHumanReason,
  QaBand,
  ScreeningDecision,
  StageResult,
  TechnicalErrorCode,
  TechnicalOutcomeStatus,
} from '@/domain/screening/types';
import type { CanonicalRecord, ReferenceDecision } from '@/domain/identification/types';

export interface DecodedCursor {
  readonly sort: ReviewQueueSort;
  readonly v1: number | string;
  readonly id: string;
  readonly dir?: 'next' | 'prev';
}

export function encodeCursor(
  sort: ReviewQueueSort,
  row: Record<string, unknown>,
  dir?: 'next' | 'prev'
): string {
  const v1 = sort === 'TITLE'
    ? String(row.title_norm ?? '')
    : sort === 'NEWEST_RESULT'
      ? String(row.result_sort_time ?? '')
      : Number(row.effective_needs_human ?? 0);
  const data: DecodedCursor = {
    sort,
    v1,
    id: String(row.record_id),
    ...(dir === 'prev' ? { dir: 'prev' } : {}),
  };
  return Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
}

export function decodeCursor(cursorStr?: string): DecodedCursor | null {
  if (!cursorStr) return null;
  try {
    const raw = Buffer.from(cursorStr, 'base64url').toString('utf8');
    return JSON.parse(raw) as DecodedCursor;
  } catch {
    return null;
  }
}

export function mapSlimItem(
  r: Record<string, unknown>,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3'
): ReviewQueueItemDto {
  const rawHumanCodes = String(r.human_all_codes_json ?? '[]');
  const humanCodes = (JSON.parse(rawHumanCodes) as string[]) as ExclusionCode[];
  const rawModelCodes = String(r.model_all_codes_json ?? '[]');
  const modelCodes = (JSON.parse(rawModelCodes) as string[]) as ExclusionCode[];
  const isHuman = r.effective_source === 'HUMAN';

  const record: CanonicalRecord = {
    id: String(r.record_id),
    projectId: String(r.project_id),
    canonicalIntoId: null,
    primaryStudyRecordId: r.primary_study_record_id ? String(r.primary_study_record_id) : null,
    title: String(r.title ?? ''),
    titleNorm: String(r.title_norm ?? ''),
    abstract: '',
    doi: r.doi ? String(r.doi) : null,
    doiNorm: null,
    authors: String(r.authors ?? ''),
    authorKeywords: '',
    indexTerms: '',
    venue: String(r.venue ?? ''),
    documentType: String(r.document_type ?? ''),
    dbRecordId: null,
    citationCount: null,
    year: r.year !== null ? Number(r.year) : null,
    createdAt: '',
    updatedAt: '',
  };

  const isNotAssessed = r.model_outcome_status === 'NOT_ASSESSED';
  const modelOutcomeStatus: TechnicalOutcomeStatus = isNotAssessed ? 'NOT_ASSESSED' : 'ASSESSED';
  const modelErrorCode = (r.model_error_code as TechnicalErrorCode | null) ?? null;

  const latestStageResult: StageResult | null = r.sr_id
    ? ({
        id: String(r.sr_id),
        projectId: String(r.project_id),
        recordId: String(r.record_id),
        stage,
        outcomeStatus: modelOutcomeStatus,
        errorCode: modelErrorCode,
        decision: isNotAssessed ? null : ((r.model_decision as ScreeningDecision | null) ?? null),
        primaryCode: isNotAssessed ? null : ((r.model_primary_code as ExclusionCode | null) ?? null),
        allCodes: isNotAssessed ? [] : modelCodes,
        needsHuman: isNotAssessed ? true : Number(r.model_needs_human) === 1,
        needsHumanReasons: JSON.parse(String(r.needs_human_reasons_json ?? '[]')) as NeedsHumanReason[],
        createdAt: String(r.sr_created_at ?? ''),
        runId: '',
        llmCallId: '',
        qaTotal: null,
        qaBand: null,
        derived: {} as StageResult['derived'],
        quoteChecks: [],
        payload: {} as StageResult['payload'],
      })
    : null;

  const latestHumanDecision: HumanDecision | null = r.hd_id
    ? ({
        id: String(r.hd_id),
        projectId: String(r.project_id),
        recordId: String(r.record_id),
        stage,
        decision: (r.human_decision as ScreeningDecision | null) ?? null,
        primaryCode: (r.human_primary_code as ExclusionCode | null) ?? null,
        allCodes: humanCodes,
        rationale: String(r.human_rationale ?? ''),
        protocolVersionId: r.human_protocol_version_id
          ? String(r.human_protocol_version_id)
          : null,
        createdAt: String(r.hd_created_at ?? ''),
        mode: 'STANDARD',
        sampleId: null,
        qaTotal: r.human_qa_total !== null && r.human_qa_total !== undefined ? Number(r.human_qa_total) : null,
        qaBand: (r.human_qa_band as QaBand | null) ?? null,
        qaScoresJson: r.human_qa_scores_json ? String(r.human_qa_scores_json) : null,
      })
    : null;

  const effectiveOutcomeStatus = (r.effective_outcome_status as TechnicalOutcomeStatus | null) ?? undefined;
  const effectiveErrorCode = (r.effective_error_code as TechnicalErrorCode | null) ?? null;

  const status: EffectiveScreeningStatus = {
    recordId: String(r.record_id),
    source: (r.effective_source as 'HUMAN' | 'AI' | 'UNSCREENED') ?? 'UNSCREENED',
    outcomeStatus: effectiveOutcomeStatus,
    errorCode: effectiveErrorCode,
    effectiveDecision: (r.effective_decision as ScreeningDecision | null) ?? null,
    effectivePrimaryCode: (r.effective_primary_code as ExclusionCode | null) ?? null,
    effectiveAllCodes: isHuman ? humanCodes : isNotAssessed ? [] : modelCodes,
    effectiveQaTotal:
      r.effective_qa_total !== null && r.effective_qa_total !== undefined
        ? Number(r.effective_qa_total)
        : null,
    effectiveQaBand: (r.effective_qa_band as QaBand | null) ?? null,
    needsHuman: Number(r.effective_needs_human) === 1,
    latestStageResult,
    latestHumanDecision,
  };

  const referenceDecision: ReferenceDecision | null = r.v1_decision
    ? ({
        id: `ref-${String(r.record_id)}`,
        projectId: String(r.project_id),
        recordId: String(r.record_id),
        stage,
        decision: r.v1_decision as ScreeningDecision,
        exclusionCode: (r.v1_exclusion_code as ExclusionCode | null) ?? null,
        sourceLabel: String(r.v1_source_label ?? 'v1'),
        disagreementLabel: null,
        notes: '',
        createdAt: '',
      })
    : null;

  return {
    record,
    status,
    tags: Number(r.is_benchmark) === 1 ? ['benchmark'] : [],
    referenceDecision,
    disagreesWithV1: Number(r.disagrees_v1) === 1,
    disagreesWithRepeat: Number(r.disagrees_repeat) === 1,
    repeatDecision: (r.repeat_decision as ScreeningDecision | null) ?? null,
    repeatPrimaryCode: (r.repeat_primary_code as ExclusionCode | null) ?? null,
    fullTextNeedsCheck: Number(r.fulltext_needs_check) === 1,
    fullTextPages: [],
  };
}

export function buildReviewQueueCountsDto(
  mainRow: Record<string, number>,
  excRows: ReadonlyArray<{ code: string; cnt: number }>,
  nhRows: ReadonlyArray<{ reason: string; cnt: number }>
): import('@/application/use-cases/screening-dto').ReviewQueueCountsDto {
  const excludedByCode: Record<string, number> = {};
  for (const r of excRows) excludedByCode[r.code] = r.cnt;

  const needsHumanByReason: Record<string, number> = {};
  for (const r of nhRows) needsHumanByReason[r.reason] = r.cnt;

  return {
    totalCanonical: mainRow.total_canonical ?? 0,
    screenedCount: mainRow.screened_count ?? 0,
    unscreenedCount: mainRow.unscreened_count ?? 0,
    includedCount: mainRow.included_count ?? 0,
    excludedCount: mainRow.excluded_count ?? 0,
    needsHumanCount: mainRow.needs_human_count ?? 0,
    humanReviewedCount: mainRow.human_reviewed_count ?? 0,
    modelOnlyCount: mainRow.model_only_count ?? 0,
    humanOverriddenCount: mainRow.human_overridden_count ?? 0,
    disagreementWithV1Count: mainRow.disagreement_v1_count ?? 0,
    repeatDisagreementCount: mainRow.repeat_disagreement_count ?? 0,
    benchmarkCount: mainRow.benchmark_count ?? 0,
    excludedByCode,
    needsHumanByReason,
  };
}

