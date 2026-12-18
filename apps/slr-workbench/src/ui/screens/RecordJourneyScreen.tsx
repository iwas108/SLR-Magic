'use client';

import React, { useEffect, useState } from 'react';
import { GitCompareArrows } from 'lucide-react';
import { AppShell } from '@/ui/shell/AppShell';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import { ScreenLayout } from '@/ui/layout/ScreenLayout';
import { Badge } from '@/ui/components/Badge';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@/ui/components/ResizablePanels';
import { workbenchDownload, useWorkbenchMode } from '@/ui/lib/workbench-mode';
import { JourneyProtocolDiffPanel } from './journey/JourneyProtocolDiffPanel';
import { JourneySankeyDiagram } from './journey/JourneySankeyDiagram';
import { JourneyRecordsTable } from './journey/JourneyRecordsTable';
import { JourneySourceRowsTable } from './journey/JourneySourceRowsTable';
import { RecordJourneyInspector } from './journey/RecordJourneyInspector';
import type { JourneyRecordRowDto, RecordJourneyInitialParams } from './journey/journey-types';
import { useRecordJourney } from './journey/useRecordJourney';
import { useRecordJourneyDiff } from './journey/useRecordJourneyDiff';

export type RecordJourneyScreenProps = RecordJourneyInitialParams;

export function RecordJourneyScreen(props: RecordJourneyScreenProps = {}): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  const j = useRecordJourney(props);
  const diff = useRecordJourneyDiff({
    activeProjectId: j.activeProjectId,
    activeProtocolId: j.activeProtocolId,
    protocols: j.protocols,
    arm: j.filters.arm,
  });
  const [flowCollapsed, setFlowCollapsed] = useState(false);
  const [hoveredRecord, setHoveredRecord] = useState<JourneyRecordRowDto | null>(null);
  const highlightedRow = hoveredRecord ?? j.records.find((r) => r.recordId === j.selectedRecordId) ?? null;

  useEffect(() => {
    const ids = diff.compareEnabled
      ? (diff.diffResult?.changedRows.map((r) => r.recordId) ?? [])
      : j.filters.scope !== 'sources'
        ? j.records.map((r) => r.recordId)
        : [];
    if (ids.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement | null)?.isContentEditable) return;
      e.preventDefault();
      const idx = j.selectedRecordId ? ids.indexOf(j.selectedRecordId) : -1;
      const nextIdx = e.key === 'ArrowDown' ? Math.min(ids.length - 1, idx + 1) : Math.max(0, idx <= 0 ? 0 : idx - 1);
      const nextId = ids[nextIdx];
      if (nextId) j.setSelectedRecordId(nextId);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [diff.compareEnabled, diff.diffResult, j.filters.scope, j.records, j.selectedRecordId, j.setSelectedRecordId]);

  const handleExport = (format: 'csv' | 'json') => {
    if (!j.activeProjectId) return;
    const effectiveArm = j.filters.bucket === 'db_removed_pre' ? 'DATABASES' : j.filters.arm;
    const qs = new URLSearchParams({ view: 'export', format, scope: j.filters.scope, arm: effectiveArm });
    if (j.activeProtocolId) qs.set('protocolVersionId', j.activeProtocolId);
    if (j.filters.bucket !== 'ALL') qs.set('bucket', j.filters.bucket);
    if (j.filters.q.trim()) qs.set('q', j.filters.q.trim());
    if (j.filters.scope === 'sources') {
      if (j.filters.sourceStatus !== 'ALL') qs.set('status', j.filters.sourceStatus);
    } else {
      if (j.filters.sourceDb !== 'ALL') qs.set('sourceDb', j.filters.sourceDb);
      if (j.filters.exclusionCode !== 'ALL') qs.set('exclusionCode', j.filters.exclusionCode);
      if (j.filters.actor !== 'ALL') qs.set('actor', j.filters.actor);
      if (j.filters.qaBand !== 'ALL') qs.set('qaBand', j.filters.qaBand);
      if (j.filters.codingStatus !== 'ALL') qs.set('codingStatus', j.filters.codingStatus);
    }
    void workbenchDownload(
      `/api/projects/${j.activeProjectId}/journey?${qs.toString()}`,
      `record-journey-${j.filters.scope}.${format}`
    );
  };

  const activeProject = j.projects.find((p) => p.id === j.activeProjectId) ?? null;
  const activeProtocol = j.protocols.find((p) => p.id === j.activeProtocolId) ?? null;
  const protocolStatus =
    activeProtocol?.status === 'DRAFT' ||
    activeProtocol?.status === 'FROZEN' ||
    activeProtocol?.status === 'SUPERSEDED'
      ? activeProtocol.status
      : null;

  return (
    <AppShell
      activeNavId="journey"
      activeProjectName={activeProject?.name ?? null}
      activeProtocolLabel={activeProtocol ? `v${activeProtocol.semver}` : null}
      activeProtocolStatus={protocolStatus}
      onDataRestored={() => j.reload()}
    >
      <ScreenLayout
        title="Record Journey Inspector"
        badge={
          j.flow ? (
            <Badge variant="secondary" className="text-xs tabular-nums">
              {j.flow.totalIngested.toLocaleString()} ingested
            </Badge>
          ) : undefined
        }
        description="End-to-end audit trail from Stage 0 raw import batches through deduplication, Stage 1 screening, retrieval, Stage 2 eligibility, Stage 3 quality appraisal, and Stage 4 coding."
        contentClassName="p-3 bg-canvas"
        filters={
          j.protocols.length > 0
            ? [
                <div key="pv" className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-muted">Protocol:</span>
                  <select
                    aria-label="Select Protocol Version"
                    value={j.activeProtocolId}
                    disabled={isReadOnly}
                    onChange={(e) => j.setActiveProtocolId(e.target.value)}
                    className="h-7 px-2 rounded-md border border-default bg-surface text-xs font-mono focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {j.protocols.map((p) => (
                      <option key={p.id} value={p.id}>
                        v{p.semver} ({formatEnumLabel(p.status)})
                      </option>
                    ))}
                  </select>
                  {diff.canCompare && (
                    <>
                      <button
                        type="button"
                        data-testid="journey-compare-protocol-btn"
                        aria-pressed={diff.compareEnabled}
                        onClick={() => diff.setCompareEnabled((v) => !v)}
                        className={`h-7 px-2.5 rounded-md border text-xs inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                          diff.compareEnabled
                            ? 'bg-accent text-accent-contrast border-[var(--accent-primary)] font-medium'
                            : 'bg-surface text-primary border-default hover:bg-subtle'
                        }`}
                      >
                        <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Compare protocol</span>
                      </button>
                      {diff.compareEnabled && (
                        <select
                          aria-label="Compare against protocol version"
                          data-testid="journey-compare-protocol-select"
                          value={diff.compareProtocolId}
                          onChange={(e) => diff.setCompareProtocolId(e.target.value)}
                          className="h-7 px-2 rounded-md border border-default bg-surface text-xs font-mono focus:outline-none focus:ring-2 focus:ring-accent"
                        >
                          {j.protocols
                            .filter((p) => p.id !== j.activeProtocolId)
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                vs v{p.semver} ({formatEnumLabel(p.status)})
                              </option>
                            ))}
                        </select>
                      )}
                    </>
                  )}
                  {isReadOnly && (
                    <Badge
                      variant="neutral"
                      className="text-xs"
                      title="Archive contains a single exported protocol snapshot"
                    >
                      Single snapshot
                    </Badge>
                  )}
                </div>,
              ]
            : undefined
        }
      >
        <div className="flex flex-col gap-2.5 flex-1 min-h-0 h-full">
          {j.error && (
            <div className="rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error-text)]">
              {j.error}
            </div>
          )}

          <JourneySankeyDiagram
            flow={j.flow}
            activeBucket={j.filters.bucket}
            highlightedRow={highlightedRow}
            collapsed={flowCollapsed}
            onToggleCollapse={() => setFlowCollapsed((c) => !c)}
            onSelectBucket={j.selectBucket}
            onSelectBreakdownFilter={(patch) =>
              j.updateFilters({
                scope: 'canonical',
                bucket: patch.bucket,
                exclusionCode: patch.exclusionCode ?? 'ALL',
                qaBand: patch.qaBand ?? 'ALL',
              })
            }
          />

          <div className="flex-1 min-h-0 rounded-lg border border-default bg-surface overflow-hidden shadow-xs">
            <ResizablePanelGroup direction="horizontal">
              <ResizablePanel id="journey-list-panel" order={1} defaultSize={54} minSize={34}>
                {diff.compareEnabled ? (
                  <JourneyProtocolDiffPanel
                    diff={diff.diffResult}
                    loading={diff.loadingDiff}
                    error={diff.diffError}
                    selectedRecordId={j.selectedRecordId}
                    onSelectRecord={(id) => j.setSelectedRecordId(id)}
                    onExportCsv={
                      j.activeProjectId && j.activeProtocolId && diff.compareProtocolId
                        ? () => {
                            const qs = new URLSearchParams({
                              view: 'diff',
                              format: 'csv',
                              protocolVersionId: j.activeProtocolId,
                              compareProtocolVersionId: diff.compareProtocolId,
                              arm: j.filters.arm,
                            });
                            void workbenchDownload(
                              `/api/projects/${j.activeProjectId}/journey?${qs.toString()}`,
                              'record-journey-protocol-diff.csv'
                            );
                          }
                        : undefined
                    }
                  />
                ) : j.filters.scope === 'sources' ? (
                  <JourneySourceRowsTable
                    filters={j.filters}
                    rows={j.sourceRows}
                    total={j.total}
                    loading={j.loadingList}
                    onUpdateFilters={j.updateFilters}
                    onSelectRecord={(id) => j.setSelectedRecordId(id)}
                    onExport={handleExport}
                  />
                ) : (
                  <JourneyRecordsTable
                    filters={j.filters}
                    records={j.records}
                    sourceDbs={j.sourceDbs}
                    exclusionCodes={j.exclusionCodes}
                    total={j.total}
                    selectedRecordId={j.selectedRecordId}
                    loading={j.loadingList}
                    onUpdateFilters={j.updateFilters}
                    onResetFilters={j.resetFilters}
                    onSelectRecord={(id) => j.setSelectedRecordId(id)}
                    onHoverRecord={setHoveredRecord}
                    onExport={handleExport}
                  />
                )}
              </ResizablePanel>
              <ResizableHandle withHandle />
              <ResizablePanel id="journey-detail-panel" order={2} defaultSize={46} minSize={30}>
                <RecordJourneyInspector
                  detail={j.detail}
                  loading={j.loadingDetail}
                  detailError={j.detailError}
                  focusStage={j.focusStage}
                  activeProjectId={j.activeProjectId}
                  activeProtocolId={j.activeProtocolId}
                  onSelectRecord={(id) => j.setSelectedRecordId(id)}
                />
              </ResizablePanel>
            </ResizablePanelGroup>
          </div>
        </div>
      </ScreenLayout>
    </AppShell>
  );
}
