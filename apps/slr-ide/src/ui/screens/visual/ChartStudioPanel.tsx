'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type * as echartsTypes from 'echarts';
import type { CodebookField, ModelConsistencyRun, PortablePaperRecordV2 } from '@slr-magic/contracts';
import {
  STUDIO_CHART_CATALOG,
  aggregateCodebookFieldMetrics,
  buildStudioChartOption,
  type StudioChartDescriptor,
} from '@slr-magic/visual';
import { Button } from '@/ui/components/Button';
import { exportImageToPdf } from '@/ui/lib/client-pdf-export';
import { themeTokens } from '@/ui/theme/tokens';

export interface StudioMetricsInput {
  readonly codebookId: string | null;
  readonly contractFields?: readonly CodebookField[];
  readonly portableRecords?: readonly PortablePaperRecordV2[];
  readonly prismaCounts?: Record<string, number>;
  readonly consistencyRuns?: readonly ModelConsistencyRun[];
}

type Category = 'all' | StudioChartDescriptor['category'];
const CATEGORIES: Category[] = ['all', 'bibliometrics', 'prisma', 'codebook', 'provenance', 'quality'];

function safeStem(v: string): string {
  return v.toLowerCase().replace(/[^a-z0-9_-]+/g, '_') || 'chart';
}

export function ChartStudioPanel({
  projectId,
  dark,
}: {
  readonly projectId: string;
  readonly dark: boolean;
}): React.ReactElement {
  const [payload, setPayload] = useState<StudioMetricsInput | null>(null);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<Category>('all');
  const [chartId, setChartId] = useState(STUDIO_CHART_CATALOG[0]!.id);
  const [primary, setPrimary] = useState('');
  const [secondary, setSecondary] = useState('');
  const [numericKey, setNumericKey] = useState('');

  const chartElRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<echartsTypes.ECharts | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetch(`/api/projects/${encodeURIComponent(projectId)}/visual/codebook-metrics`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: StudioMetricsInput | null) => {
        if (!active || !json) return;
        setPayload(json);
        const fs = json.contractFields ?? [];
        const cat = fs.filter((f) => f.type === 'enum' || f.type === 'multi_enum' || f.type === 'boolean');
        const num = fs.filter((f) => f.type === 'number_with_unit');
        setPrimary((cat[0] ?? fs[0])?.key ?? '');
        setSecondary((cat[1] ?? cat[0] ?? fs[0])?.key ?? '');
        setNumericKey((num[0] ?? fs[0])?.key ?? '');
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [projectId]);

  const fields = useMemo(() => payload?.contractFields ?? [], [payload]);
  const records = useMemo(() => payload?.portableRecords ?? [], [payload]);
  const visible = useMemo(
    () => STUDIO_CHART_CATALOG.filter((c) => category === 'all' || c.category === category),
    [category],
  );
  const descriptor = STUDIO_CHART_CATALOG.find((c) => c.id === chartId) ?? STUDIO_CHART_CATALOG[0]!;

  const built = useMemo(() => {
    if (fields.length === 0) return { option: null as Record<string, unknown> | null, error: null as string | null };
    try {
      const option = buildStudioChartOption(descriptor.id, {
        records: [...records],
        fields: [...fields],
        primaryFieldKey: primary || fields[0]!.key,
        secondaryFieldKey: secondary || fields[0]!.key,
        numericFieldKey: numericKey || fields[0]!.key,
        prismaCounts: payload?.prismaCounts ?? {},
        consistencyRuns: [...(payload?.consistencyRuns ?? [])],
      });
      return { option, error: null };
    } catch (e) {
      return { option: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [descriptor.id, fields, records, primary, secondary, numericKey, payload]);

  useEffect(() => {
    const el = chartElRef.current;
    if (!el || !built.option) return;
    let disposed = false;
    let observer: ResizeObserver | null = null;
    void import('echarts').then((echarts) => {
      if (disposed || !chartElRef.current) return;
      chartInstanceRef.current?.dispose();
      const inst = echarts.init(chartElRef.current, dark ? 'dark' : undefined);
      inst.setOption({ backgroundColor: 'transparent', ...built.option }, true);
      chartInstanceRef.current = inst;
      observer = new ResizeObserver(() => inst.resize());
      observer.observe(chartElRef.current);
    });
    return () => {
      disposed = true;
      observer?.disconnect();
      chartInstanceRef.current?.dispose();
      chartInstanceRef.current = null;
    };
  }, [built.option, dark]);

  const primaryField = fields.find((f) => f.key === primary);
  const showMetrics = descriptor.category === 'codebook' || descriptor.id.startsWith('field_');
  const summary = useMemo(
    () => (showMetrics && primaryField ? aggregateCodebookFieldMetrics([...records], primaryField) : null),
    [showMetrics, primaryField, records],
  );

  if (loading) {
    return <div className={`${themeTokens.classes.surfaceCard} text-xs text-secondary`}>Loading 19-Chart ECharts Studio...</div>;
  }
  if (!payload?.codebookId || fields.length === 0) {
    return (
      <div className={`${themeTokens.classes.surfaceCard} text-xs text-secondary`}>
        Initialize a protocol codebook and code studies to unlock the 19-Chart ECharts Studio.
      </div>
    );
  }

  const numericFields = fields.filter((f) => f.type === 'number_with_unit');
  const captureUrl = (): string | null =>
    chartInstanceRef.current?.getDataURL({
      type: 'png',
      pixelRatio: 2,
      backgroundColor: dark ? '#1a1d21' : '#ffffff',
    }) ?? null;

  return (
    <div className="space-y-4">
      <div className={`${themeTokens.classes.surfaceCard} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-primary">ECharts Studio ({STUDIO_CHART_CATALOG.length} Charts)</h2>
            <p className="text-xs text-secondary">{descriptor.description}</p>
          </div>
          <div className="flex flex-wrap gap-1" role="tablist" aria-label="Chart category">
            {CATEGORIES.map((c) => (
              <Button
                key={c}
                type="button"
                size="sm"
                variant={category === c ? 'default' : 'outline'}
                className="h-7 px-2.5 text-xs capitalize"
                onClick={() => {
                  setCategory(c);
                  const first = STUDIO_CHART_CATALOG.find((d) => c === 'all' || d.category === c);
                  if (first && !(c === 'all' || descriptor.category === c)) setChartId(first.id);
                }}
              >
                {c}
              </Button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-secondary font-medium">Chart</span>
            <select value={descriptor.id} onChange={(e) => setChartId(e.target.value as typeof chartId)} className="h-8 px-2 rounded border border-default bg-surface text-primary">
              {visible.map((c) => <option key={c.id} value={c.id}>{c.index}. {c.title}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-secondary font-medium">Primary field</span>
            <select value={primary} onChange={(e) => setPrimary(e.target.value)} className="h-8 px-2 rounded border border-default bg-surface text-primary">
              {fields.map((f) => <option key={f.key} value={f.key}>{f.label} ({f.type})</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-secondary font-medium">Secondary field</span>
            <select value={secondary} onChange={(e) => setSecondary(e.target.value)} className="h-8 px-2 rounded border border-default bg-surface text-primary">
              {fields.map((f) => <option key={f.key} value={f.key}>{f.label} ({f.type})</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-secondary font-medium">Numeric field</span>
            <select value={numericKey} onChange={(e) => setNumericKey(e.target.value)} className="h-8 px-2 rounded border border-default bg-surface text-primary">
              {(numericFields.length > 0 ? numericFields : fields).map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div className={`${themeTokens.classes.surfaceCard} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-default pb-2">
          <h3 className="text-sm font-semibold text-primary">{descriptor.index}. {descriptor.title}</h3>
          {!built.error && (
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => {
                const url = captureUrl();
                if (!url) return;
                const a = document.createElement('a');
                a.href = url;
                a.download = `${safeStem(descriptor.id)}.png`;
                a.click();
              }}>Download PNG</Button>
              <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => {
                const url = captureUrl();
                if (url) void exportImageToPdf({ filename: `${safeStem(descriptor.id)}.pdf`, dataUrl: url, widthPx: 1200, heightPx: 680 });
              }}>Download PDF</Button>
            </div>
          )}
        </div>
        {built.error ? (
          <div role="alert" className="text-xs text-status-error-text font-mono">Chart error: {built.error}</div>
        ) : (
          <div ref={chartElRef} className="w-full h-[380px]" data-testid="echarts-studio-canvas" />
        )}
      </div>

      {summary && (
        <div className={`${themeTokens.classes.surfaceCard} space-y-2 text-xs`}>
          <h3 className="text-sm font-semibold text-primary">Codebook Metrics — {summary.fieldLabel}</h3>
          <p className="text-secondary">
            <strong>Unique Paper Prevalence (%)</strong> vs. <strong>Hare-Hamilton Tag Share (%)</strong> (sums to 100.0%). Populated: {summary.populatedRecords}/{summary.totalRecords}.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-default text-secondary">
                  <th className="py-1.5 pr-3">Tag</th>
                  <th className="py-1.5 pr-3">Unique papers</th>
                  <th className="py-1.5 pr-3">Prevalence %</th>
                  <th className="py-1.5 pr-3">Tag mentions</th>
                  <th className="py-1.5 pr-3">Hare-Hamilton Share %</th>
                </tr>
              </thead>
              <tbody>
                {summary.metrics.map((m) => (
                  <tr key={m.token} className="border-b border-default/60">
                    <td className="py-1.5 pr-3 font-mono font-medium text-primary">{m.token}</td>
                    <td className="py-1.5 pr-3">{m.uniquePaperCount}</td>
                    <td className="py-1.5 pr-3">{m.uniquePaperPrevalencePct.toFixed(1)}%</td>
                    <td className="py-1.5 pr-3">{m.tagShareCount}</td>
                    <td className="py-1.5 pr-3">{m.tagSharePct.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
