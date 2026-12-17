'use client';

import React, { useEffect, useState } from 'react';
import { Download, Lock, RefreshCw, RotateCcw, ShieldAlert } from 'lucide-react';
import type { IndependentCoreCheckState, SamplePoolScope } from '@/domain/validation/types';
import { Button } from '@/ui/components/Button';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import {
  getUnsavedBlindCoreRecordIds,
  subscribeUnsavedBlindCoreRecords,
} from '@/ui/lib/blind-core-draft-state';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import { workbenchDownload } from '@/ui/lib/workbench-mode';
import { ValidationIndependentCoreArchivedSection } from './ValidationIndependentCoreArchivedSection';
import { ValidationIndependentCoreSampleList } from './ValidationIndependentCoreSampleList';
import { ValidationIndependentCoreSetup } from './ValidationIndependentCoreSetup';

const DEFAULT_D38_REASON =
  'Independent core-field check redrawn from snowball (other-methods) arm after prior blind codings were exposed during the R audit (D38).';

export interface ValidationIndependentCorePanelProps {
  readonly projectId?: string;
  readonly check: IndependentCoreCheckState | null | undefined;
  readonly busy?: boolean;
  readonly unsavedBlindRecordIds?: readonly string[];
  readonly onDrawSample?: (params: {
    seed?: string; targetSize?: number; excludedRecordIds?: readonly string[];
    excludedQueries?: readonly string[]; allowRedraw?: boolean;
    poolScope?: SamplePoolScope; confirmIncompletePool?: boolean;
  }) => Promise<void>;
  readonly onReplaceIneligibleDraws?: () => Promise<void>;
  readonly onSupersedeSample?: (params: {
    decisionId?: string; reason: string; enablePreDrawLock?: boolean;
  }) => Promise<void>;
}

export function ValidationIndependentCorePanel({
  projectId,
  check,
  busy = false,
  unsavedBlindRecordIds,
  onDrawSample,
  onReplaceIneligibleDraws,
  onSupersedeSample,
}: ValidationIndependentCorePanelProps): React.ReactElement | null {
  const [seed, setSeed] = useState(check?.defaultSeed ?? 'stage4-independent-core');
  const [targetSize, setTargetSize] = useState(5);
  const [exclusionsText, setExclusionsText] = useState('');
  const [redrawOpen, setRedrawOpen] = useState(false);
  const [supersedeOpen, setSupersedeOpen] = useState(false);
  const [decisionId, setDecisionId] = useState('D38');
  const [supersedeReason, setSupersedeReason] = useState(DEFAULT_D38_REASON);
  const [storedUnsavedIds, setStoredUnsavedIds] = useState<string[]>(() =>
    projectId ? getUnsavedBlindCoreRecordIds(projectId) : []
  );

  useEffect(() => {
    if (check?.defaultSeed && !check.sample) setSeed(check.defaultSeed);
  }, [check?.defaultSeed, check?.sample]);

  useEffect(() => {
    if (!projectId) {
      setStoredUnsavedIds([]);
      return;
    }
    setStoredUnsavedIds(getUnsavedBlindCoreRecordIds(projectId));
    return subscribeUnsavedBlindCoreRecords(projectId, () => {
      setStoredUnsavedIds(getUnsavedBlindCoreRecordIds(projectId));
    });
  }, [projectId]);

  if (!check) return null;

  const handleDownloadCsv = (kind: 'detail' | 'summary') => {
    if (!projectId) return;
    void workbenchDownload(
      `/api/projects/${projectId}/validation?independentCoreAgreement=${kind}`,
      `independent-core-${kind}.csv`
    );
  };

  const supersededSamples = check.supersededSamples ?? [];
  const isD38Mode =
    !check.sample &&
    (Boolean(check.preDrawBlindLockActive) ||
      supersededSamples.length > 0 ||
      check.poolScope === 'OTHER_METHODS_ONLY');

  if (!check.sample || redrawOpen) {
    const parsedQueries = exclusionsText.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
    const isRedraw = Boolean(check.sample && redrawOpen);
    const handleDrawClick = async (confirmIncompletePool?: boolean) => {
      await onDrawSample?.({
        seed,
        targetSize,
        excludedQueries: parsedQueries,
        allowRedraw: isRedraw,
        ...(isD38Mode && !isRedraw ? { poolScope: 'OTHER_METHODS_ONLY' as const, confirmIncompletePool } : {}),
      });
      setRedrawOpen(false);
    };
    return (
      <div className="flex flex-col gap-4">
        {!check.sample && check.preDrawBlindLockActive && (
          <div
            className="p-3 rounded border border-status-review-border bg-subtle text-xs text-status-review-fg flex items-start gap-2"
            data-testid="pre-draw-blind-lock-banner"
          >
            <Lock className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <strong>D38 pre-draw blindness lock active:</strong> AI Stage 4 codings and exports for{' '}
              <span className="font-mono font-semibold">{check.preDrawBlindLockedCount ?? 0}</span> eligible other-methods (snowball) Stage 2 include(s) remain hidden until the new independent core sample is drawn and all draws are blind-coded.
            </div>
          </div>
        )}
        <ValidationIndependentCoreSetup
          check={check}
          seed={seed}
          targetSize={targetSize}
          exclusionsText={exclusionsText}
          isRedraw={isRedraw}
          busy={busy}
          hasOnDrawSample={Boolean(onDrawSample)}
          onSeedChange={setSeed}
          onTargetSizeChange={setTargetSize}
          onExclusionsTextChange={setExclusionsText}
          onCancelRedraw={() => setRedrawOpen(false)}
          onConfirmDraw={(confirmIncompletePool) => void handleDrawClick(confirmIncompletePool)}
        />
        <ValidationIndependentCoreArchivedSection projectId={projectId} samples={supersededSamples} />
      </div>
    );
  }

  const report = check.report;
  const canRedraw =
    check.withdrawnCount === 0 &&
    check.members.every((m) => !m.hasBlindHumanCoding && m.replacesSampleOrder === null) &&
    check.eligibleCandidates.length > 0;
  const activeDrawnSet = new Set(
    check.members.filter((m) => m.drawStatus === 'ACTIVE').map((m) => m.recordId)
  );
  const combinedUnsavedIds = Array.from(new Set([...storedUnsavedIds, ...(unsavedBlindRecordIds ?? [])]));
  const unsavedDrawnIds = combinedUnsavedIds.filter((id) => activeDrawnSet.has(id));
  const hasPendingReplacementWork =
    check.ineligibleActiveCount > 0 || check.activeCount < check.sample.targetSize;
  const replaceDisabled =
    busy ||
    !onReplaceIneligibleDraws ||
    unsavedDrawnIds.length > 0 ||
    !hasPendingReplacementWork;

  return (
    <section aria-label="Independent core-field check" className="border border-default rounded p-4 bg-surface flex flex-col gap-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-default pb-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-primary">Independent core-field check</h2>
            <span className="text-xs text-muted font-mono select-all" data-identifier="independent-core-seed">
              Seed: <span className="text-primary font-medium">{check.sample.seed}</span>
            </span>
          </div>
          <p className="text-xs text-muted">
            {check.activeCount} active of {check.sample.targetSize} papers drawn from {check.sample.populationSize} eligible papers ({check.pilotExcludedCount} pilot + {check.manualExcludedRecords.length} check exclusions). Core fields only; stored INCOMPLETE by design.
          </p>
          {(check.sample.poolScope || check.poolFrozenAt) && (
            <p className="text-xs text-muted font-mono">
              Pool: <code data-identifier="true">{check.sample.poolScope ?? 'ALL_STAGE2_INCLUDES'}</code>
              {check.poolFrozenAt ? ` · Frozen ${check.poolFrozenAt.slice(0, 19).replace('T', ' ')}Z` : ''}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" disabled={replaceDisabled} onClick={() => void onReplaceIneligibleDraws?.()} className="gap-1.5 cursor-pointer text-xs" data-testid="replace-ineligible-draws-btn">
            <RefreshCw className="h-3.5 w-3.5 text-muted" />Replace ineligible draws
          </Button>
          {canRedraw && (
            <Button size="sm" variant="outline" onClick={() => { setExclusionsText(check.excludedQueries.join('\n')); setRedrawOpen(true); }} className="gap-1.5 cursor-pointer text-xs">
              <RotateCcw className="h-3.5 w-3.5 text-muted" />Redraw sample
            </Button>
          )}
          {projectId && (
            <>
              <Button size="sm" variant="outline" onClick={() => handleDownloadCsv('detail')} className="gap-1.5 cursor-pointer text-xs" data-testid="download-independent-core-detail-csv">
                <Download className="h-3.5 w-3.5 text-muted" />Download independent core agreement (CSV)
              </Button>
              <Button size="sm" variant="outline" onClick={() => handleDownloadCsv('summary')} className="gap-1.5 cursor-pointer text-xs" data-testid="download-independent-core-summary-csv">
                <Download className="h-3.5 w-3.5 text-muted" />Download independent core summary (CSV)
              </Button>
            </>
          )}
          {onSupersedeSample && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setSupersedeOpen((v) => !v)} className="gap-1.5 cursor-pointer text-xs" data-testid="supersede-independent-core-btn">
              <ShieldAlert className="h-3.5 w-3.5 text-muted" />Supersede sample (D38)
            </Button>
          )}
        </div>
      </div>

      {supersedeOpen && onSupersedeSample && (
        <div className="p-3 rounded border border-status-review-border bg-subtle flex flex-col gap-2.5 text-xs" data-testid="supersede-independent-core-form">
          <div className="font-semibold text-primary">Archive active sample as superseded audit trail</div>
          <p className="text-muted">Keeps all draws and blind codings in the database as read-only audit history, excludes them from D38 statistics, and enables the D38 pre-draw blindness lock.</p>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
            <label className="flex flex-col gap-1"><span className="text-muted">Decision ID</span><input type="text" value={decisionId} onChange={(e) => setDecisionId(e.target.value)} className="px-2 py-1 rounded border border-default bg-surface text-primary font-mono text-xs" data-testid="supersede-decision-input" /></label>
            <label className="flex flex-col gap-1 md:col-span-3"><span className="text-muted">Reason</span><input type="text" value={supersedeReason} onChange={(e) => setSupersedeReason(e.target.value)} className="px-2 py-1 rounded border border-default bg-surface text-primary text-xs" data-testid="supersede-reason-input" /></label>
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSupersedeOpen(false)} disabled={busy} className="text-xs cursor-pointer">Cancel</Button>
            <Button size="sm" variant="default" disabled={busy || supersedeReason.trim().length === 0} onClick={async () => { await onSupersedeSample({ decisionId: decisionId.trim() || undefined, reason: supersedeReason.trim(), enablePreDrawLock: true }); setSupersedeOpen(false); }} className="text-xs cursor-pointer" data-testid="confirm-supersede-independent-core-btn">Confirm supersede</Button>
          </div>
        </div>
      )}

      {unsavedDrawnIds.length > 0 && (
        <div className="p-2.5 rounded border border-status-review-border bg-subtle text-xs text-status-review-fg">
          Replace ineligible draws is disabled while a drawn record ({unsavedDrawnIds.map((id) => id.slice(-8)).join(', ')}) has an unsaved blind coding form. Save or close that form first.
        </div>
      )}

      <ValidationIndependentCoreSampleList check={check} />

      {check.isBlindComplete === false && (
        <div className="p-3 rounded border border-status-review-border bg-subtle text-xs text-status-review-fg flex items-center gap-2" data-testid="independent-core-blind-lock-notice">
          <Lock className="h-4 w-4 shrink-0" />
          <span>AI Stage 4 values, agreement metrics, and disagreements remain hidden until all {check.sample.targetSize} active drawn papers have a saved blind human coding.</span>
        </div>
      )}

      {check.isBlindComplete !== false && report && report.pairedPapers > 0 ? (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-default text-muted select-none">
                  <th className="py-2 px-2.5 font-semibold">Core Metric / Field</th>
                  <th className="py-2 px-2.5 text-right font-semibold">n</th>
                  <th className="py-2 px-2.5 text-right font-semibold">Agreed</th>
                  <th className="py-2 px-2.5 text-right font-semibold">Agreement %</th>
                  <th className="py-2 px-2.5 text-right font-semibold">Cohen&apos;s &kappa;</th>
                  <th className="py-2 px-2.5 text-right font-semibold">Disagreements</th>
                  <th className="py-2 px-2.5 text-right font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-default">
                {report.metrics.map((row) => (
                  <tr key={row.metricId} className={row.category === 'RMN_OVERALL' ? 'bg-subtle/60 font-medium' : 'hover:bg-subtle/40'}>
                    <td className="py-2 px-2.5 text-primary">{row.metricLabel}</td>
                    <td className="py-2 px-2.5 text-right text-secondary">{row.n}</td>
                    <td className="py-2 px-2.5 text-right text-secondary">{row.agreedCount} / {row.n}</td>
                    <td className="py-2 px-2.5 text-right text-primary">{(row.agreementRate * 100).toFixed(1)} %</td>
                    <td className="py-2 px-2.5 text-right text-secondary">{row.cohensKappa !== null ? row.cohensKappa.toFixed(2) : 'n/a'}</td>
                    <td className="py-2 px-2.5 text-right">{row.disagreementsCount}</td>
                    <td className="py-2 px-2.5 text-right">
                      <StatusBadge status={row.status === 'VERIFIED' ? 'include' : 'needs_review'} label={formatEnumLabel(row.status)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-xs font-semibold text-primary">Disagreement list ({report.disagreements.length})</h3>
            {report.disagreements.length === 0 ? (
              <p className="text-xs text-muted">0 disagreements across {report.pairedPapers} paired papers.</p>
            ) : (
            <div className="overflow-x-auto"><table className="w-full text-xs text-left border-collapse">
              <thead><tr className="border-b border-default text-muted">
                <th className="py-1.5 px-2 font-semibold">Paper</th>
                <th className="py-1.5 px-2 font-semibold">Core Metric</th>
                <th className="py-1.5 px-2 font-semibold">Human (blind)</th>
                <th className="py-1.5 px-2 font-semibold">AI</th>
              </tr></thead>
                <tbody>
                  {report.disagreements.map((d, idx) => (
                    <tr key={`${d.recordId}-${d.metricId}-${idx}`} className="border-t border-default">
                      <td className="py-1.5 px-2 font-mono text-secondary">{d.shortId} · {d.recordTitle.slice(0, 45)}</td>
                      <td className="py-1.5 px-2 text-primary">{d.metricLabel}</td>
                      <td className="py-1.5 px-2 font-mono text-primary">{d.humanValue}</td>
                      <td className="py-1.5 px-2 font-mono text-secondary">{d.aiValue}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </div>
        </>
      ) : (
        <div className="p-3 rounded border border-default bg-subtle text-xs text-muted">
          Awaiting blind core-field coding and AI Stage 4 extraction on the {check.activeCount} active sample papers ({report?.pairedPapers ?? 0}/{check.activeCount} paired).
        </div>
      )}
      <ValidationIndependentCoreArchivedSection projectId={projectId} samples={supersededSamples} />
    </section>
  );
}
