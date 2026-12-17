'use client';

import React, { useEffect, useState } from 'react';
import {
  DEFAULT_ROLLING_QC_CONFIG,
  formatRollingQcAlertLabel,
  type RollingQcBatch,
  type RollingQcConfig,
  type RollingQcTrend,
} from '@/domain/consistency/rolling-qc-policy';
import {
  formatGroundTruthStageLabel,
  type GroundTruthBinaryLabel,
  type GroundTruthStage,
} from '@/domain/prompt-lab/ground-truth-types';
import { themeTokens } from '@/ui/theme/tokens';
import { downloadConsistencyJson, exportRollingQcBatchCsv } from './consistencyCsvExport';

const STAGES: readonly GroundTruthStage[] = ['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4'];

export interface RollingQcPanelProps {
  readonly config: RollingQcConfig | null;
  readonly batches: readonly RollingQcBatch[];
  readonly trend: RollingQcTrend | null;
  readonly busy: boolean;
  readonly isReadOnly?: boolean;
  readonly onUpdateConfig: (cfg: RollingQcConfig) => Promise<unknown>;
  readonly onDrawBatch: (input: { stage: GroundTruthStage; sampleSize?: number; seed?: string }) => Promise<unknown>;
  readonly onRecordReview: (batchId: string, recordId: string, humanDecision: GroundTruthBinaryLabel, rationale?: string) => Promise<unknown>;
  readonly onPromoteFn?: (batchId: string, recordId: string, rationale?: string) => Promise<unknown>;
}

export function RollingQcPanel({
  config, batches, trend, busy, isReadOnly = false, onUpdateConfig, onDrawBatch, onRecordReview, onPromoteFn,
}: RollingQcPanelProps): React.ReactElement {
  const [cfg, setCfg] = useState<RollingQcConfig>(config ?? DEFAULT_ROLLING_QC_CONFIG);
  const [stage, setStage] = useState<GroundTruthStage>('STAGE_1');
  const [sampleSize, setSampleSize] = useState('5');
  const [seed, setSeed] = useState('qc-audit-1');
  const [selectedBatchId, setSelectedBatchId] = useState(batches[0]?.id ?? '');
  const [blindMode, setBlindMode] = useState(true);
  const [rationales, setRationales] = useState<Record<string, string>>({});

  useEffect(() => {
    if (config) setCfg(config);
  }, [config]);
  useEffect(() => {
    if (batches.length > 0 && !batches.some((b) => b.id === selectedBatchId)) {
      setSelectedBatchId(batches[0]!.id);
    }
  }, [batches, selectedBatchId]);

  const activeBatch = batches.find((b) => b.id === selectedBatchId) ?? batches[0] ?? null;

  return (
    <div className="space-y-6 text-xs">
      {trend && (
        <div className={`${themeTokens.classes.surfaceCard} grid grid-cols-2 sm:grid-cols-5 gap-2`}>
          <div><div className="text-[var(--text-secondary)]">Overall QC Status</div><div className="font-semibold text-sm">{formatRollingQcAlertLabel(trend.overallStatus)}</div></div>
          <div><div className="text-[var(--text-secondary)]">Batches / Reviewed</div><div className="font-mono font-semibold text-sm">{trend.totalBatches} / {trend.totalReviewed}</div></div>
          <div><div className="text-[var(--text-secondary)]">Cumulative Agreement</div><div className="font-mono font-semibold text-sm">{(trend.cumulativeAgreement * 100).toFixed(1)}%</div></div>
          <div><div className="text-[var(--text-secondary)]">Cumulative FN Rate</div><div className="font-mono font-semibold text-sm">{(trend.cumulativeFnRate * 100).toFixed(1)}%</div></div>
          <div><div className="text-[var(--text-secondary)]">Clopper-Pearson FN Upper 95%</div><div className="font-mono font-semibold text-sm">{(trend.cumulativeFnUpper95 * 100).toFixed(1)}%</div></div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className={`${themeTokens.classes.surfaceCard} space-y-3`}>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Rolling QC Thresholds</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <label className="block"><span className={themeTokens.classes.label}>Sample %</span><input type="number" min={1} max={100} value={cfg.sampleRatePct} onChange={(e) => setCfg({ ...cfg, sampleRatePct: Number(e.target.value) || 1 })} className={themeTokens.classes.input} /></label>
            <label className="block"><span className={themeTokens.classes.label}>Min batch</span><input type="number" min={1} max={200} value={cfg.minBatchSize} onChange={(e) => setCfg({ ...cfg, minBatchSize: Number(e.target.value) || 1 })} className={themeTokens.classes.input} /></label>
            <label className="block"><span className={themeTokens.classes.label}>Min agree</span><input type="number" step="0.05" min={0} max={1} value={cfg.minAgreementThreshold} onChange={(e) => setCfg({ ...cfg, minAgreementThreshold: Number(e.target.value) || 0 })} className={themeTokens.classes.input} /></label>
            <label className="block"><span className={themeTokens.classes.label}>Max FN rate</span><input type="number" step="0.01" min={0} max={1} value={cfg.maxFalseNegativeRate} onChange={(e) => setCfg({ ...cfg, maxFalseNegativeRate: Number(e.target.value) || 0 })} className={themeTokens.classes.input} /></label>
          </div>
          <button type="button" disabled={isReadOnly || busy} onClick={() => void onUpdateConfig(cfg)} className={themeTokens.classes.buttonSecondary}>Save QC Config</button>
        </div>

        <div className={`${themeTokens.classes.surfaceCard} space-y-3`}>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Draw Seeded Spot-Check Batch</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select aria-label="Rolling QC stage" value={stage} onChange={(e) => setStage(e.target.value as GroundTruthStage)} className={themeTokens.classes.input}>
              {STAGES.map((s) => <option key={s} value={s}>{formatGroundTruthStageLabel(s)}</option>)}
            </select>
            <input aria-label="Rolling QC sample size" type="number" min={1} max={100} value={sampleSize} onChange={(e) => setSampleSize(e.target.value)} placeholder="Sample size" className={themeTokens.classes.input} />
            <input aria-label="Rolling QC seed" value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="Deterministic seed" className={themeTokens.classes.input} />
          </div>
          <button type="button" disabled={isReadOnly || busy} onClick={() => void onDrawBatch({ stage, sampleSize: Number.parseInt(sampleSize, 10) || undefined, seed: seed.trim() || undefined })} className={themeTokens.classes.buttonPrimary}>
            Draw QC Batch
          </button>
        </div>
      </div>

      {batches.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {batches.map((b) => (
            <button key={b.id} type="button" onClick={() => setSelectedBatchId(b.id)} className={`px-3 py-1.5 rounded border ${activeBatch?.id === b.id ? 'border-[var(--primary)] bg-[var(--primary)]/10 font-semibold' : 'border-[var(--border-default)] bg-[var(--bg-surface)]'}`}>
              Seed {b.seed} · {b.summary.reviewedCount}/{b.summary.totalCount} reviewed · {formatRollingQcAlertLabel(b.summary.alertStatus)}
            </button>
          ))}
        </div>
      )}

      {activeBatch && (
        <section className={`${themeTokens.classes.surfaceCard} space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Batch ({activeBatch.seed}) — {activeBatch.status === 'COMPLETED' ? 'Completed' : 'Open'} · {formatRollingQcAlertLabel(activeBatch.summary.alertStatus)}
              </h3>
              <p className="text-[var(--text-secondary)]">
                {activeBatch.summary.alertMessage} Wilson 95% CI: [{(activeBatch.summary.agreementCi95.lower * 100).toFixed(1)}%, {(activeBatch.summary.agreementCi95.upper * 100).toFixed(1)}%] · FN upper 95%: {(activeBatch.summary.fnRateUpper95 * 100).toFixed(1)}%
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input type="checkbox" checked={blindMode} onChange={(e) => setBlindMode(e.target.checked)} />
                <span>Blind Mode</span>
              </label>
              <button type="button" onClick={() => exportRollingQcBatchCsv(activeBatch)} className={themeTokens.classes.buttonSecondary}>Export CSV</button>
              <button type="button" onClick={() => downloadConsistencyJson(`rolling-qc-${activeBatch.seed}.json`, activeBatch)} className={themeTokens.classes.buttonSecondary}>Export JSON</button>
            </div>
          </div>
          <div className="overflow-x-auto border border-[var(--border-default)] rounded">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                  <th className="py-2 px-3">Paper &amp; Abstract</th>
                  <th className="py-2 px-3">AI Decision</th>
                  <th className="py-2 px-3">Human Spot-Check</th>
                  <th className="py-2 px-3">Rationale</th>
                  <th className="py-2 px-3 text-right">Record Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {activeBatch.items.map((it) => {
                  const showAi = !blindMode || it.humanDecision !== null;
                  const isFn = it.humanDecision === 'INCLUDE' && it.aiDecision === 'EXCLUDE';
                  const rat = rationales[it.recordId] ?? it.humanRationale ?? '';
                  return (
                    <tr key={it.recordId}>
                      <td className="py-2 px-3 max-w-md">
                        <div className="font-medium text-[var(--text-primary)]">{it.title}</div>
                        {it.abstract && <div className="text-[var(--text-secondary)] line-clamp-2 mt-0.5">{it.abstract}</div>}
                      </td>
                      <td className="py-2 px-3 font-mono">{showAi ? (it.aiDecision === 'INCLUDE' ? 'Include' : 'Exclude') : 'Shielded (Blind)'}</td>
                      <td className="py-2 px-3 font-mono">{it.humanDecision === 'INCLUDE' ? 'Include' : it.humanDecision === 'EXCLUDE' ? 'Exclude' : 'Pending'}</td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          value={rat}
                          disabled={isReadOnly}
                          onChange={(e) => setRationales((prev) => ({ ...prev, [it.recordId]: e.target.value }))}
                          placeholder="Spot-check note..."
                          className={themeTokens.classes.input}
                        />
                      </td>
                      <td className="py-2 px-3 text-right space-x-1.5 whitespace-nowrap">
                        <button type="button" disabled={isReadOnly || busy} onClick={() => void onRecordReview(activeBatch.id, it.recordId, 'INCLUDE', rat)} className="px-2 py-1 rounded border border-[var(--border-default)] hover:bg-[var(--bg-subtle)] disabled:opacity-40">
                          Mark Include
                        </button>
                        <button type="button" disabled={isReadOnly || busy} onClick={() => void onRecordReview(activeBatch.id, it.recordId, 'EXCLUDE', rat)} className="px-2 py-1 rounded border border-[var(--border-default)] hover:bg-[var(--bg-subtle)] disabled:opacity-40">
                          Mark Exclude
                        </button>
                        {isFn && !isReadOnly && onPromoteFn && (
                          <button type="button" disabled={busy} onClick={() => void onPromoteFn(activeBatch.id, it.recordId, rat)} className="px-2 py-1 rounded border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10">
                            Promote FN to Human Decision
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
