'use client';

import React, { useState } from 'react';
import { AppShell } from '@/ui/shell/AppShell';
import { ScreenLayout } from '@/ui/layout/ScreenLayout';
import { Badge } from '@/ui/components/Badge';
import { useWorkbenchMode } from '@/ui/lib/workbench-mode';
import { themeTokens } from '@/ui/theme/tokens';
import { EdgeCaseAndTrapPanel } from './consistency/EdgeCaseAndTrapPanel';
import { InterModelMatrixPanel } from './consistency/InterModelMatrixPanel';
import { IntraModelStabilityPanel } from './consistency/IntraModelStabilityPanel';
import { RollingQcPanel } from './consistency/RollingQcPanel';
import { useConsistencyWorkbench } from './consistency/useConsistencyWorkbench';

type ConsistencyTab = 'edges' | 'intra' | 'inter' | 'qc';

export function ConsistencyQcScreen(): React.ReactElement {
  const wb = useConsistencyWorkbench();
  const { isReadOnly } = useWorkbenchMode();
  const [tab, setTab] = useState<ConsistencyTab>('edges');

  return (
    <AppShell
      activeNavId="consistency"
      activeProjectName={wb.activeProject?.name ?? null}
      onDataRestored={() => void wb.reload()}
    >
      <ScreenLayout
        title="Edge-Case &amp; Consistency Workbench"
        badge={
          <Badge variant="outline" className="text-xs">
            {wb.edgeCases.length} edge cases · {wb.runs.length} runs
          </Badge>
        }
        description="Pin or harvest edge cases, detect boundary traps via TF-IDF/embeddings, benchmark intra- & inter-model consistency, and monitor Rolling QC drift."
      >
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {wb.error && (
            <div role="alert" className="p-3 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)] text-xs">
              {wb.error}
            </div>
          )}
          {wb.notice && (
            <div className="p-3 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] text-xs">
              {wb.notice}
            </div>
          )}

          {!wb.activeProject ? (
            <div className={themeTokens.classes.surfaceCard}>
              <p className="text-sm text-[var(--text-secondary)]">Create or select a project on the Projects screen first.</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-default)] pb-3">
                {([
                  { id: 'edges', label: 'Edge Cases & Traps' },
                  { id: 'intra', label: 'Intra-Model (R-Run)' },
                  { id: 'inter', label: 'Inter-Model (K-Model)' },
                  { id: 'qc', label: 'Rolling QC & Drift' },
                ] as const).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`px-3 py-1.5 rounded text-xs font-medium border ${
                      tab === item.id
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {tab === 'edges' && (
                <EdgeCaseAndTrapPanel
                  edgeCases={wb.edgeCases}
                  datasets={wb.datasets}
                  modelProfiles={wb.modelProfiles}
                  traps={wb.traps}
                  trapMode={wb.trapMode}
                  busy={wb.busy}
                  isReadOnly={isReadOnly}
                  onPin={wb.pinEdgeCase}
                  onRemove={wb.removeEdgeCase}
                  onHarvest={wb.harvestEdgeCases}
                  onExportGt={wb.exportEdgeCasesToGt}
                  onFindTraps={wb.findTraps}
                />
              )}
              {tab === 'intra' && (
                <IntraModelStabilityPanel
                  runs={wb.runs}
                  modelProfiles={wb.modelProfiles}
                  datasets={wb.datasets}
                  benchBusy={wb.benchBusy}
                  isReadOnly={isReadOnly}
                  onRunIntra={wb.runIntraBench}
                  onDeleteRun={wb.deleteBenchRun}
                />
              )}
              {tab === 'inter' && (
                <InterModelMatrixPanel
                  runs={wb.runs}
                  modelProfiles={wb.modelProfiles}
                  datasets={wb.datasets}
                  benchBusy={wb.benchBusy}
                  isReadOnly={isReadOnly}
                  onRunInter={wb.runInterBench}
                  onDeleteRun={wb.deleteBenchRun}
                  onPinEdgeCase={wb.pinEdgeCase}
                />
              )}
              {tab === 'qc' && (
                <RollingQcPanel
                  config={wb.qcConfig}
                  batches={wb.qcBatches}
                  trend={wb.qcTrend}
                  busy={wb.busy}
                  isReadOnly={isReadOnly}
                  onUpdateConfig={wb.updateQcConfig}
                  onDrawBatch={wb.drawQcBatch}
                  onRecordReview={wb.recordQcReview}
                  onPromoteFn={wb.promoteQcFn}
                />
              )}
            </>
          )}
        </div>
      </ScreenLayout>
    </AppShell>
  );
}
