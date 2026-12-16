'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AppShell } from '@/ui/shell/AppShell';
import { ScreenLayout } from '@/ui/layout/ScreenLayout';
import { Badge } from '@/ui/components/Badge';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@/ui/components/ResizablePanels';
import { themeTokens } from '@/ui/theme/tokens';
import { SnowballBulkLinkPanel } from './snowball/SnowballBulkLinkPanel';
import { SnowballImportSection } from './snowball/SnowballImportSection';
import { SnowballIterationsTable } from './snowball/SnowballIterationsTable';
import { SnowballLinksTable } from './snowball/SnowballLinksTable';
import { SnowballSecondSourcePanel } from './snowball/SnowballSecondSourcePanel';
import { SnowballSeedListPane } from './snowball/SnowballSeedListPane';
import { SnowballSeedNoteForm } from './snowball/SnowballSeedNoteForm';
import { useSnowballWorkbench } from './snowball/useSnowballWorkbench';

export function SnowballScreen(): React.ReactElement {
  const wb = useSnowballWorkbench();
  const [rightPanel, setRightPanel] = useState<'SEED_DETAILS' | 'BULK_LINK' | 'SECOND_SOURCE'>('SEED_DETAILS');

  const activeProject = wb.projects.find((p) => p.id === wb.activeProjectId) ?? null;
  const seeds = wb.workbench?.seeds ?? [];
  const iterationStatus = wb.workbench?.iterationStatus ?? {
    activeIteration: 1,
    isOpen: true,
    closedAt: null,
  };

  const filteredSeeds = seeds.filter((s) => {
    if (wb.chasedFilter === 'NOT_CHASED') return !s.isChased;
    if (wb.chasedFilter === 'CHASED') return s.isChased;
    return true;
  });

  const selectedSeed =
    filteredSeeds.find((s) => s.recordId === wb.selectedSeedId) ??
    filteredSeeds[0] ??
    seeds.find((s) => s.recordId === wb.selectedSeedId) ??
    null;

  return (
    <AppShell
      activeNavId="snowballing"
      activeProjectName={activeProject?.name ?? null}
      onDataRestored={() => void wb.reload()}
    >
      <ScreenLayout
        title="Snowballing & Other Methods"
        badge={
          <Badge variant="outline" className="text-xs">
            {seeds.length} {seeds.length === 1 ? 'seed study' : 'seed studies'}
          </Badge>
        }
        description="Backward reference list chasing and forward citation tracking for confirmed Stage 2 included studies. Deduplicates into Stage 1 Review queue."
        moreActions={[
          {
            label: 'Open Review Queue (Stage 1)',
            onSelect: () => {
              if (typeof window !== 'undefined') {
                window.location.href = '/?screen=review';
              }
            },
          },
        ]}
      >
        <ResizablePanelGroup
          direction="horizontal"
          autoSaveId="snowball-layout"
          className="h-full w-full"
        >
          <ResizablePanel defaultSize={55} minSize={35} className="h-full flex flex-col min-w-0">
            <SnowballSeedListPane
              seeds={seeds}
              filteredSeeds={filteredSeeds}
              selectedSeedId={selectedSeed?.recordId ?? null}
              chasedFilter={wb.chasedFilter}
              iterationStatus={iterationStatus}
              busy={wb.busy}
              error={wb.error}
              activeRightPanel={rightPanel}
              onSelectSeed={(id) => {
                wb.setSelectedSeedId(id);
                setRightPanel('SEED_DETAILS');
              }}
              onFilterChange={wb.setChasedFilter}
              onCloseIteration={() => void wb.handleCloseIteration()}
              onOpenBulkLink={() => setRightPanel('BULK_LINK')}
              onOpenSecondSource={() => setRightPanel('SECOND_SOURCE')}
            />
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel defaultSize={45} minSize={30} className="h-full flex flex-col min-w-0 bg-[var(--bg-surface)]">
            {rightPanel === 'BULK_LINK' ? (
              <SnowballBulkLinkPanel
                seeds={seeds}
                availableBatches={wb.workbench?.availableImportBatches ?? []}
                busy={wb.busy}
                onSubmit={wb.handleLinkBulkImports}
                onClose={() => setRightPanel('SEED_DETAILS')}
              />
            ) : rightPanel === 'SECOND_SOURCE' ? (
              <SnowballSecondSourcePanel
                seeds={seeds}
                preview={wb.secondSourcePreview}
                busy={wb.busy}
                onFetch={() => wb.handleFetchSecondSource()}
                onImport={wb.handleImportSecondSource}
                onClose={() => setRightPanel('SEED_DETAILS')}
              />
            ) : selectedSeed ? (
              <div className="flex flex-col h-full overflow-y-auto p-4 gap-4">
                <div className="border-b border-[var(--border-default)] pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      Active Seed Details
                    </span>
                    <Link
                      href="/?screen=review"
                      className={`${themeTokens.classes.buttonSecondary} text-xs py-1 px-2.5`}
                    >
                      Open Review Queue (Stage 1)
                    </Link>
                  </div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)] mt-1 line-clamp-2">
                    {selectedSeed.title}
                  </h2>
                  <div className="text-xs text-[var(--text-secondary)] mt-1">
                    {selectedSeed.authors} {selectedSeed.year ? `(${selectedSeed.year})` : ''} · ID {selectedSeed.recordId.slice(-8)}
                  </div>
                  {selectedSeed.doi && (
                    <div data-identifier="doi" className="text-xs font-mono text-[var(--text-tertiary)] mt-0.5">
                      DOI: {selectedSeed.doi}
                    </div>
                  )}
                  <div className="text-xs text-[var(--text-tertiary)] mt-1 flex flex-wrap items-center gap-2">
                    <span>
                      Backward:{' '}
                      {selectedSeed.backwardBulkChase
                        ? `Bulk batch ${selectedSeed.backwardBulkChase.batchId.slice(-8)} (${selectedSeed.backwardBulkChase.chasedDate.slice(0, 10)})`
                        : selectedSeed.backwardImportDate
                          ? selectedSeed.backwardImportDate.slice(0, 10)
                          : 'Not yet'}
                    </span>
                    <span>·</span>
                    <span>
                      Forward:{' '}
                      {selectedSeed.forwardBulkChase
                        ? `Bulk batch ${selectedSeed.forwardBulkChase.batchId.slice(-8)} (${selectedSeed.forwardBulkChase.chasedDate.slice(0, 10)})`
                        : selectedSeed.forwardImportDate
                          ? selectedSeed.forwardImportDate.slice(0, 10)
                          : 'Not yet'}
                    </span>
                  </div>
                </div>

                <SnowballSeedNoteForm
                  seed={selectedSeed}
                  busy={wb.busy}
                  onSaveNote={wb.handleSaveSeedNote}
                />

                <SnowballImportSection
                  selectedSeed={selectedSeed}
                  direction={wb.direction}
                  busy={wb.busy}
                  onDirectionChange={wb.setDirection}
                  onImport={wb.handleExecuteImport}
                />

                {wb.workbench && wb.workbench.iterations.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <SnowballIterationsTable
                      iterations={wb.workbench.iterations.filter(
                        (it) =>
                          it.seedRecordId === selectedSeed.recordId ||
                          it.seedRecordIds?.includes(selectedSeed.recordId) ||
                          !it.seedRecordId
                      )}
                    />
                  </div>
                )}

                {wb.workbench && wb.workbench.links.length > 0 && activeProject && (
                  <div className="flex flex-col gap-2">
                    <SnowballLinksTable
                      projectId={activeProject.id}
                      links={wb.workbench.links.filter(
                        (lnk) => lnk.seedRecordId === selectedSeed.recordId
                      )}
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-center h-full p-6 text-sm text-[var(--text-secondary)]">
                Select a confirmed Stage 2 seed study to manage citation chasing and references.
              </div>
            )}
          </ResizablePanel>
        </ResizablePanelGroup>
      </ScreenLayout>
    </AppShell>
  );
}
