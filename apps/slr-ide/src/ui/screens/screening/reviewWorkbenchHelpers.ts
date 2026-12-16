import type {
  RecordSourceDetailUiDto,
  ReviewQueueFilterUi,
  ReviewQueueItemUiDto,
  ScreeningStageUi,
} from '@/ui/types';

function selectLatestHumanDecision(
  sourceHd: ReviewQueueItemUiDto['status']['latestHumanDecision'] | undefined,
  rawHd: ReviewQueueItemUiDto['status']['latestHumanDecision']
): ReviewQueueItemUiDto['status']['latestHumanDecision'] {
  if (!sourceHd) return rawHd;
  if (!rawHd) return sourceHd;
  if (rawHd.id === sourceHd.id) return sourceHd;
  return rawHd.createdAt > sourceHd.createdAt ? rawHd : sourceHd;
}

export function mergeCurrentItemWithSource(
  rawItem: ReviewQueueItemUiDto | null,
  sourceDetail: RecordSourceDetailUiDto | null
): ReviewQueueItemUiDto | null {
  if (!rawItem || !sourceDetail || sourceDetail.recordId !== rawItem.record.id) {
    return rawItem;
  }
  return {
    ...rawItem,
    record: sourceDetail.record ?? rawItem.record,
    status: {
      ...rawItem.status,
      latestStageResult: sourceDetail.latestStageResult ?? rawItem.status.latestStageResult,
      latestHumanDecision: selectLatestHumanDecision(
        sourceDetail.latestHumanDecision,
        rawItem.status.latestHumanDecision
      ),
    },
  };
}

export const VALID_FILTERS: ReadonlySet<string> = new Set([
  'NEEDS_HUMAN',
  'ALL_SCREENED',
  'UNSCREENED',
  'INCLUDE',
  'EXCLUDE',
  'HUMAN_REVIEWED',
  'DISAGREEMENT_V1',
  'REPEAT_DISAGREEMENT',
  'BENCHMARK',
  'PILOT_SAMPLE',
]);

export const parseInitialStage = (s?: string): ScreeningStageUi =>
  s === '2' || s === 'STAGE_2' ? 'STAGE_2' : s === '3' || s === 'STAGE_3' ? 'STAGE_3' : 'STAGE_1';

export const parseInitialFilter = (f?: string): ReviewQueueFilterUi => {
  if (!f) return 'ALL_SCREENED';
  const upper = f.toUpperCase();
  if (upper === 'PILOT_SAMPLE' || upper === 'PILOT') return 'PILOT_SAMPLE';
  if (f === 'EXCLUDED') return 'EXCLUDE';
  if (f === 'INCLUDED') return 'INCLUDE';
  if (VALID_FILTERS.has(upper)) return upper as ReviewQueueFilterUi;
  return 'ALL_SCREENED';
};

export function buildReviewExportUrl(
  activeProjectId: string | null,
  paging: {
    readonly stage: ScreeningStageUi;
    readonly filter: ReviewQueueFilterUi;
    readonly protocolVersionId: string | null;
    readonly subFilter: string | null;
    readonly query: string;
  }
): string | null {
  if (!activeProjectId) return null;
  return `/api/projects/${activeProjectId}/review/export?stage=${paging.stage}&filter=${paging.filter}${
    paging.protocolVersionId ? `&protocolVersionId=${paging.protocolVersionId}` : ''
  }${paging.subFilter ? `&subFilter=${paging.subFilter}` : ''}${
    paging.query ? `&query=${encodeURIComponent(paging.query)}` : ''
  }`;
}
