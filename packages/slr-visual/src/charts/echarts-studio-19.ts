import type { CodebookField } from '@slr-magic/contracts';
import {
  aggregateProvenanceBreakdown,
  aggregateVenueDistribution,
  aggregateYearTrend,
} from '../metrics/codebook-metrics.js';
import type { StudioChartId } from './echarts-studio-catalog.js';
import {
  buildCodebookAndQualityChartOption,
  type StudioChartContext,
} from './echarts-studio-extra.js';

export type { StudioChartContext };

function pickField(fields: CodebookField[], key?: string, fallbackIdx = 0): CodebookField | undefined {
  if (key) {
    const found = fields.find((f) => f.key === key);
    if (found) return found;
  }
  return fields[fallbackIdx] ?? fields[0];
}

function pickNumericField(fields: CodebookField[], key?: string): CodebookField | undefined {
  if (key) {
    const found = fields.find((f) => f.key === key);
    if (found) return found;
  }
  return fields.find((f) => f.type === 'number_with_unit') ?? fields[0];
}

export function buildStudioChartOption(
  chartId: StudioChartId,
  ctx: StudioChartContext,
): Record<string, unknown> {
  const { records, fields } = ctx;
  const primaryField = pickField(fields, ctx.primaryFieldKey, 0);
  const secondaryField = pickField(fields, ctx.secondaryFieldKey, 1);
  const numericField = pickNumericField(fields, ctx.numericFieldKey);

  switch (chartId) {
    case 'year_trend': {
      const trend = aggregateYearTrend(records);
      return {
        title: { text: 'Publication Year & Provenance Trend' },
        tooltip: { trigger: 'axis' },
        legend: { data: ['HUMAN_VERIFIED', 'HUMAN_SUPERVISED_UNANIMOUS', 'PENDING'] },
        xAxis: { type: 'category', data: trend.map((p) => String(p.year)) },
        yAxis: { type: 'value' },
        series: [
          { name: 'HUMAN_VERIFIED', type: 'bar', stack: 'prov', data: trend.map((p) => p.humanVerified) },
          {
            name: 'HUMAN_SUPERVISED_UNANIMOUS',
            type: 'bar',
            stack: 'prov',
            data: trend.map((p) => p.humanSupervisedUnanimous),
          },
          { name: 'PENDING', type: 'bar', stack: 'prov', data: trend.map((p) => p.pending) },
        ],
      };
    }

    case 'provenance_donut': {
      const prov = aggregateProvenanceBreakdown(records);
      return {
        title: { text: 'HITL Provenance Authority Breakdown' },
        tooltip: { trigger: 'item' },
        series: [
          {
            type: 'pie',
            radius: ['45%', '72%'],
            data: [
              { name: 'HUMAN_VERIFIED', value: prov.humanVerified },
              { name: 'HUMAN_SUPERVISED_UNANIMOUS', value: prov.humanSupervisedUnanimous },
              { name: 'PENDING', value: prov.pending },
            ],
          },
        ],
      };
    }

    case 'venue_bar': {
      const venues = aggregateVenueDistribution(records).slice(0, 12);
      return {
        title: { text: 'Top Publication Venues' },
        tooltip: { trigger: 'axis' },
        xAxis: { type: 'value' },
        yAxis: { type: 'category', data: venues.map((v) => v.venue) },
        series: [{ name: 'Papers', type: 'bar', data: venues.map((v) => v.count) }],
      };
    }

    case 'decision_stage_funnel':
    case 'prisma_sankey_flow': {
      const counts = ctx.prismaCounts ?? {
        identified: records.length,
        screened: records.length,
        full_text: records.length,
        included: records.filter((r) => r.finalDecision === 'INCLUDE').length,
      };
      const entries = Object.entries(counts);
      return {
        title: { text: chartId === 'decision_stage_funnel' ? 'Screening Funnel' : 'PRISMA Flow Counts' },
        tooltip: { trigger: 'axis' },
        xAxis: { type: 'category', data: entries.map(([k]) => k) },
        yAxis: { type: 'value' },
        series: [{ name: 'Records', type: 'bar', data: entries.map(([, v]) => v) }],
      };
    }

    case 'exclusion_reason_pareto': {
      const counts = new Map<string, number>();
      for (const r of records) {
        const key = `${r.finalStage}:${r.finalDecision}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      const entries = Array.from(counts.entries());
      return {
        title: { text: 'Decision & Stage Distribution' },
        tooltip: { trigger: 'axis' },
        xAxis: { type: 'category', data: entries.map(([k]) => k) },
        yAxis: { type: 'value' },
        series: [{ type: 'bar', data: entries.map(([, v]) => v) }],
      };
    }

    case 'author_productivity_bar': {
      const counts = new Map<string, number>();
      for (const r of records) {
        for (const author of r.authors) {
          const clean = author.trim();
          if (clean) counts.set(clean, (counts.get(clean) ?? 0) + 1);
        }
      }
      const top = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12);
      return {
        title: { text: 'Top Contributing Authors' },
        tooltip: { trigger: 'axis' },
        xAxis: { type: 'value' },
        yAxis: { type: 'category', data: top.map(([a]) => a) },
        series: [{ type: 'bar', data: top.map(([, c]) => c) }],
      };
    }

    default:
      return buildCodebookAndQualityChartOption(
        chartId,
        ctx,
        primaryField,
        secondaryField,
        numericField,
      );
  }
}
