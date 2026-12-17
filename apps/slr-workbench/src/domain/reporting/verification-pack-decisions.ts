import { escapeCsv } from '../coding/exports-columns';
import { computeEffectiveScreeningStatus } from '../screening/effective-status';
import type { EffectiveScreeningStatus, ExclusionCode } from '../screening/types';
import { err, ok, type Result } from '../shared/result';
import type {
  VerificationPackDecisionChangeItem,
  VerificationPackDecisionsSinceDocument,
  VerificationPackStage2HistoryInput,
} from './verification-pack-types';

export const DEFAULT_DECISIONS_SINCE_DAYS = 3;

const MS_PER_DAY = 86_400_000;

export interface ResolvedSinceCutoff {
  readonly sinceDate: string;
  readonly sinceIso: string;
  readonly sinceMs: number;
}

export function getDefaultDecisionsSinceDate(nowIso: string): string {
  const parsed = Date.parse(nowIso);
  const baseDate = Number.isFinite(parsed)
    ? new Date(parsed)
    : new Date(`${nowIso.slice(0, 10)}T00:00:00.000Z`);
  const utcDayMs = Date.UTC(
    baseDate.getUTCFullYear(),
    baseDate.getUTCMonth(),
    baseDate.getUTCDate()
  );
  return new Date(utcDayMs - DEFAULT_DECISIONS_SINCE_DAYS * MS_PER_DAY)
    .toISOString()
    .slice(0, 10);
}

export function resolveDecisionsSinceCutoff(
  nowIso: string,
  rawSince?: string | null
): Result<ResolvedSinceCutoff> {
  const trimmed = typeof rawSince === 'string' ? rawSince.trim() : '';
  if (!trimmed) {
    const sinceDate = getDefaultDecisionsSinceDate(nowIso);
    const sinceIso = `${sinceDate}T00:00:00.000Z`;
    return ok({ sinceDate, sinceIso, sinceMs: Date.parse(sinceIso) });
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parts = trimmed.split('-').map(Number);
    const y = parts[0]!;
    const m = parts[1]!;
    const d = parts[2]!;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (
      dt.getUTCFullYear() !== y ||
      dt.getUTCMonth() !== m - 1 ||
      dt.getUTCDate() !== d
    ) {
      return err('VALIDATION_ERROR', `Invalid 'since' date: '${rawSince}'.`);
    }
    const sinceIso = `${trimmed}T00:00:00.000Z`;
    return ok({ sinceDate: trimmed, sinceIso, sinceMs: dt.getTime() });
  }
  if (/^\d{4}-\d{2}-\d{2}T.+?(?:Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    const ms = Date.parse(trimmed);
    if (!Number.isFinite(ms)) {
      return err('VALIDATION_ERROR', `Invalid 'since' timestamp: '${rawSince}'.`);
    }
    const sinceIso = new Date(ms).toISOString();
    return ok({ sinceDate: sinceIso.slice(0, 10), sinceIso, sinceMs: ms });
  }
  return err(
    'VALIDATION_ERROR',
    `Invalid 'since' date: '${rawSince}'. Expected YYYY-MM-DD or ISO-8601 UTC timestamp.`
  );
}

function sortChronologically<T extends { readonly createdAt: string }>(
  items: readonly T[]
): T[] {
  return items
    .map((item, idx) => ({ item, idx, ms: Date.parse(item.createdAt) }))
    .sort((a, b) => {
      if (Number.isFinite(a.ms) && Number.isFinite(b.ms)) {
        if (a.ms !== b.ms) return a.ms - b.ms;
      } else {
        const cmp = a.item.createdAt.localeCompare(b.item.createdAt);
        if (cmp !== 0) return cmp;
      }
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

function resolveCriterion(status: EffectiveScreeningStatus): ExclusionCode | null {
  if (status.effectiveDecision !== 'EXCLUDE') return null;
  if (status.effectivePrimaryCode && status.effectivePrimaryCode !== 'NONE') {
    return status.effectivePrimaryCode;
  }
  return null;
}

function hasEffectiveStage2DecisionChanged(
  prev: EffectiveScreeningStatus,
  curr: EffectiveScreeningStatus
): boolean {
  if (prev.effectiveDecision !== curr.effectiveDecision) return true;
  if (
    curr.effectiveDecision === 'EXCLUDE' &&
    prev.effectivePrimaryCode !== curr.effectivePrimaryCode
  ) {
    return true;
  }
  return false;
}

function resolveStatusTimestamp(status: EffectiveScreeningStatus): string | null {
  if (status.source === 'HUMAN' && status.latestHumanDecision) {
    return status.latestHumanDecision.createdAt;
  }
  if (status.source === 'AI' && status.latestStageResult) {
    return status.latestStageResult.createdAt;
  }
  return null;
}

function evaluateRecordDecisionChange(
  entry: VerificationPackStage2HistoryInput,
  sinceMs: number
): VerificationPackDecisionChangeItem | null {
  const stageResults = sortChronologically(entry.stageResults);
  const humanDecisions = sortChronologically(entry.humanDecisions);
  const current = computeEffectiveScreeningStatus({
    recordId: entry.record.id,
    stageResults,
    humanDecisions,
  });
  const timestamp = resolveStatusTimestamp(current);
  if (!timestamp) return null;
  const tsMs = Date.parse(timestamp);
  if (!Number.isFinite(tsMs) || tsMs < sinceMs) return null;

  const previous = computeEffectiveScreeningStatus({
    recordId: entry.record.id,
    stageResults: stageResults.filter((sr) => Date.parse(sr.createdAt) < sinceMs),
    humanDecisions: humanDecisions.filter((hd) => Date.parse(hd.createdAt) < sinceMs),
  });
  if (!hasEffectiveStage2DecisionChanged(previous, current)) return null;

  const humanNote =
    current.source === 'HUMAN' && current.latestHumanDecision
      ? current.latestHumanDecision.rationale
      : null;

  return {
    record_id: entry.record.id,
    short_id: entry.record.id.slice(-8),
    title: entry.record.title,
    previous_effective_decision: previous.effectiveDecision,
    current_effective_decision: current.effectiveDecision,
    criterion: resolveCriterion(current),
    human_note: humanNote,
    timestamp,
  };
}

export function buildVerificationPackDecisionsSince(input: {
  readonly projectId: string;
  readonly exportedAt: string;
  readonly protocolVersionId: string | null;
  readonly protocolSemver: string | null;
  readonly sinceDate: string;
  readonly sinceIso: string;
  readonly sinceMs: number;
  readonly records: readonly VerificationPackStage2HistoryInput[];
}): {
  readonly document: VerificationPackDecisionsSinceDocument;
  readonly decisionsSinceJson: string;
  readonly decisionsSinceCsv: string;
} {
  const decisions = input.records
    .map((entry) => evaluateRecordDecisionChange(entry, input.sinceMs))
    .filter((item): item is VerificationPackDecisionChangeItem => item !== null)
    .sort((a, b) => {
      const diff = Date.parse(b.timestamp) - Date.parse(a.timestamp);
      if (diff !== 0) return diff;
      return a.record_id.localeCompare(b.record_id);
    });

  const document: VerificationPackDecisionsSinceDocument = {
    schema_version: 'm5.40.3-decisions-since-v1',
    project_id: input.projectId,
    exported_at: input.exportedAt,
    protocol_version_id: input.protocolVersionId,
    protocol_semver: input.protocolSemver,
    since_date: input.sinceDate,
    since_iso: input.sinceIso,
    changed_count: decisions.length,
    decisions,
  };

  const csvHeader = [
    'record_id',
    'short_id',
    'title',
    'previous_effective_decision',
    'current_effective_decision',
    'criterion',
    'human_note',
    'timestamp',
  ].join(',');
  const csvLines = [csvHeader];
  for (const d of decisions) {
    csvLines.push(
      [
        d.record_id,
        d.short_id,
        d.title,
        d.previous_effective_decision ?? '',
        d.current_effective_decision ?? '',
        d.criterion ?? '',
        d.human_note ?? '',
        d.timestamp,
      ]
        .map(escapeCsv)
        .join(',')
    );
  }

  return {
    document,
    decisionsSinceJson: `${JSON.stringify(document, null, 2)}\n`,
    decisionsSinceCsv: `${csvLines.join('\n')}\n`,
  };
}
