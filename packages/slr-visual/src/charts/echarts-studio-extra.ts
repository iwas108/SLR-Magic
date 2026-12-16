import type {
  CodebookField,
  ModelConsistencyRun,
  PortablePaperRecordV2,
} from '@slr-magic/contracts';
import {
  aggregateCodebookFieldMetrics,
  buildCooccurrenceMatrix,
  extractFieldTokens,
  extractNumericDistribution,
} from '../metrics/codebook-metrics.js';
import type { StudioChartId } from './echarts-studio-catalog.js';

export interface StudioChartContext {
  records: PortablePaperRecordV2[];
  fields: CodebookField[];
  primaryFieldKey?: string;
  secondaryFieldKey?: string;
  numericFieldKey?: string;
  prismaCounts?: Record<string, number>;
  consistencyRuns?: ModelConsistencyRun[];
}

export function buildCodebookAndQualityChartOption(
  chartId: StudioChartId,
  ctx: StudioChartContext,
  primaryField: CodebookField | undefined,
  secondaryField: CodebookField | undefined,
  numericField: CodebookField | undefined,
): Record<string, unknown> {
  const { records, fields } = ctx;

  switch (chartId) {
    case 'field_prevalence_bar':
    case 'field_hare_hamilton_share':
    case 'field_prevalence_vs_share':
    case 'field_provenance_stacked': {
      const summary = primaryField ? aggregateCodebookFieldMetrics(records, primaryField) : null;
      const items = summary?.metrics.slice(0, 15) ?? [];
      const labels = items.map((m) => m.token);
      if (chartId === 'field_provenance_stacked') {
        return {
          title: { text: `${summary?.fieldLabel ?? 'Field'} — Provenance` },
          tooltip: { trigger: 'axis' },
          xAxis: { type: 'category', data: labels },
          yAxis: { type: 'value' },
          series: [
            { name: 'HUMAN_VERIFIED', type: 'bar', stack: 'p', data: items.map((m) => m.provenance.humanVerified) },
            {
              name: 'HUMAN_SUPERVISED_UNANIMOUS',
              type: 'bar',
              stack: 'p',
              data: items.map((m) => m.provenance.humanSupervisedUnanimous),
            },
            { name: 'PENDING', type: 'bar', stack: 'p', data: items.map((m) => m.provenance.pending) },
          ],
        };
      }
      if (chartId === 'field_prevalence_vs_share') {
        return {
          title: { text: `${summary?.fieldLabel ?? 'Field'} — Prevalence vs Tag Share` },
          tooltip: { trigger: 'axis' },
          legend: { data: ['Unique Paper Prevalence (%)', 'Hare-Hamilton Tag Share (%)'] },
          xAxis: { type: 'category', data: labels },
          yAxis: { type: 'value', max: 100 },
          series: [
            { name: 'Unique Paper Prevalence (%)', type: 'bar', data: items.map((m) => m.uniquePaperPrevalencePct) },
            { name: 'Hare-Hamilton Tag Share (%)', type: 'bar', data: items.map((m) => m.tagSharePct) },
          ],
        };
      }
      const isShare = chartId === 'field_hare_hamilton_share';
      return {
        title: {
          text: `${summary?.fieldLabel ?? 'Field'} — ${isShare ? 'Hare-Hamilton Tag Share (%)' : 'Unique Paper Prevalence (%)'}`,
        },
        tooltip: { trigger: 'axis' },
        xAxis: { type: 'category', data: labels },
        yAxis: { type: 'value', max: 100 },
        series: [
          {
            name: isShare ? 'Tag Share (%)' : 'Paper Prevalence (%)',
            type: 'bar',
            data: items.map((m) => (isShare ? m.tagSharePct : m.uniquePaperPrevalencePct)),
          },
        ],
      };
    }

    case 'field_temporal_heatmap': {
      const years = Array.from(
        new Set(records.map((r) => r.year).filter((y): y is number => typeof y === 'number')),
      ).sort((a, b) => a - b);
      const summary = primaryField ? aggregateCodebookFieldMetrics(records, primaryField) : null;
      const tags = (summary?.metrics ?? []).slice(0, 10).map((m) => m.token);
      const data: Array<[number, number, number]> = [];
      tags.forEach((tag, yIdx) => {
        years.forEach((year, xIdx) => {
          const count = primaryField
            ? records.filter(
                (r) => r.year === year && extractFieldTokens(r, primaryField).includes(tag),
              ).length
            : 0;
          data.push([xIdx, yIdx, count]);
        });
      });
      return {
        title: { text: `${primaryField?.label ?? 'Field'} × Year Heatmap` },
        tooltip: { position: 'top' },
        xAxis: { type: 'category', data: years.map(String) },
        yAxis: { type: 'category', data: tags },
        visualMap: { min: 0, max: Math.max(1, ...data.map((d) => d[2])), calculable: true },
        series: [{ type: 'heatmap', data }],
      };
    }

    case 'cross_field_cooccurrence': {
      const cooc =
        primaryField && secondaryField
          ? buildCooccurrenceMatrix(records, primaryField, secondaryField)
          : { rows: [], cols: [], matrix: [] };
      const points: Array<[number, number, number]> = [];
      cooc.rows.forEach((_, rIdx) => {
        cooc.cols.forEach((_, cIdx) => {
          const cell = cooc.matrix[rIdx]?.[cIdx] ?? 0;
          points.push([cIdx, rIdx, cell]);
        });
      });
      return {
        title: { text: `Co-occurrence: ${primaryField?.label ?? 'A'} × ${secondaryField?.label ?? 'B'}` },
        tooltip: { position: 'top' },
        xAxis: { type: 'category', data: cooc.cols },
        yAxis: { type: 'category', data: cooc.rows },
        visualMap: { min: 0, max: Math.max(1, ...points.map((p) => p[2])), calculable: true },
        series: [{ type: 'heatmap', data: points }],
      };
    }

    case 'numeric_histogram': {
      const dist = numericField ? extractNumericDistribution(records, numericField) : null;
      return {
        title: { text: `${numericField?.label ?? 'Numeric Field'} Distribution` },
        tooltip: { trigger: 'axis' },
        xAxis: { type: 'category', data: (dist?.values ?? []).map((_, idx) => `#${idx + 1}`) },
        yAxis: { type: 'value' },
        series: [{ name: dist?.unit ?? 'value', type: 'bar', data: dist?.values ?? [] }],
      };
    }

    case 'numeric_by_year_scatter': {
      const pts: Array<[number, number]> = [];
      if (numericField) {
        for (const r of records) {
          if (typeof r.year !== 'number') continue;
          const dist = extractNumericDistribution([r], numericField);
          const firstVal = dist.values[0];
          if (firstVal !== undefined) pts.push([r.year, firstVal]);
        }
      }
      return {
        title: { text: `${numericField?.label ?? 'Numeric'} vs. Year` },
        tooltip: { trigger: 'item' },
        xAxis: { type: 'value', scale: true },
        yAxis: { type: 'value', scale: true },
        series: [{ type: 'scatter', data: pts }],
      };
    }

    case 'quality_score_radar': {
      const keys = Array.from(new Set(records.flatMap((r) => Object.keys(r.quality ?? {})))).slice(0, 8);
      const averages = keys.map((k) => {
        const nums = records.map((r) => Number(r.quality?.[k])).filter((v) => Number.isFinite(v));
        return nums.length > 0
          ? Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2))
          : 0;
      });
      return {
        title: { text: 'Quality Appraisal Profile' },
        radar: { indicator: keys.map((k) => ({ name: k, max: 5 })) },
        series: [{ type: 'radar', data: [{ value: averages, name: 'Cohort Mean' }] }],
      };
    }

    case 'completeness_gauge':
    case 'evidence_grounding_coverage': {
      const summaries = fields.map((f) => aggregateCodebookFieldMetrics(records, f));
      return {
        title: {
          text:
            chartId === 'completeness_gauge'
              ? 'Codebook Field Completeness (%)'
              : 'Codebook Field Population Coverage (%)',
        },
        tooltip: { trigger: 'axis' },
        xAxis: { type: 'category', data: summaries.map((s) => s.fieldLabel) },
        yAxis: { type: 'value', max: 100 },
        series: [
          {
            type: 'bar',
            data: summaries.map((s) =>
              s.totalRecords > 0 ? Number(((s.populatedRecords / s.totalRecords) * 100).toFixed(1)) : 0,
            ),
          },
        ],
      };
    }

    case 'consistency_kappa_bar': {
      const runs = ctx.consistencyRuns ?? [];
      return {
        title: { text: 'Inter-Model / Inter-Rater Agreement' },
        tooltip: { trigger: 'axis' },
        xAxis: { type: 'category', data: runs.map((r) => `Stage ${r.stage}`) },
        yAxis: { type: 'value', min: 0, max: 1 },
        series: [
          { name: 'Agreement', type: 'bar', data: runs.map((r) => r.percentAgreement) },
          { name: 'Fleiss Kappa', type: 'bar', data: runs.map((r) => r.fleissKappa ?? 0) },
        ],
      };
    }

    default:
      return { title: { text: chartId }, series: [] };
  }
}
