import type { PrismaExclusionReasonCount, PrismaOtherMethodsSourceSummary } from './types';

export function aggregateExclusionReasons(
  items: ReadonlyArray<{ readonly primaryReason?: string | null }>,
  protocolCriteria?: ReadonlyArray<{
    readonly code: string;
    readonly title: string;
    readonly stage?: string;
  }>
): PrismaExclusionReasonCount[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const raw = item.primaryReason?.trim();
    if (!raw) continue;
    const code = raw.toUpperCase();
    counts.set(code, (counts.get(code) ?? 0) + 1); // invariant-ok: frequency map counter initialization
  }

  const result: PrismaExclusionReasonCount[] = [];

  if (protocolCriteria && protocolCriteria.length > 0) {
    for (const crit of protocolCriteria) {
      const codeKey = crit.code.trim().toUpperCase();
      const count = counts.get(codeKey);
      if (count && count > 0) {
        const label = `${crit.code} (${crit.title.trim()})`;
        result.push({
          code: crit.code,
          label,
          count,
        });
        counts.delete(codeKey);
      }
    }
  }

  // Any leftover codes not explicitly in protocolCriteria
  const leftoverCodes = Array.from(counts.keys()).sort();
  for (const code of leftoverCodes) {
    const count = counts.get(code)!;
    result.push({
      code,
      label: code,
      count,
    });
  }

  return result;
}

export { mapNotRetrievedReasons } from './prisma-not-retrieved';

export function aggregateAnyCodeExclusionReasons(
  items: ReadonlyArray<{ readonly allReasons?: ReadonlyArray<string> | null; readonly primaryReason?: string | null }>,
  protocolCriteria?: ReadonlyArray<{
    readonly code: string;
    readonly title: string;
    readonly stage?: string;
  }>
): PrismaExclusionReasonCount[] {
  const flattened: Array<{ primaryReason?: string | null }> = [];
  for (const item of items) {
    if (item.allReasons && item.allReasons.length > 0) {
      for (const code of item.allReasons) {
        flattened.push({ primaryReason: code });
      }
    } else if (item.primaryReason) {
      flattened.push({ primaryReason: item.primaryReason });
    }
  }
  return aggregateExclusionReasons(flattened, protocolCriteria);
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

interface ParsedDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

function parseIsoDate(d: string): ParsedDate | null {
  const m = d.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  const year = Number.parseInt(m[1]!, 10);
  const month = Number.parseInt(m[2]!, 10);
  const day = Number.parseInt(m[3]!, 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export function formatSearchDates(dates: ReadonlyArray<string>): string {
  const parsed = dates
    .map(parseIsoDate)
    .filter((d): d is ParsedDate => d !== null)
    .sort((a, b) => (a.year !== b.year ? a.year - b.year : a.month !== b.month ? a.month - b.month : a.day - b.day));

  if (parsed.length === 0) return '';
  const first = parsed[0]!;
  const last = parsed[parsed.length - 1]!;
  const firstM = MONTH_NAMES[first.month - 1]!;
  const lastM = MONTH_NAMES[last.month - 1]!;

  if (first.year === last.year && first.month === last.month && first.day === last.day) {
    return `${first.day} ${firstM} ${first.year}`;
  }
  if (first.year === last.year && first.month === last.month) {
    return `${first.day}–${last.day} ${firstM} ${first.year}`;
  }
  if (first.year === last.year) {
    return `${first.day} ${firstM} – ${last.day} ${lastM} ${first.year}`;
  }
  return `${first.day} ${firstM} ${first.year} – ${last.day} ${lastM} ${last.year}`;
}

function computeDateRangeKeys(dates: ReadonlyArray<string>): { earliestKey: number; latestKey: number } {
  let earliest = Number.POSITIVE_INFINITY;
  let latest = Number.NEGATIVE_INFINITY;
  for (const d of dates) {
    const p = parseIsoDate(d);
    if (!p) continue;
    const key = p.year * 10000 + p.month * 100 + p.day;
    if (key < earliest) earliest = key;
    if (key > latest) latest = key;
  }
  return { earliestKey: earliest, latestKey: latest };
}

export function deriveSearchDateSummary(
  searches: ReadonlyArray<{ readonly sourceDb: string; readonly prismaColumn: string; readonly searchDate: string }>
): string {
  const dbDates: string[] = [];
  const otherBySource = new Map<string, string[]>();
  for (const s of searches) {
    const d = s.searchDate?.trim();
    if (!d) continue;
    if (s.prismaColumn === 'DATABASES') dbDates.push(d);
    else {
      const src = s.sourceDb?.trim() || 'Other methods';
      const list = otherBySource.get(src) ?? [];
      list.push(d);
      otherBySource.set(src, list);
    }
  }
  const entries: Array<{ text: string; earliestKey: number; latestKey: number; isDatabases: boolean }> = [];
  if (dbDates.length > 0) {
    const formatted = formatSearchDates(dbDates);
    const prefix = new Set(dbDates.map((x) => x.slice(0, 10))).size > 1 ? 'searches' : 'search';
    if (formatted) entries.push({ text: `${prefix} ${formatted}`, ...computeDateRangeKeys(dbDates), isDatabases: true });
  }
  for (const [source, dates] of otherBySource.entries()) {
    const formatted = formatSearchDates(dates);
    if (formatted) entries.push({ text: `${source} ${formatted}`, ...computeDateRangeKeys(dates), isDatabases: false });
  }
  entries.sort((a, b) =>
    (a.earliestKey - b.earliestKey) || (a.latestKey - b.latestKey) || (a.isDatabases === b.isDatabases ? 0 : a.isDatabases ? -1 : 1) || a.text.localeCompare(b.text)
  );
  return entries.map((e) => e.text).join('; ');
}

const OTHER_METHOD_ARM_LABELS: Record<string, string> = {
  BACKWARD_CITATION: 'backward',
  FORWARD_CITATION: 'forward',
  REVIEW_SEEDS: 'review seeds',
  MANUAL: 'manual',
  OTHER: 'other',
};

export function formatOtherMethodArmLabel(arm: string): string {
  return OTHER_METHOD_ARM_LABELS[arm] ?? arm;
}

export function summarizeOtherMethodsAutomationReason(
  reasons: ReadonlyArray<string>
): string | undefined {
  if (reasons.length === 0) return undefined;
  const joined = reasons.join(' ');
  const hasDocType = /(?:ineligible\s+)?document\s+type/i.test(joined);
  const hasLanguage = /non-?english|language/i.test(joined);
  if (hasDocType && hasLanguage) return 'ineligible document type or language';
  if (hasDocType) return 'ineligible document types';
  return reasons[0];
}

export function buildOtherMethodsBreakdown(
  searches: ReadonlyArray<{
    readonly id: string; readonly sourceDb: string; readonly searchArm: string;
    readonly prismaColumn: string; readonly hitsReported: number | null;
  }>,
  batches: ReadonlyArray<{
    readonly searchId: string; readonly rowsInFile: number;
    readonly automationRemovedCount: number; readonly otherRemovedCount: number;
  }>
): PrismaOtherMethodsSourceSummary[] {
  const searchById = new Map(searches.map((s) => [s.id, s]));
  const bySource = new Map<string, {
    total: number; hitsReported: number; seenSearchIds: Set<string>; arms: Map<string, number>;
  }>();

  for (const b of batches) {
    const search = searchById.get(b.searchId);
    if (!search || search.prismaColumn !== 'OTHER_METHODS') continue;
    const sourceName = search.sourceDb || 'Other methods';
    const entry = bySource.get(sourceName) ?? {
      total: 0, hitsReported: 0, seenSearchIds: new Set<string>(), arms: new Map<string, number>(),
    };
    const preRemovalCount = b.rowsInFile + b.automationRemovedCount + b.otherRemovedCount;
    entry.total += preRemovalCount;
    const armLabel = formatOtherMethodArmLabel(search.searchArm || 'OTHER');
    entry.arms.set(armLabel, (entry.arms.get(armLabel) ?? 0) + preRemovalCount); // invariant-ok: map accumulator fallback
    if (!entry.seenSearchIds.has(search.id)) {
      entry.seenSearchIds.add(search.id);
      if (typeof search.hitsReported === 'number' && search.hitsReported > 0) entry.hitsReported += search.hitsReported;
    }
    bySource.set(sourceName, entry);
  }

  return Array.from(bySource.entries()).map(([name, data]) => ({
    name,
    count: data.total,
    armBreakdown: data.arms.size > 1
      ? Array.from(data.arms.entries()).sort(([a], [b]) => a.localeCompare(b))
          .map(([arm, count]) => `${arm} ${count.toLocaleString('en-US')}`).join(', ')
      : undefined,
    hitsReported: data.hitsReported > 0 ? data.hitsReported : undefined,
  }));
}

export function computeOtherMethodsIdentificationDiff(input: {
  readonly identified: number; readonly automationRemoved: number; readonly otherRemoved: number;
  readonly duplicatesRemoved: number; readonly breakdown?: ReadonlyArray<PrismaOtherMethodsSourceSummary>;
  readonly actualUniqueRecords?: number;
}): { readonly expectedUnique: number; readonly uniqueRecords: number; readonly diff: number } {
  const expectedUnique =
    input.identified - input.automationRemoved - input.otherRemoved - input.duplicatesRemoved;
  const breakdownSum = input.breakdown && input.breakdown.length > 0
    ? input.breakdown.reduce((sum, item) => sum + item.count, 0)
    : input.identified;
  const breakdownDiff = input.identified - breakdownSum;
  const uniqueRecords = input.actualUniqueRecords ?? expectedUnique;
  const diff = breakdownDiff !== 0 ? breakdownDiff : expectedUnique < 0 ? expectedUnique : expectedUnique - uniqueRecords;
  return { expectedUnique, uniqueRecords, diff };
}

export function assertOtherMethodsPrismaCloses(metrics: {
  readonly otherMethodsRecordsIdentified: number; readonly otherMethodsAutomationRemoved?: number;
  readonly otherMethodsOtherRemoved?: number; readonly otherMethodsDuplicatesRemoved: number;
  readonly otherMethodsUniqueRecords?: number; readonly otherMethodsBreakdown?: ReadonlyArray<PrismaOtherMethodsSourceSummary>;
}): void {
  const autoRemoved = metrics.otherMethodsAutomationRemoved ?? 0; // invariant-ok: optional PRISMA field
  const otherRemoved = metrics.otherMethodsOtherRemoved ?? 0; // invariant-ok: optional PRISMA field
  const check = computeOtherMethodsIdentificationDiff({
    identified: metrics.otherMethodsRecordsIdentified, automationRemoved: autoRemoved,
    otherRemoved, duplicatesRemoved: metrics.otherMethodsDuplicatesRemoved,
    breakdown: metrics.otherMethodsBreakdown, actualUniqueRecords: metrics.otherMethodsUniqueRecords,
  });
  if (check.diff !== 0) {
    throw new Error(
      `PRISMA other-methods arithmetic does not close: identified (${metrics.otherMethodsRecordsIdentified}) - removed (${autoRemoved + otherRemoved}) - duplicates (${metrics.otherMethodsDuplicatesRemoved}) = ${check.expectedUnique}, unique = ${check.uniqueRecords}, diff = ${check.diff}.`
    );
  }
}


