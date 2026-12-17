'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import type { RunRecord } from '@/domain/screening/types';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { ConfirmDialog } from '@/ui/primitives/ConfirmDialog';
import { AppShell } from '@/ui/shell/AppShell';
import { ScreenLayout } from '@/ui/layout/ScreenLayout';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/ui/components/ResizablePanels';
import { Badge } from '@/ui/components/Badge';
import { themeTokens } from '@/ui/theme/tokens';
import type { BreadcrumbItem } from '@/ui/components/Breadcrumb';
import type { RunStageUi } from '@/ui/types';
import { NewRunDrawer } from './screening/NewRunDrawer';
import { RunBatchMonitorView } from './screening/RunBatchMonitorView';
import { RunDetailPane } from './screening/RunDetailPane';
import { RunRowActions } from './screening/RunRowActions';
import {
  formatProviderLabel, formatRunKindLabel, formatRunStatusLabel,
  formatStageLabel, getCancelRunDialogCopy, getRunStatusBadgeKind,
} from './screening/run-status-helpers';
import { TechnicalRemediationDialog } from './screening/TechnicalRemediationDialog';
import { useRunsWorkbench } from './screening/useRunsWorkbench';

function parseInitialStage(val?: string): RunStageUi | undefined {
  if (val === 'STAGE_1' || val === 'STAGE_2' || val === 'STAGE_3' || val === 'STAGE_4') return val;
  return undefined;
}

export function RunsScreen(props?: {
  readonly initialNewRunStage?: string;
  readonly initialView?: string;
  readonly initialRunId?: string | null;
  readonly initialCallId?: string | null;
}): React.ReactElement {
  const initialStage = parseInitialStage(props?.initialNewRunStage);
  const wb = useRunsWorkbench({
    initialView: props?.initialView,
    initialRunId: props?.initialRunId,
    initialCallId: props?.initialCallId,
  });
  const [drawerOpen, setDrawerOpen] = useState(Boolean(initialStage));
  const [remediationOpen, setRemediationOpen] = useState(false);
  const [cancelTargetRun, setCancelTargetRun] = useState<RunRecord | null>(null);

  useEffect(() => {
    if (initialStage) setDrawerOpen(true);
  }, [initialStage]);

  const runs = wb.overview?.runs ?? [];
  const hasActiveRun = runs.some((r) => r.status === 'RUNNING' || r.status === 'PAUSING');
  const jobs = wb.overview?.activeRunJobs ?? [];
  const calls = wb.overview?.activeRunCalls ?? [];
  const telemetry = wb.overview?.activeRunTelemetry ?? null;
  const feed = wb.overview?.activeRunFeed ?? [];
  const selectedRun = wb.selectedRun;
  const failedJobs = jobs.filter((j) => j.status === 'FAILED');

  const handleControlOrConfirm = (runId: string, action: 'PAUSE' | 'RESUME' | 'CANCEL'): void => {
    if (action === 'CANCEL') {
      const target = runs.find((r) => r.id === runId) ?? (selectedRun?.id === runId ? selectedRun : null);
      if (target) setCancelTargetRun(target);
      return;
    }
    void wb.handleControlRun(runId, action);
  };
  const cancelCopy = cancelTargetRun ? getCancelRunDialogCopy(cancelTargetRun) : null;

  const breadcrumbs: BreadcrumbItem[] = [
    {
      label: 'Runs',
      href: '/?screen=runs',
      onClick: wb.detailViewOpen
        ? () => wb.handleCloseBatchMonitor()
        : selectedRun
          ? () => void wb.handleSelectRun(null)
          : undefined,
    },
  ];
  if (selectedRun) {
    breadcrumbs.push({ label: selectedRun.id.slice(-8), isIdentifier: true });
  }

  return (
    <AppShell
      activeNavId="runs"
      activeProjectName={wb.activeProject?.name ?? null}
      activeProtocolLabel={wb.activeProtocol ? `v${wb.activeProtocol.semver}` : null}
      activeProtocolStatus={wb.activeProtocol?.status ?? null}
      onDataRestored={() => void wb.loadAll()}
    >
      <ScreenLayout
        breadcrumbs={breadcrumbs}
        title="Screening & Extraction Runs"
        badge={
          <Badge variant="outline" className="text-xs">
            {runs.length} {runs.length === 1 ? 'run' : 'runs'}
          </Badge>
        }
        description="Stage 1–3 LLM screening runs, live batch telemetry, emerging screening reports, and offline re-derivation."
        filters={[
          <button
            key="remediate-btn"
            type="button"
            id="btn-remediate-technical-errors"
            disabled={!wb.activeProject || wb.busy || hasActiveRun}
            title={hasActiveRun ? 'Disabled while a run is active' : 'Inspect and correct technical-error decisions'}
            onClick={() => setRemediationOpen(true)}
            className={themeTokens.classes.buttonSecondary}
          >
            Correct technical-error results
          </button>,
          <Link key="review-link" href="/?screen=review" className={themeTokens.classes.buttonSecondary}>
            Open Review Queue
          </Link>,
        ]}
        primaryAction={{
          label: 'New Run',
          onClick: () => setDrawerOpen(true),
        }}
      >
        {wb.detailViewOpen && selectedRun ? (
          <RunBatchMonitorView
            selectedRun={selectedRun}
            protocol={wb.protocols.find((p) => p.id === selectedRun.protocolVersionId) ?? wb.activeProtocol}
            systemStatus={wb.systemStatus}
            telemetry={telemetry}
            feed={feed}
            feedNextCursor={wb.overview?.activeRunFeedNextCursor}
            jobs={jobs}
            failedJobs={failedJobs}
            batchJobs={wb.overview?.activeRunBatchJobs}
            busy={wb.busy}
            hasActiveRun={hasActiveRun}
            stopReason={wb.overview?.activeRunStopReason ?? null}
            adaptiveConcurrency={wb.overview?.adaptiveConcurrency}
            onBackToList={() => wb.handleCloseBatchMonitor()}
            onRederive={(runId) => void wb.handleRederiveRun(runId)}
            onRecoverNotAssessed={(runId) => void wb.handleRecoverNotAssessed(runId)}
            onReconcile={(runId) => void wb.handleReconcileRun(runId)}
            onRetryFailed={wb.handleRetryFailed}
            onPreviewRetry={wb.handlePreviewRetry}
            onControl={handleControlOrConfirm}
            onRaiseBudgetAndResume={(runId, cap) => void wb.handleRaiseBudgetAndResume(runId, cap)}
            onReverifyComplete={() => void wb.loadAll()}
          />
        ) : (
          <ResizablePanelGroup direction="horizontal" autoSaveId="runs-layout" className="h-full w-full">
            <ResizablePanel defaultSize={55} minSize={35} className="h-full flex flex-col min-w-0">
              <div className="flex flex-col h-full overflow-hidden p-4 gap-3">
                {wb.error && (
                  <div role="alert" className="p-2.5 rounded border border-[var(--status-exclude-fg)] bg-[var(--status-exclude-bg)] text-[var(--status-exclude-fg)] text-xs shrink-0">
                    {wb.error}
                  </div>
                )}

                <div className="flex-1 min-h-0 overflow-auto rounded border border-[var(--border-default)] bg-[var(--bg-surface)]">
                  {runs.length === 0 ? (
                    <div className="p-6 text-sm text-[var(--text-secondary)]">
                      No screening runs started yet. Click &ldquo;New Run&rdquo; to configure a Mock or Gemini screening run against a frozen protocol version.
                    </div>
                  ) : (
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] uppercase text-[var(--text-secondary)] font-semibold">
                          <th className="py-2 px-2 pl-3">Run ID</th>
                          <th className="py-2 px-2">Stage / Kind</th>
                          <th className="py-2 px-2">Provider &amp; Model</th>
                          <th className="py-2 px-2">Status</th>
                          <th className="py-2 px-2">Progress</th>
                          <th className="py-2 px-2">Spent / Cap</th>
                          <th className="py-2 px-2 pr-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-default)]">
                        {runs.map((run) => {
                          const isSelected = selectedRun?.id === run.id;
                          return (
                            <tr
                              key={run.id}
                              onClick={() => void wb.handleSelectRun(run.id)}
                              className={`cursor-pointer transition-colors ${isSelected ? 'bg-[var(--bg-subtle)]' : 'hover:bg-[var(--bg-subtle)]'}`}
                            >
                              <td className="py-2 px-2 pl-3 font-semibold" onClick={(e) => { e.stopPropagation(); void wb.handleOpenBatchMonitor(run.id); }}>
                                <button
                                  type="button"
                                  data-identifier="run-id"
                                  title="Open full Batch Monitor & Report View"
                                  className="underline font-mono text-[var(--text-primary)] hover:text-[var(--accent-primary)] cursor-pointer"
                                >
                                  {run.id.slice(-8)}
                                </button>
                              </td>
                              <td className="py-2 px-2">
                                {formatStageLabel(run.stage)} · {formatRunKindLabel(run.runKind)}
                              </td>
                              <td className="py-2 px-2">
                                <span className="font-semibold">{formatProviderLabel(run.provider, run.providerLabel)}</span> ·{' '}
                                <span data-identifier="model-id" className="font-mono text-xs">{run.modelId}</span>
                              </td>
                              <td className="py-2 px-2">
                                <StatusBadge status={getRunStatusBadgeKind(run.status)} label={formatRunStatusLabel(run.status)} />
                              </td>
                              <td className="py-2 px-2">
                                {run.completedJobs}/{run.totalJobs} done
                                {run.failedJobs > 0 ? <span className="text-[var(--status-exclude-fg)] font-semibold"> ({run.failedJobs} failed)</span> : null}
                              </td>
                              <td className="py-2 px-2">
                                ${run.spentUsd.toFixed(4)} / ${run.budgetCapUsd.toFixed(2)}
                              </td>
                              <td className="py-2 px-2 pr-3 text-right" onClick={(e) => e.stopPropagation()}>
                                <RunRowActions
                                  run={run}
                                  busy={wb.busy}
                                  onOpenBatchMonitor={(id) => void wb.handleOpenBatchMonitor(id)}
                                  onRederive={(id) => void wb.handleRederiveRun(id)}
                                  onPause={(id) => void wb.handleControlRun(id, 'PAUSE')}
                                  onResume={(id) => void wb.handleControlRun(id, 'RESUME')}
                                  onRequestCancel={(r) => setCancelTargetRun(r)}
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={45} minSize={30} className="h-full flex flex-col min-w-0 bg-[var(--bg-surface)]">
              <RunDetailPane
                selectedRun={selectedRun ?? null}
                jobs={jobs}
                calls={calls}
                failedJobs={failedJobs}
                batchJobs={wb.overview?.activeRunBatchJobs}
                busy={wb.busy}
                hasActiveRun={hasActiveRun}
                stopReason={wb.overview?.activeRunStopReason ?? null}
                onRederive={(runId) => void wb.handleRederiveRun(runId)}
                onRecoverNotAssessed={(runId) => void wb.handleRecoverNotAssessed(runId)}
                onReconcile={(runId) => void wb.handleReconcileRun(runId)}
                onRetryFailed={wb.handleRetryFailed}
                onPreviewRetry={wb.handlePreviewRetry}
                onControl={handleControlOrConfirm}
                onRaiseBudgetAndResume={(runId, cap) => void wb.handleRaiseBudgetAndResume(runId, cap)}
                onReverifyComplete={() => void wb.loadAll()}
                onOpenBatchMonitor={(runId) => void wb.handleOpenBatchMonitor(runId)}
                adaptiveConcurrency={wb.overview?.adaptiveConcurrency}
                telemetry={telemetry}
              />
            </ResizablePanel>
          </ResizablePanelGroup>
        )}
      </ScreenLayout>

      <NewRunDrawer
        open={drawerOpen} initialStage={initialStage} projectId={wb.activeProject?.id ?? ''}
        onClose={() => setDrawerOpen(false)} frozenProtocols={wb.frozenProtocols} runs={wb.overview?.runs ?? []}
        pricing={wb.overview?.pricing ?? []} preview={wb.preview} busy={wb.busy}
        workerOnline={wb.systemStatus?.worker.online ?? false}
        workerHasKey={wb.systemStatus?.worker.geminiKeyAvailable ?? false}
        workerVaultUnlocked={wb.systemStatus?.worker.vaultUnlocked ?? false}
        vaultSecrets={wb.systemStatus?.vault.secrets}
        e2eMode={wb.systemStatus?.e2eMode ?? false} e2eProviders={wb.systemStatus?.e2eProviders ?? []}
        onPreview={wb.handlePreviewRun}
        onStartRun={async (input) => { const created = await wb.handleStartRun(input); if (created) setDrawerOpen(false); }}
      />

      <TechnicalRemediationDialog
        open={remediationOpen}
        onOpenChange={setRemediationOpen}
        projectId={wb.activeProject?.id ?? null}
        hasActiveRun={hasActiveRun}
        onApplied={() => void wb.loadAll()}
      />

      {cancelTargetRun && cancelCopy && (
        <ConfirmDialog
          open tone="danger" title={cancelCopy.title} description={cancelCopy.description}
          confirmLabel={cancelCopy.confirmLabel} cancelLabel={cancelCopy.cancelLabel}
          onConfirm={() => { const id = cancelTargetRun.id; setCancelTargetRun(null); void wb.handleControlRun(id, 'CANCEL'); }}
          onCancel={() => setCancelTargetRun(null)}
        />
      )}
    </AppShell>
  );
}
