import type { CodebookField, PortablePaperRecordV2 } from '@slr-magic/contracts';
import type { StudioChartId } from './echarts-studio-catalog.js';
import { extractFieldTokens } from '../metrics/codebook-metrics.js';

export function buildHistogramBins(values: number[]): { labels: string[]; counts: number[] } {
  if (values.length === 0) return { labels: [], counts: [] };
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (min === max) {
    return { labels: [String(Number(min.toFixed(2)))], counts: [values.length] };
  }
  const binCount = Math.max(1, Math.min(12, Math.ceil(Math.log2(values.length) + 1)));
  const step = (max - min) / binCount;
  const counts = Array.from({ length: binCount }, () => 0);
  const labels = Array.from({ length: binCount }, (_, idx) => {
    const start = Number((min + idx * step).toFixed(2));
    const end = Number((min + (idx + 1) * step).toFixed(2));
    return `${start}–${end}`;
  });
  for (const val of values) {
    const rawIdx = Math.floor((val - min) / step);
    const idx = Math.min(binCount - 1, Math.max(0, rawIdx));
    counts[idx] = (counts[idx] ?? 0) + 1;
  }
  return { labels, counts };
}

export function buildFunnelAndSankeyOption(
  chartId: Extract<StudioChartId, 'decision_stage_funnel' | 'prisma_sankey_flow'>,
  records: PortablePaperRecordV2[],
  prismaCounts?: Record<string, number>,
): Record<string, unknown> {
  const identified =
    (prismaCounts?.identifiedDatabases ?? 0) +
    (prismaCounts?.identifiedRegisters ?? 0) +
    (prismaCounts?.identifiedOtherMethods ?? 0) ||
    prismaCounts?.identified ||
    records.length;
  const removedBefore = prismaCounts?.removedBeforeScreening ?? 0;
  const screened = prismaCounts?.recordsScreened ?? prismaCounts?.screened ?? Math.max(0, identified - removedBefore);
  const excludedTA = prismaCounts?.recordsExcludedTitleAbstract ?? Math.max(0, screened - (prismaCounts?.reportsSoughtForRetrieval ?? screened));
  const sought = prismaCounts?.reportsSoughtForRetrieval ?? Math.max(0, screened - excludedTA);
  const notRetrieved = prismaCounts?.reportsNotRetrieved ?? 0;
  const assessed = prismaCounts?.reportsAssessedForEligibility ?? prismaCounts?.full_text ?? Math.max(0, sought - notRetrieved);
  const included = prismaCounts?.studiesIncludedInReview ?? prismaCounts?.included ?? records.filter((r) => r.finalDecision === 'INCLUDE').length;
  const excludedFT = prismaCounts?.reportsExcludedTotal ?? Math.max(0, assessed - included);

  if (chartId === 'decision_stage_funnel') {
    return {
      title: { text: 'Screening Funnel' },
      tooltip: { trigger: 'item', formatter: '{b}: {c}' },
      series: [
        {
          name: 'Records',
          type: 'funnel',
          left: '12%',
          width: '76%',
          sort: 'descending',
          data: [
            { name: 'Identified', value: identified },
            { name: 'Screened (T&A)', value: screened },
            { name: 'Full-Text Assessed', value: assessed },
            { name: 'Included', value: included },
          ],
        },
      ],
    };
  }

  const rawLinks = [
    { source: 'Identified', target: 'Removed Before Screening', value: removedBefore },
    { source: 'Identified', target: 'Screened (T&A)', value: screened },
    { source: 'Screened (T&A)', target: 'Excluded (T&A)', value: excludedTA },
    { source: 'Screened (T&A)', target: 'Reports Sought', value: sought },
    { source: 'Reports Sought', target: 'Not Retrieved', value: notRetrieved },
    { source: 'Reports Sought', target: 'Full-Text Assessed', value: assessed },
    { source: 'Full-Text Assessed', target: 'Excluded (Full-Text)', value: excludedFT },
    { source: 'Full-Text Assessed', target: 'Included Studies', value: included },
  ].filter((link) => link.value > 0);

  const usedNodeNames = new Set<string>();
  for (const link of rawLinks) {
    usedNodeNames.add(link.source);
    usedNodeNames.add(link.target);
  }
  if (usedNodeNames.size === 0) {
    usedNodeNames.add('Identified');
  }

  return {
    title: { text: 'PRISMA Flow Sankey' },
    tooltip: { trigger: 'item', triggerOn: 'mousemove' },
    series: [
      {
        type: 'sankey',
        emphasis: { focus: 'adjacency' },
        nodeAlign: 'justify',
        data: Array.from(usedNodeNames).map((name) => ({ name })),
        links: rawLinks,
      },
    ],
  };
}

export function buildParetoChartOption(
  records: PortablePaperRecordV2[],
  exclusionReasons?: Record<string, number>,
): Record<string, unknown> {
  const entries =
    exclusionReasons && Object.keys(exclusionReasons).length > 0
      ? Object.entries(exclusionReasons)
          .filter(([, count]) => count > 0)
          .sort((a, b) => b[1] - a[1])
      : (() => {
          const counts = new Map<string, number>();
          for (const r of records) {
            const key = `${r.finalStage}:${r.finalDecision}`;
            counts.set(key, (counts.get(key) ?? 0) + 1);
          }
          return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
        })();

  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  let running = 0;
  const cumulativePct = entries.map(([, count]) => {
    running += count;
    return total > 0 ? Number(((running / total) * 100).toFixed(1)) : 0;
  });

  return {
    title: {
      text:
        exclusionReasons && Object.keys(exclusionReasons).length > 0
          ? 'Exclusion Reason Pareto'
          : 'Decision & Stage Distribution (Pareto)',
    },
    tooltip: { trigger: 'axis' },
    legend: { data: ['Count', 'Cumulative %'] },
    xAxis: { type: 'category', data: entries.map(([k]) => k) },
    yAxis: [
      { type: 'value', name: 'Count' },
      { type: 'value', name: 'Cumulative %', min: 0, max: 100 },
    ],
    series: [
      { name: 'Count', type: 'bar', yAxisIndex: 0, data: entries.map(([, v]) => v) },
      { name: 'Cumulative %', type: 'line', yAxisIndex: 1, smooth: false, data: cumulativePct },
    ],
  };
}

export function computeFieldGroundingRate(
  records: PortablePaperRecordV2[],
  field: CodebookField,
): number {
  const populated = records.filter((r) => extractFieldTokens(r, field).length > 0);
  if (populated.length === 0) return 0;
  const grounded = populated.filter((r) =>
    (r.verifiedQuotes ?? []).some((q) => q.fieldKey === field.key && q.verified),
  ).length;
  return Number(((grounded / populated.length) * 100).toFixed(1));
}
