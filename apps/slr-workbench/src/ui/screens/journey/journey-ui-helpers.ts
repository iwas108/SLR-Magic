import type { BadgeProps } from '@/ui/components/Badge';
import {
  formatJourneyDisplayText,
  type JourneyRecordRowDto,
  type JourneyUiFilters,
} from './journey-types';

type JourneyStage = JourneyRecordRowDto['steps'][number]['stage'];

export type BadgeVariant = NonNullable<BadgeProps['variant']>;

export function criterionStatusVariant(status: string): BadgeVariant {
  const norm = status.trim().toUpperCase();
  if (norm === 'MET' || norm === 'PASS' || norm === 'YES' || norm === 'INCLUDE') return 'include';
  if (norm === 'NOT_MET' || norm === 'FAIL' || norm === 'NO' || norm === 'EXCLUDE') return 'exclude';
  if (norm === 'UNCLEAR' || norm === 'BORDERLINE' || norm === 'PARTIAL' || norm === 'NEEDS_REVIEW') {
    return 'review';
  }
  return 'neutral';
}

export function decisionBadgeVariant(decision: string): BadgeVariant {
  const norm = decision.trim().toUpperCase();
  if (norm === 'INCLUDE') return 'include';
  if (norm === 'EXCLUDE') return 'exclude';
  if (norm === 'UNCLEAR' || norm === 'PENDING') return 'review';
  return 'neutral';
}

export function quoteMatchVariant(matchStatus: string): BadgeVariant {
  const norm = matchStatus.trim().toUpperCase();
  if (norm === 'EXACT' || norm === 'NORMALISED' || norm === 'NORMALIZED') return 'include';
  if (norm === 'FUZZY' || norm === 'PARTIAL') return 'review';
  if (norm === 'UNVERIFIED' || norm === 'MISSING') return 'exclude';
  return 'neutral';
}

export function isNotRequiredQuote(q: { readonly text: string; readonly matchStatus: string }): boolean {
  if (q.matchStatus.trim().toUpperCase() !== 'NOT_REQUIRED') return false;
  const trimmed = q.text.trim();
  return trimmed === '' || trimmed === '—' || trimmed === '-';
}

export function qaBandVariant(band: string | null | undefined): BadgeVariant {
  const norm = band?.trim().toUpperCase() ?? '';
  if (norm === 'HIGH') return 'include';
  if (norm === 'MODERATE') return 'review';
  if (norm === 'LOW') return 'exclude';
  return 'neutral';
}

export function qaScoreVariant(score: string): BadgeVariant {
  const norm = score.trim().toUpperCase();
  if (norm === '1' || norm === 'YES') return 'include';
  if (norm === '0.5' || norm === 'PARTIAL') return 'review';
  if (norm === '0' || norm === 'NO') return 'exclude';
  return 'neutral';
}

export function stage4StatusVariant(status: string): BadgeVariant {
  const norm = status.trim().toUpperCase();
  if (norm === 'CODED') return 'include';
  if (norm === 'WITHHELD_D38' || norm === 'PENDING') return 'review';
  if (norm === 'COMPANION_D23') return 'secondary';
  return 'neutral';
}

export function retrievalStatusVariant(status: string): BadgeVariant {
  const norm = status.trim().toUpperCase();
  if (norm === 'RETRIEVED') return 'include';
  if (norm === 'NOT_RETRIEVED') return 'exclude';
  if (norm === 'SOUGHT') return 'review';
  return 'neutral';
}

export function rmnDimVariant(status: string): BadgeVariant {
  const norm = status.trim().toUpperCase();
  if (norm === 'R') return 'include';
  if (norm === 'M') return 'review';
  return 'neutral';
}

export function sourceRowStatusVariant(status: string): BadgeVariant {
  const norm = status.trim().toUpperCase();
  if (norm === 'PRIMARY') return 'include';
  if (norm === 'INVALID') return 'exclude';
  if (norm === 'REMOVED_AUTOMATION') return 'review';
  return 'neutral';
}

export function shortStageLabel(stage: JourneyStage): string {
  if (stage === 'DEDUP') return 'Dup';
  if (stage === 'RET') return 'Ret';
  return stage;
}

export function stageAnchorId(stage: JourneyStage): string {
  switch (stage) {
    case 'IN':
      return 'journey-proof-stage0';
    case 'DEDUP':
      return 'journey-proof-dedup';
    case 'S1':
      return 'journey-proof-stage1';
    case 'RET':
      return 'journey-proof-retrieval';
    case 'S2':
      return 'journey-proof-stage2';
    case 'S3':
      return 'journey-proof-stage3';
    case 'S4':
      return 'journey-proof-stage4';
  }
}

export function formatTerminalDisplay(
  row: Pick<JourneyRecordRowDto, 'terminalBucket' | 'terminalLabel' | 'primaryReason'>
): { readonly label: string; readonly reasonChip: string | null; readonly variant: BadgeVariant } {
  let label = formatJourneyDisplayText(row.terminalLabel);
  const rawReason = row.primaryReason ? formatJourneyDisplayText(row.primaryReason).trim() : '';
  const reasonChip = rawReason && rawReason.toUpperCase() !== 'NONE' ? rawReason : null;
  if (reasonChip) {
    const escaped = reasonChip.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    label = label.replace(new RegExp(`\\s*\\(${escaped}\\)\\s*$`, 'i'), '').trim();
  }
  let variant: BadgeVariant = 'neutral';
  if (
    row.terminalBucket === 's4_coded' ||
    row.terminalBucket === 'total_included' ||
    row.terminalBucket === 'db_included' ||
    row.terminalBucket === 'other_included' ||
    row.terminalBucket === 's3_appraised'
  ) {
    variant = 'include';
  } else if (row.terminalBucket === 'db_excluded_s1' || row.terminalBucket === 'db_excluded_s2') {
    variant = 'exclude';
  } else if (
    row.terminalBucket === 'db_not_retrieved' ||
    row.terminalBucket === 's4_pending' ||
    row.terminalBucket === 's4_withheld'
  ) {
    variant = 'review';
  }
  return { label, reasonChip, variant };
}

export function countActiveJourneyFilters(filters: JourneyUiFilters): number {
  let count = 0;
  if (filters.bucket !== 'ALL') count += 1;
  if (filters.arm !== 'ALL') count += 1;
  if (filters.sourceDb !== 'ALL') count += 1;
  if (filters.exclusionCode !== 'ALL') count += 1;
  if (filters.actor !== 'ALL') count += 1;
  if (filters.qaBand !== 'ALL') count += 1;
  if (filters.codingStatus !== 'ALL') count += 1;
  if (filters.q.trim().length > 0) count += 1;
  return count;
}

export function formatPageRange(page: number, pageSize: number, total: number): string {
  if (total <= 0) return '0 records';
  const start = (Math.max(1, page) - 1) * pageSize + 1;
  const end = Math.min(total, start + pageSize - 1);
  return `${start.toLocaleString()}–${end.toLocaleString()} of ${total.toLocaleString()}`;
}
