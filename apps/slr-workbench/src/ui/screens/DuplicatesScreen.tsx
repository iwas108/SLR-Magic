'use client';

import React, { useState } from 'react';
import { Check, X, SkipForward, Sparkles } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import { Badge } from '@/ui/components/Badge';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@/ui/components/ResizablePanels';
import { AppShell } from '@/ui/shell/AppShell';
import { ScreenLayout } from '@/ui/layout/ScreenLayout';
import type { DuplicateCandidateUiDto } from '@/ui/types';
import { CandidateComparisonPane } from './identification/CandidateComparisonPane';
import { DuplicateCandidatesList } from './identification/DuplicateCandidatesList';
import { DuplicatesAuditTable } from './identification/DuplicatesAuditTable';
import { DuplicatesHeaderActions } from './identification/DuplicatesHeaderActions';
import { DuplicatesScanProgress } from './identification/DuplicatesScanProgress';
import { useDuplicatesAsyncOps } from './identification/useDuplicatesAsyncOps';
import { useIdentificationWorkbench } from './identification/useIdentificationWorkbench';

export function DuplicatesScreen(): React.ReactElement {
  const wb = useIdentificationWorkbench();
  const { activeProject, activeProtocol, overview } = wb;
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [reason, setReason] = useState('');
  const [viewMode, setViewMode] = useState<'candidates' | 'audit'>('candidates');

  const asyncOps = useDuplicatesAsyncOps(
    activeProject?.id ?? null,
    () => {
      if (activeProject) void wb.loadProjectData(activeProject.id);
    }
  );

  const candidates = overview?.duplicateCandidates ?? [];
  const activeCandidate: DuplicateCandidateUiDto | null =
    candidates[selectedIdx] ?? candidates[0] ?? null;

  const handleDecision = async (
    action: 'MERGE_B_INTO_A' | 'MERGE_A_INTO_B' | 'KEEP_SEPARATE'
  ): Promise<void> => {
    if (!activeCandidate || !reason.trim()) return;
    const ok = await wb.handleResolveDuplicate({
      recordAId: activeCandidate.recordA.id,
      recordBId: activeCandidate.recordB.id,
      decisionAction: action,
      reason: reason.trim(),
    });
    if (ok) {
      setReason('');
      setSelectedIdx(0);
    }
  };

  const handleSplitPair = (recordAId: string, recordBId: string) => {
    void wb.handleResolveDuplicate({
      recordAId,
      recordBId,
      decisionAction: 'SPLIT',
      reason: reason.trim() || 'Reversed merge after inspection',
    });
  };

  return (
    <AppShell
      activeNavId="duplicates"
      activeProjectName={activeProject?.name ?? null}
      activeProtocolLabel={
        activeProtocol ? `v${activeProtocol.semver}` : null
      }
      activeProtocolStatus={activeProtocol?.status ?? null}
      onDataRestored={() => void wb.loadAll()}
    >
      <ScreenLayout
        title="Duplicates"
        description="Candidate fuzzy duplicate pairs and human resolution"
        badge={
          <Badge variant="outline" className="text-xs">
            {candidates.length} fuzzy pair{candidates.length === 1 ? '' : 's'}
          </Badge>
        }
        filters={[
          <div
            key="filters"
            className="inline-flex rounded border border-default p-0.5 bg-surface text-xs"
          >
            <button
              type="button"
              onClick={() => setViewMode('candidates')}
              className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer ${
                viewMode === 'candidates'
                  ? 'bg-accent text-accent-contrast font-semibold shadow-xs'
                  : 'text-muted hover:text-primary'
              }`}
            >
              Candidates ({candidates.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('audit')}
              className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer ${
                viewMode === 'audit'
                  ? 'bg-accent text-accent-contrast font-semibold shadow-xs'
                  : 'text-muted hover:text-primary'
              }`}
            >
              Audit Trail ({overview?.dedupeDecisions.length ?? 0})
            </button>
          </div>,
        ]}
        primaryAction={
          <DuplicatesHeaderActions
            isChecking={asyncOps.isChecking}
            onTriggerCheck={(threshold) => void asyncOps.triggerCheck(threshold)}
            disabled={!activeProject}
          />
        }
      >
        {!activeProject || !overview ? (
          <div className="p-8 text-center text-sm text-muted">
            No project selected. Create a project on the Projects screen first.
          </div>
        ) : (
          <div className="flex flex-col h-full w-full overflow-hidden">
            {asyncOps.progress?.running && (
              <DuplicatesScanProgress
                progress={asyncOps.progress}
                onCancel={asyncOps.cancelCheck}
              />
            )}

            {viewMode === 'audit' ? (
              <DuplicatesAuditTable
                decisions={overview.dedupeDecisions}
                busy={wb.busy}
                onSplitPair={handleSplitPair}
              />
            ) : candidates.length > 0 && activeCandidate ? (
              <ResizablePanelGroup
                direction="horizontal"
                autoSaveId="duplicates-split-layout"
                className="h-full w-full"
              >
                <ResizablePanel
                  defaultSize={32}
                  minSize={22}
                  maxSize={45}
                  className="h-full flex flex-col min-w-0 border-r border-default bg-surface"
                >
                  <div className="p-2.5 border-b border-default bg-subtle text-xs font-semibold text-primary select-none flex items-center justify-between">
                    <span>Candidate Pairs</span>
                    <span className="text-muted font-normal">
                      {candidates.length} pending
                    </span>
                  </div>
                  <div className="flex-1 min-h-0 overflow-hidden">
                    <DuplicateCandidatesList
                      candidates={candidates}
                      selectedIdx={selectedIdx}
                      onSelectCandidate={setSelectedIdx}
                    />
                  </div>
                </ResizablePanel>

                <ResizableHandle withHandle />

                <ResizablePanel
                  defaultSize={68}
                  minSize={45}
                  className="h-full flex flex-col min-w-0 bg-surface overflow-hidden"
                >
                  <div className="flex-1 min-h-0 overflow-hidden">
                    <CandidateComparisonPane candidate={activeCandidate} />
                  </div>

                  <div className="p-3 border-t border-default bg-subtle flex flex-wrap items-center justify-between gap-3 shrink-0 select-none">
                    <div className="flex items-center gap-2 flex-1 min-w-[280px] max-w-xl">
                      <Input
                        type="text"
                        aria-label="Deduplication Decision Reason"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Mandatory reason for manual merge or separation..."
                        className="h-8 text-xs bg-surface"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !wb.busy && reason.trim()) {
                            e.preventDefault();
                            void handleDecision('MERGE_B_INTO_A');
                          }
                        }}
                      />
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="default"
                        disabled={wb.busy || !reason.trim()}
                        onClick={() => void handleDecision('MERGE_B_INTO_A')}
                        className="text-xs h-8 gap-1.5"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Merge B into A</span>
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        disabled={wb.busy || !reason.trim()}
                        onClick={() => void handleDecision('MERGE_A_INTO_B')}
                        className="text-xs h-8 gap-1.5"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Merge A into B</span>
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        disabled={wb.busy || !reason.trim()}
                        onClick={() => void handleDecision('KEEP_SEPARATE')}
                        className="text-xs h-8 gap-1.5"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Keep Separate</span>
                      </Button>

                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={candidates.length <= 1}
                        onClick={() =>
                          setSelectedIdx((idx) => (idx + 1) % candidates.length)
                        }
                        className="text-xs h-8 gap-1.5 text-muted hover:text-primary"
                      >
                        <SkipForward className="h-3.5 w-3.5" />
                        <span>Skip</span>
                      </Button>
                    </div>
                  </div>
                </ResizablePanel>
              </ResizablePanelGroup>
            ) : (
              <div className="p-8 text-center text-sm text-muted flex flex-col items-center justify-center gap-3">
                <p>
                  No unresolved fuzzy duplicate candidates found above the similarity threshold.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={asyncOps.isChecking}
                  onClick={() => void asyncOps.triggerCheck(0.72)}
                  className="text-xs gap-1.5"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Scan for Candidates Now</span>
                </Button>
              </div>
            )}
          </div>
        )}
      </ScreenLayout>
    </AppShell>
  );
}
