import { ENUM_DISPLAY_LABELS } from '@/ui/lib/enum-labels';
import type {
  JourneyArm,
  JourneyBucketId,
  JourneyFlowGraph,
  JourneyFlowNode,
  JourneyRecordRowDto,
  JourneyScope,
  JourneySourceRowDto,
  JourneyStageScreeningProof,
  JourneyStepStatus,
  RecordJourneyDetailDto,
} from '@/domain/journey/types';

export type {
  JourneyArm,
  JourneyBucketId,
  JourneyFlowGraph,
  JourneyFlowNode,
  JourneyRecordRowDto,
  JourneyScope,
  JourneySourceRowDto,
  JourneyStageScreeningProof,
  JourneyStepStatus,
  RecordJourneyDetailDto,
};

export interface JourneyProjectSummary {
  readonly id: string;
  readonly name: string;
}

export interface JourneyProtocolOption {
  readonly id: string;
  readonly semver: string;
  readonly status: string;
  readonly versionNumber?: number;
}

export interface JourneyUiFilters {
  readonly scope: JourneyScope;
  readonly arm: JourneyArm;
  readonly bucket: JourneyBucketId;
  readonly sourceDb: string;
  readonly exclusionCode: string;
  readonly actor: string;
  readonly qaBand: string;
  readonly codingStatus: string;
  readonly sourceStatus: string;
  readonly q: string;
  readonly page: number;
}

export const DEFAULT_JOURNEY_FILTERS: JourneyUiFilters = {
  scope: 'canonical',
  arm: 'ALL',
  bucket: 'ALL',
  sourceDb: 'ALL',
  exclusionCode: 'ALL',
  actor: 'ALL',
  qaBand: 'ALL',
  codingStatus: 'ALL',
  sourceStatus: 'ALL',
  q: '',
  page: 1,
};

export function stepStatusClass(status: JourneyStepStatus): string {
  switch (status) {
    case 'PASSED':
      return 'bg-[var(--status-include-bg)] text-[var(--status-include-text)] border-[var(--status-include-border)]';
    case 'EXCLUDED':
    case 'INVALID':
      return 'bg-[var(--status-exclude-bg)] text-[var(--status-exclude-text)] border-[var(--status-exclude-border)]';
    case 'NOT_RETRIEVED':
    case 'NOT_ASSESSED':
      return 'bg-[var(--status-review-bg)] text-[var(--status-review-text)] border-[var(--status-review-border)]';
    case 'WITHHELD':
    case 'PENDING':
      return 'bg-surface text-primary border-strong';
    case 'MERGED':
    case 'COMPANION':
      return 'bg-subtle text-primary border-default';
    case 'SKIPPED':
    default:
      return 'bg-subtle text-secondary border-default';
  }
}

export interface RecordJourneyInitialParams {
  readonly initialBucket?: string;
  readonly initialScope?: string;
  readonly initialArm?: string;
  readonly initialRecordId?: string;
  readonly initialQaBand?: string;
  readonly initialCodingStatus?: string;
  readonly initialExclusionCode?: string;
  readonly initialActor?: string;
  readonly initialFocus?: string;
}

export function buildInitialJourneyState(vals: {
  readonly bucket?: string | null;
  readonly scope?: string | null;
  readonly arm?: string | null;
  readonly status?: string | null;
  readonly recordId?: string | null;
  readonly qaBand?: string | null;
  readonly codingStatus?: string | null;
  readonly exclusionCode?: string | null;
  readonly actor?: string | null;
}): { filters: JourneyUiFilters; recordId: string | null } {
  const bucket = (vals.bucket as JourneyBucketId | null | undefined) ?? 'ALL';
  const scopeParam = vals.scope as JourneyScope | null | undefined;
  const scope: JourneyScope =
    scopeParam === 'all_with_dupes' || scopeParam === 'sources'
      ? scopeParam
      : bucket === 'post_import_merged'
        ? 'all_with_dupes'
        : bucket === 'db_removed_pre'
          ? 'sources'
          : 'canonical';
  const sourceStatus =
    vals.status ?? (bucket === 'db_removed_pre' ? 'REMOVED_PRE' : 'ALL');
  const arm: JourneyUiFilters['arm'] =
    vals.arm === 'DATABASES' || vals.arm === 'OTHER_METHODS' ? vals.arm : 'ALL';
  return {
    filters: {
      ...DEFAULT_JOURNEY_FILTERS,
      bucket,
      scope,
      sourceStatus,
      arm,
      qaBand: vals.qaBand || 'ALL',
      codingStatus: vals.codingStatus || 'ALL',
      exclusionCode: vals.exclusionCode || 'ALL',
      actor: vals.actor || 'ALL',
    },
    recordId: vals.recordId ?? null,
  };
}

export function areJourneyUrlFiltersEqual(a: JourneyUiFilters, b: JourneyUiFilters): boolean {
  return (
    a.bucket === b.bucket &&
    a.scope === b.scope &&
    a.arm === b.arm &&
    a.sourceStatus === b.sourceStatus &&
    a.qaBand === b.qaBand &&
    a.codingStatus === b.codingStatus &&
    a.exclusionCode === b.exclusionCode &&
    a.actor === b.actor
  );
}

export function pickPreferredProtocolOption(
  vers: readonly JourneyProtocolOption[]
): JourneyProtocolOption | undefined {
  const frozen = vers.filter((v) => v.status === 'FROZEN');
  const pool = frozen.length > 0 ? frozen : vers;
  if (pool.length === 0) return undefined;
  return [...pool].sort((a, b) => (b.versionNumber ?? 0) - (a.versionNumber ?? 0))[0];
}

export function formatJourneyDisplayText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  if (ENUM_DISPLAY_LABELS[trimmed]) return ENUM_DISPLAY_LABELS[trimmed]!;
  return trimmed.replace(/\b([A-Z][A-Z0-9_]{2,})\b/g, (token) => ENUM_DISPLAY_LABELS[token] ?? token);
}

export const JOURNEY_BUCKET_LABELS: Readonly<Record<JourneyBucketId, string>> = {
  ALL: 'All records',
  db_identified: 'DB identified',
  db_removed_pre: 'Removed before screening',
  db_screened: 'Stage 1 screened',
  db_excluded_s1: 'Stage 1 excluded',
  db_sought: 'Full texts sought',
  db_not_retrieved: 'Not retrieved',
  db_assessed: 'Stage 2 assessed',
  db_excluded_s2: 'Stage 2 excluded',
  db_included: 'Included (Databases)',
  other_identified: 'Other methods identified',
  other_sought: 'Other sought',
  other_assessed: 'Other Stage 2 assessed',
  other_included: 'Included (Other)',
  total_included: 'Total included studies',
  s3_appraised: 'Stage 3 QA appraised',
  s4_coded: 'Stage 4 coded',
  s4_pending: 'Pending Stage 4',
  s4_withheld: 'Withheld (D38)',
  post_import_merged: 'Post-import merged',
};
