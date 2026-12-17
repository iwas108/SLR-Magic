import type { Prisma2020FlowMetrics } from './types';
import { PRISMA_STUDY_COUNTING_RULE } from './prisma-study-grouping';

export const NO_REASON_RECORDED_LABEL = 'No reason recorded';

export const CANONICAL_NOT_RETRIEVED_REASON_ORDER = [
  'Paywalled',
  'UNLOCATABLE',
  'RETRACTED',
  'BROKEN_DOI',
  'OTHER',
] as const;

export interface PrismaNotRetrievedReasonCount {
  readonly reason: string;
  readonly count: number;
}

export interface MethodsLogPrismaSummary {
  readonly databases: {
    readonly reportsSought: number;
    readonly reportsNotRetrieved: number;
    readonly notRetrievedReasons: ReadonlyArray<PrismaNotRetrievedReasonCount>;
    readonly reportsAssessed: number;
    readonly reportsExcluded: number;
    readonly studiesIncluded: number;
    readonly reportsOfIncludedStudies: number;
    readonly additionalReports: number;
  };
  readonly otherMethods: {
    readonly reportsSought: number;
    readonly reportsNotRetrieved: number;
    readonly notRetrievedReasons: ReadonlyArray<PrismaNotRetrievedReasonCount>;
    readonly reportsAssessed: number;
    readonly reportsExcluded: number;
    readonly studiesIncluded: number;
    readonly reportsOfIncludedStudies: number;
    readonly additionalReports: number;
  };
  readonly totalStudiesIncluded: number;
  readonly totalReportsOfIncludedStudies: number;
  readonly additionalReportsOfIncludedStudies: number;
  readonly studyCountingRule: string;
  readonly reconciliation: Prisma2020FlowMetrics['reconciliation'];
}

export function normalizeNotRetrievedReasonLabel(raw?: string | null): string {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return NO_REASON_RECORDED_LABEL;
  const upper = trimmed.toUpperCase();
  if (upper === 'PAYWALLED' || upper === 'NO_ACCESS') {
    return 'Paywalled';
  }
  return trimmed;
}

export function compareNotRetrievedReasonLabels(a: string, b: string): number {
  if (a === b) return 0;
  if (a === NO_REASON_RECORDED_LABEL) return 1;
  if (b === NO_REASON_RECORDED_LABEL) return -1;
  const idxA = (CANONICAL_NOT_RETRIEVED_REASON_ORDER as readonly string[]).indexOf(a);
  const idxB = (CANONICAL_NOT_RETRIEVED_REASON_ORDER as readonly string[]).indexOf(b);
  if (idxA !== -1 && idxB !== -1) return idxA - idxB;
  if (idxA !== -1) return -1;
  if (idxB !== -1) return 1;
  return a.localeCompare(b);
}

export function isNotRetrievedEvent(ev: {
  readonly retrieved: boolean;
  readonly pending?: boolean;
  readonly reason?: string | null;
}): boolean {
  if (ev.retrieved) return false;
  if (ev.pending === false) return true;
  return !ev.pending && Boolean(ev.reason?.trim());
}

export function isAwaitingRetrievalEvent(ev: {
  readonly retrieved: boolean;
  readonly pending?: boolean;
  readonly reason?: string | null;
}): boolean {
  if (ev.pending) return true;
  return !ev.retrieved && ev.pending !== false && !ev.reason?.trim();
}

export function mapNotRetrievedReasons(
  events: ReadonlyArray<{ readonly reason?: string | null }>
): PrismaNotRetrievedReasonCount[] {
  const reasonCounts = new Map<string, number>();
  for (const ev of events) {
    const reason = normalizeNotRetrievedReasonLabel(ev.reason);
    reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1); // invariant-ok: frequency map counter initialization
  }
  return Array.from(reasonCounts.entries())
    .filter(([, count]) => count > 0)
    .sort(([a], [b]) => compareNotRetrievedReasonLabels(a, b))
    .map(([reason, count]) => ({ reason, count }));
}

export function computeNotRetrievedReasonsDiff(
  totalNotRetrieved: number,
  reasons: ReadonlyArray<PrismaNotRetrievedReasonCount>
): number {
  const sum = reasons.reduce((acc, r) => acc + r.count, 0);
  return totalNotRetrieved - sum;
}

export function hasPrismaReconciliationDiscrepancy(diffs: {
  readonly databaseScreeningDiff: number;
  readonly retrievalDiff: number;
  readonly eligibilityDiff: number;
  readonly notRetrievedReasonsDiff: number;
  readonly otherIdentificationDiff: number;
  readonly otherScreeningDiff: number;
  readonly otherRetrievalDiff: number;
  readonly otherNotRetrievedReasonsDiff: number;
  readonly otherEligibilityDiff: number;
  readonly includedTotalDiff: number;
  readonly includedStudiesSumDiff?: number;
  readonly databaseIncludedReportsDiff?: number;
  readonly otherIncludedReportsDiff?: number;
}): boolean {
  return (
    diffs.databaseScreeningDiff !== 0 ||
    diffs.retrievalDiff !== 0 ||
    diffs.eligibilityDiff !== 0 ||
    diffs.notRetrievedReasonsDiff !== 0 ||
    diffs.otherIdentificationDiff !== 0 ||
    diffs.otherScreeningDiff !== 0 ||
    diffs.otherRetrievalDiff !== 0 ||
    diffs.otherNotRetrievedReasonsDiff !== 0 ||
    diffs.otherEligibilityDiff !== 0 ||
    diffs.includedTotalDiff !== 0 ||
    (diffs.includedStudiesSumDiff !== undefined && diffs.includedStudiesSumDiff !== 0) ||
    (diffs.databaseIncludedReportsDiff !== undefined && diffs.databaseIncludedReportsDiff !== 0) ||
    (diffs.otherIncludedReportsDiff !== undefined && diffs.otherIncludedReportsDiff !== 0)
  );
}

export function buildMethodsLogPrismaSummary(
  metrics: Prisma2020FlowMetrics
): MethodsLogPrismaSummary {
  const dbReasons = metrics.fulltextNotRetrievedReasons
    .filter((r) => r.count > 0)
    .map((r) => ({ reason: r.reason, count: r.count }));
  const otherReasons = (metrics.otherMethodsNotRetrievedReasons ?? [])
    .filter((r) => r.count > 0)
    .map((r) => ({ reason: r.reason, count: r.count }));
  const otherReportsOfIncluded =
    metrics.otherMethodsReportsOfIncludedStudies ?? metrics.otherMethodsStudiesIncluded;
  const dbStudiesIncluded =
    metrics.databaseStudiesIncluded ??
    Math.max(0, metrics.totalStudiesIncluded - metrics.otherMethodsStudiesIncluded);
  const dbReportsOfIncluded =
    metrics.databaseReportsOfIncludedStudies ??
    Math.max(0, metrics.totalReportsOfIncludedStudies - otherReportsOfIncluded);

  return {
    databases: {
      reportsSought: metrics.fulltextReportsSought,
      reportsNotRetrieved: metrics.fulltextReportsNotRetrieved,
      notRetrievedReasons: dbReasons,
      reportsAssessed: metrics.fulltextReportsAssessed,
      reportsExcluded: metrics.fulltextReportsExcluded,
      studiesIncluded: dbStudiesIncluded,
      reportsOfIncludedStudies: dbReportsOfIncluded,
      additionalReports: metrics.databaseAdditionalReports ?? 0, // invariant-ok: optional PRISMA field
    },
    otherMethods: {
      reportsSought: metrics.otherMethodsReportsSought,
      reportsNotRetrieved: metrics.otherMethodsReportsNotRetrieved,
      notRetrievedReasons: otherReasons,
      reportsAssessed: metrics.otherMethodsReportsAssessed,
      reportsExcluded: metrics.otherMethodsReportsExcluded,
      studiesIncluded: metrics.otherMethodsStudiesIncluded,
      reportsOfIncludedStudies: otherReportsOfIncluded,
      additionalReports: metrics.otherMethodsAdditionalReports ?? 0, // invariant-ok: optional PRISMA field
    },
    totalStudiesIncluded: metrics.totalStudiesIncluded,
    totalReportsOfIncludedStudies: metrics.totalReportsOfIncludedStudies,
    additionalReportsOfIncludedStudies: metrics.additionalReportsOfIncludedStudies ?? 0, // invariant-ok: optional PRISMA field
    studyCountingRule: PRISMA_STUDY_COUNTING_RULE,
    reconciliation: metrics.reconciliation,
  };
}
