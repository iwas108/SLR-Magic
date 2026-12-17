'use client';

import { useEffect, useState } from 'react';
import type { ProjectWorkflowConfig } from '@/domain/project/workflow-config';
import { AppShell } from '@/ui/shell/AppShell';
import { ScreenLayout } from '@/ui/layout/ScreenLayout';
import { Badge } from '@/ui/components/Badge';
import { useWorkbenchMode } from '@/ui/lib/workbench-mode';
import { useReportingWorkbench } from './reports/useReportingWorkbench';
import { PrismaFlowPanel } from './reports/PrismaFlowPanel';
import { RmnDimensionsPanel } from './reports/RmnDimensionsPanel';
import { DynamicCodebookSynthesisPanel } from './reports/DynamicCodebookSynthesisPanel';
import { ExclusionBreakdownPanel } from './reports/ExclusionBreakdownPanel';
import { ValidationSummaryPanel } from './reports/ValidationSummaryPanel';
import { ExportCenterPanel } from './reports/ExportCenterPanel';
import { ReplicationBundlePanel } from './reports/ReplicationBundlePanel';
import { V2GovernanceAndPortabilityPanel } from './reports/V2GovernanceAndPortabilityPanel';
import { cn } from '@/ui/lib/utils';
import { themeTokens } from '@/ui/theme/tokens';

export function ReportsScreen(): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  const wb = useReportingWorkbench();
  const [showSuperseded, setShowSuperseded] = useState(false);
  const [workflowCfg, setWorkflowCfg] = useState<ProjectWorkflowConfig | null>(null);
  const [isLegacyRmn, setIsLegacyRmn] = useState(false);

  useEffect(() => {
    if (!wb.activeProjectId) return;
    let active = true;
    void Promise.all([
      fetch(`/api/projects/${encodeURIComponent(wb.activeProjectId)}/config`).then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/projects/${encodeURIComponent(wb.activeProjectId)}/visual/codebook-metrics`).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([cfgData, cbData]) => {
        if (!active) return;
        if (cfgData?.config) setWorkflowCfg(cfgData.config);
        if (typeof cbData?.isLegacyRmn === 'boolean') setIsLegacyRmn(cbData.isLegacyRmn);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [wb.activeProjectId]);

  const activeProject =
    wb.projects.find((p) => p.id === wb.activeProjectId) ?? null;

  const hasSupersededProtocols = Boolean(
    wb.availableProtocols?.some((p) => p.status === 'SUPERSEDED')
  );
  const visibleProtocols = (wb.availableProtocols ?? []).filter(
    (p) => showSuperseded || p.status !== 'SUPERSEDED' || p.id === wb.activeProtocolVersionId
  );

  return (
    <AppShell
      activeNavId="reports"
      activeProjectName={activeProject?.name ?? null}
      onDataRestored={() => void wb.reload()}
    >
      <ScreenLayout
        title="PRISMA 2020 Flow Diagram & Replication Bundle"
        badge={
          wb.metrics ? (
            <Badge variant="outline" className="text-xs">
              {wb.metrics.totalStudiesIncluded} included studies
            </Badge>
          ) : undefined
        }
        description="PRISMA flow accounting, publication-ready vector SVG and PDF diagrams, and Open Science replication bundle. Protocol selection scopes Stage 1–4 model counts, criteria labels, and protocol-scoped exports (identification and human decisions are project-wide)."
        filters={
          wb.availableProtocols && wb.availableProtocols.length > 0
            ? [
                <div key="protocol-version" className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-muted">Protocol:</span>
                  <select
                    aria-label="Select Protocol Version"
                    value={wb.activeProtocolVersionId ?? ''}
                    onChange={(e) => void wb.handleSelectProtocolVersion(e.target.value)}
                    className="h-7 px-2 rounded border border-default bg-surface text-xs font-mono font-medium cursor-pointer"
                  >
                    {visibleProtocols.map((p) => {
                      const rawDate = p.frozenAt ?? p.createdAt ?? '';
                      const datePart = rawDate ? `, ${rawDate.slice(0, 10)}` : '';
                      return (
                        <option key={p.id} value={p.id}>
                          v{p.semver} #{p.versionNumber} ({p.status.toLowerCase()}{datePart})
                        </option>
                      );
                    })}
                  </select>
                  {hasSupersededProtocols && (
                    <label className="flex items-center gap-1 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={showSuperseded}
                        onChange={(e) => setShowSuperseded(e.target.checked)}
                        className="rounded border-default"
                      />
                      <span>Show superseded</span>
                    </label>
                  )}
                </div>,
              ]
            : undefined
        }
      >
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
          {wb.error && (
            <div
              role="alert"
              className="p-3 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)] text-xs flex justify-between items-center"
            >
              <span>{wb.error}</span>
              <button
                type="button"
                onClick={() => void wb.reload()}
                className={`${themeTokens.classes.buttonSecondary} text-xs py-1 px-2`}
              >
                Retry
              </button>
            </div>
          )}

          {wb.busy && !wb.metrics ? (
            <div className={cn(themeTokens.classes.surfaceCard, 'text-center py-12')}>
              <div className="animate-pulse text-xs text-[var(--text-secondary)]">
                Loading PRISMA flow and project statistics...
              </div>
            </div>
          ) : !wb.metrics ? (
            <div className={cn(themeTokens.classes.surfaceCard, 'text-center py-12')}>
              <p className="text-xs text-[var(--text-secondary)]">
                No active project selected or project data unavailable.
              </p>
            </div>
          ) : (
            <>
              {workflowCfg && !workflowCfg.enabledStages.stage3 && (
                <div
                  data-testid="reports-stage3-disabled-notice"
                  className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-secondary)]"
                >
                  Stage 3 Quality Appraisal is disabled in this project&apos;s workflow configuration; PRISMA and synthesis reflect active stages only.
                </div>
              )}

              {/* Publication PRISMA 2020 Flow SVG */}
              {wb.svg && (
                <PrismaFlowPanel
                  metrics={wb.metrics}
                  svg={wb.svg}
                  onDownloadSvg={() => {
                    if (wb.svg) {
                      wb.downloadFile('prisma_2020_flow.svg', wb.svg, 'image/svg+xml');
                    }
                  }}
                  onDownloadPdf={() => void wb.triggerPdfDownload()}
                />
              )}

              {activeProject && (
                <DynamicCodebookSynthesisPanel projectId={activeProject.id} />
              )}

              {/* Legacy 6-Dimension R/M/N Synthesis Status (shown only for legacy RMN codebooks) */}
              {isLegacyRmn && <RmnDimensionsPanel metrics={wb.metrics} />}

              {/* Stage Counts & Exclusion Reasons Breakdown */}
              <ExclusionBreakdownPanel metrics={wb.metrics} />

              {/* Read-only Validation & Checks Summary */}
              <ValidationSummaryPanel summary={wb.validationSummary} busy={wb.summaryBusy} />

              {/* Audit & Synthesis Exports */}
              <ExportCenterPanel
                exportCounts={wb.exportCounts}
                exportCountsBusy={wb.exportCountsBusy}
                onExportType={(type, extra) => wb.triggerServerExport(type, extra)}
                onExportVerificationPack={(since) => void wb.triggerExportVerificationPack(since)}
                verificationPackBusy={wb.verificationPackBusy}
                lastVerificationPackDir={wb.lastVerificationPackDir}
                onDownloadSvg={wb.triggerSvgDownload}
                onDownloadPdf={() => void wb.triggerPdfDownload()}
                onDownloadZoteroZip={wb.downloadZoteroZip}
                onFetchExplorerMeta={wb.fetchExplorerMeta}
                onDownloadExplorer={(v, n) => void wb.downloadReviewExplorer(v, n)}
                explorerExportBusy={wb.explorerExportBusy}
                explorerExportState={wb.explorerExportState}
                explorerExportError={wb.explorerExportError}
                lastExplorerCompleted={wb.lastExplorerCompleted}
                onCancelExplorerExport={wb.cancelExplorerExport}
                onDismissExplorerExportError={wb.dismissExplorerExportError}
              />

              {/* Open Science Replication Bundle */}
              {!isReadOnly && (
                <ReplicationBundlePanel
                  manifest={wb.manifest}
                  bundleProgress={wb.bundleProgress}
                  bundleError={wb.bundleError}
                  lastCompletedSummary={wb.lastCompletedSummary}
                  onDownloadManifest={() => void wb.downloadManifest()}
                  onDownloadBundleZip={() => void wb.downloadBundleZip()}
                  onCancelBundle={wb.cancelBundleOperation}
                  onDismissBundleError={wb.dismissBundleError}
                />
              )}

              {!isReadOnly && activeProject && (
                <V2GovernanceAndPortabilityPanel
                  projectId={activeProject.id}
                  protocolVersionId={wb.activeProtocolVersionId ?? null}
                  isReadOnly={isReadOnly}
                  onImported={() => void wb.reload()}
                />
              )}
            </>
          )}
        </div>
      </ScreenLayout>
    </AppShell>
  );
}
