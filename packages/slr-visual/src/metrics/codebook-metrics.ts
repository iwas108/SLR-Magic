import type { CodebookField, PortablePaperRecordV2, ProvenanceBadge } from '@slr-magic/contracts';
import type {
  CodebookFieldMetricSummary,
  CodebookTagMetric,
  CooccurrenceMatrix,
  NumericDistributionSummary,
  ProvenanceCounts,
  VenueDistributionItem,
  YearTrendPoint,
} from './codebook-metric-types.js';

export type {
  CodebookFieldMetricSummary,
  CodebookTagMetric,
  CooccurrenceMatrix,
  NumericDistributionSummary,
  ProvenanceCounts,
  VenueDistributionItem,
  YearTrendPoint,
};

export function allocateHareHamiltonPercentages(counts: number[], decimals = 1): number[] {
  if (counts.length === 0) return [];
  const total = counts.reduce((acc, c) => acc + Math.max(0, c), 0);
  if (total <= 0) return counts.map(() => 0);

  const factor = Math.pow(10, decimals);
  const targetUnits = Math.round(100 * factor);
  const exactUnits = counts.map((c) => (Math.max(0, c) / total) * targetUnits);
  const floored = exactUnits.map((u) => Math.floor(u));
  const remainderUnits = targetUnits - floored.reduce((acc, u) => acc + u, 0);

  const ranked = exactUnits
    .map((u, idx) => ({ idx, frac: u - (floored[idx] ?? 0) }))
    .sort((a, b) => (b.frac !== a.frac ? b.frac - a.frac : a.idx - b.idx));

  for (let i = 0; i < remainderUnits; i += 1) {
    const target = ranked[i % ranked.length];
    if (target) {
      floored[target.idx] = (floored[target.idx] ?? 0) + 1;
    }
  }

  return floored.map((u) => Number((u / factor).toFixed(decimals)));
}

function normalizeToken(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'boolean') return raw ? 'Yes' : 'No';
  if (typeof raw === 'number') return Number.isFinite(raw) ? String(raw) : null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0 || trimmed.toUpperCase() === 'NR') return null;
    return trimmed;
  }
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if ('value' in obj) return normalizeToken(obj.value);
    if ('label' in obj) return normalizeToken(obj.label);
    if ('quote' in obj) return normalizeToken(obj.quote);
  }
  return null;
}

export function extractFieldTokens(record: PortablePaperRecordV2, field: CodebookField): string[] {
  const raw = record.extracted?.[field.key];
  if (raw === null || raw === undefined) return [];

  if (Array.isArray(raw)) {
    const tokens: string[] = [];
    for (const item of raw) {
      const token = normalizeToken(item);
      if (token) tokens.push(token);
    }
    return tokens;
  }

  const single = normalizeToken(raw);
  return single ? [single] : [];
}

function bumpProvenance(target: ProvenanceCounts, badge: ProvenanceBadge): void {
  if (badge === 'HUMAN_VERIFIED') target.humanVerified += 1;
  else if (badge === 'HUMAN_SUPERVISED_UNANIMOUS') target.humanSupervisedUnanimous += 1;
  else target.pending += 1;
}

export function aggregateCodebookFieldMetrics(
  records: PortablePaperRecordV2[],
  field: CodebookField,
): CodebookFieldMetricSummary {
  const totalRecords = records.length;
  let populatedRecords = 0;
  let totalTagMentions = 0;

  const map = new Map<
    string,
    { uniquePapers: number; tagMentions: number; provenance: ProvenanceCounts }
  >();

  for (const record of records) {
    const tokens = extractFieldTokens(record, field);
    if (tokens.length === 0) continue;
    populatedRecords += 1;
    totalTagMentions += tokens.length;

    const seenInRecord = new Set<string>();
    for (const token of tokens) {
      let entry = map.get(token);
      if (!entry) {
        entry = {
          uniquePapers: 0,
          tagMentions: 0,
          provenance: { humanVerified: 0, humanSupervisedUnanimous: 0, pending: 0 },
        };
        map.set(token, entry);
      }
      entry.tagMentions += 1;
      if (!seenInRecord.has(token)) {
        seenInRecord.add(token);
        entry.uniquePapers += 1;
        bumpProvenance(entry.provenance, record.provenanceBadge);
      }
    }
  }

  const ordered = Array.from(map.entries()).sort((a, b) =>
    b[1].uniquePapers !== a[1].uniquePapers
      ? b[1].uniquePapers - a[1].uniquePapers
      : a[0].localeCompare(b[0]),
  );

  const sharePercentages = allocateHareHamiltonPercentages(
    ordered.map(([, v]) => v.tagMentions),
    1,
  );

  const metrics: CodebookTagMetric[] = ordered.map(([token, data], idx) => ({
    token,
    uniquePaperCount: data.uniquePapers,
    uniquePaperPrevalencePct:
      totalRecords > 0 ? Number(((data.uniquePapers / totalRecords) * 100).toFixed(1)) : 0,
    tagShareCount: data.tagMentions,
    tagSharePct: sharePercentages[idx] ?? 0,
    provenance: data.provenance,
  }));

  return {
    fieldKey: field.key,
    fieldLabel: field.label,
    fieldType: field.type,
    totalRecords,
    populatedRecords,
    totalTagMentions,
    metrics,
  };
}

export function buildCooccurrenceMatrix(
  records: PortablePaperRecordV2[],
  fieldA: CodebookField,
  fieldB: CodebookField,
): CooccurrenceMatrix {
  const rowSet = new Set<string>();
  const colSet = new Set<string>();
  const pairCounts = new Map<string, number>();

  for (const record of records) {
    const aTokens = Array.from(new Set(extractFieldTokens(record, fieldA)));
    const bTokens = Array.from(new Set(extractFieldTokens(record, fieldB)));
    for (const a of aTokens) {
      rowSet.add(a);
      for (const b of bTokens) {
        colSet.add(b);
        const key = `${a}\u0000${b}`;
        pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
      }
    }
  }

  const rows = Array.from(rowSet).sort();
  const cols = Array.from(colSet).sort();
  const matrix = rows.map((r) => cols.map((c) => pairCounts.get(`${r}\u0000${c}`) ?? 0));
  return { rows, cols, matrix };
}

function parseLeadingNumber(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'object' && raw !== null && 'value' in raw) {
    return parseLeadingNumber((raw as Record<string, unknown>).value);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0 || trimmed.toUpperCase() === 'NR') return Number.NaN;
    const direct = Number(trimmed);
    if (Number.isFinite(direct)) return direct;
    const match = trimmed.match(/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/);
    if (match) {
      const parsed = Number(match[0]);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return Number.NaN;
}

export function extractNumericDistribution(
  records: PortablePaperRecordV2[],
  field: CodebookField,
): NumericDistributionSummary {
  const values: number[] = [];
  for (const record of records) {
    const raw = record.extracted?.[field.key];
    const candidate = parseLeadingNumber(raw);
    if (Number.isFinite(candidate)) values.push(candidate);
  }
  values.sort((a, b) => a - b);
  if (values.length === 0) {
    return { fieldKey: field.key, unit: field.unit, values: [], min: 0, max: 0, median: 0, mean: 0 };
  }
  const mid = Math.floor(values.length / 2);
  const midVal = values[mid] ?? 0;
  const prevVal = values[mid - 1] ?? midVal;
  const median = values.length % 2 === 0 ? (prevVal + midVal) / 2 : midVal;
  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  return {
    fieldKey: field.key,
    unit: field.unit,
    values,
    min: values[0] ?? 0,
    max: values[values.length - 1] ?? 0,
    median: Number(median.toFixed(4)),
    mean: Number(mean.toFixed(4)),
  };
}

export function aggregateYearTrend(records: PortablePaperRecordV2[]): YearTrendPoint[] {
  const byYear = new Map<number, YearTrendPoint>();
  for (const record of records) {
    if (typeof record.year !== 'number' || !Number.isFinite(record.year)) continue;
    let point = byYear.get(record.year);
    if (!point) {
      point = {
        year: record.year,
        total: 0,
        humanVerified: 0,
        humanSupervisedUnanimous: 0,
        pending: 0,
      };
      byYear.set(record.year, point);
    }
    point.total += 1;
    bumpProvenance(point, record.provenanceBadge);
  }
  return Array.from(byYear.values()).sort((a, b) => a.year - b.year);
}

export function aggregateVenueDistribution(records: PortablePaperRecordV2[]): VenueDistributionItem[] {
  const counts = new Map<string, number>();
  for (const record of records) {
    const venue = record.venue?.trim() || 'Unspecified';
    counts.set(venue, (counts.get(venue) ?? 0) + 1);
  }
  const ordered = Array.from(counts.entries()).sort((a, b) =>
    b[1] !== a[1] ? b[1] - a[1] : a[0].localeCompare(b[0]),
  );
  const pcts = allocateHareHamiltonPercentages(
    ordered.map(([, c]) => c),
    1,
  );
  return ordered.map(([venue, count], idx) => ({ venue, count, pct: pcts[idx] ?? 0 }));
}

export function aggregateProvenanceBreakdown(
  records: PortablePaperRecordV2[],
): ProvenanceCounts & { total: number } {
  const counts: ProvenanceCounts = {
    humanVerified: 0,
    humanSupervisedUnanimous: 0,
    pending: 0,
  };
  for (const record of records) {
    bumpProvenance(counts, record.provenanceBadge);
  }
  return { total: records.length, ...counts };
}
