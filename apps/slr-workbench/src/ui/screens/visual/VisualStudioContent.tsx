'use client';

import React, { useState } from 'react';
import type { PickTarget } from './three/scene-engine';
import { Button } from '@/ui/components/Button';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/ui/components/ResizablePanels';
import type { SceneModel } from '@/domain/visual/scene-model';
import type { AnatomySelection } from './visual-types';
import { Anatomy2DFallback } from './Anatomy2DFallback';
import { AnatomyCohortView } from './AnatomyCohortView';
import { AnatomyDiffView } from './AnatomyDiffView';
import { AnatomyGallery, AnatomyGalleryToolbar } from './AnatomyGallery';
import { AnatomyLegend } from './AnatomyLegend';
import { AnatomyStudiesSidebar } from './AnatomyStudiesSidebar';
import { EvidencePanel } from './EvidencePanel';
import type { TwinAnatomyWorkbenchState } from './useTwinAnatomyWorkbench';

export interface ThreeSceneRenderProps {
  readonly scene: SceneModel;
  readonly theme: 'light' | 'dark';
  readonly showIdealGhost: boolean;
  readonly onToggleIdealGhost: () => void;
  readonly pausePulse: boolean;
  readonly onTogglePausePulse: () => void;
  readonly onSwitchTo2D: () => void;
  readonly selectedTarget: AnatomySelection;
  readonly onSelect: (t: AnatomySelection) => void;
  readonly focusRequest: { readonly target: PickTarget; readonly nonce: number } | null;
}

export function VisualStudioAnatomyContent({
  wb,
  renderThreeScene,
}: {
  readonly wb: TwinAnatomyWorkbenchState;
  readonly renderThreeScene: (props: ThreeSceneRenderProps) => React.ReactNode;
}): React.ReactElement {
  const [listCollapsed, setListCollapsed] = useState(false);
  const [focusRequest, setFocusRequest] = useState<{ readonly target: PickTarget; readonly nonce: number } | null>(null);

  if (!wb.data) {
    return <div className="flex-1 flex items-center justify-center text-xs text-secondary">No anatomy scenes available.</div>;
  }

  if (wb.viewMode === 'compare') {
    return (
      <AnatomyDiffView
        scenes={wb.data.scenes}
        leftRecordId={wb.selectedRecordId}
        rightRecordId={wb.compareRecordId}
        onChangeLeft={wb.setSelectedRecordId}
        onChangeRight={wb.setCompareRecordId}
        onSwap={() => {
          const curLeft = wb.selectedScene?.recordId ?? null;
          if (wb.compareRecordId) wb.setSelectedRecordId(wb.compareRecordId);
          if (curLeft) wb.setCompareRecordId(curLeft);
        }}
        theme={wb.theme}
        showIdealGhost={wb.showIdealGhost}
        onToggleIdealGhost={() => wb.setShowIdealGhost(!wb.showIdealGhost)}
        pausePulse={wb.pausePulse}
        onTogglePausePulse={() => wb.setPausePulse(!wb.pausePulse)}
      />
    );
  }

  if (wb.viewMode === 'gallery') {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-4">
        <AnatomyGalleryToolbar
          totalCount={wb.filteredScenes.length}
          filters={wb.filters}
          domainOptions={wb.domainOptions}
          sortBy={wb.sortBy}
          onUpdateFilters={wb.updateFilters}
          onResetFilters={wb.resetFilters}
          onSortChange={wb.setSortBy}
        />
        <AnatomyGallery
          scenes={wb.filteredScenes}
          selectedRecordId={wb.selectedRecordId}
          onOpenStudy={(recordId) => {
            wb.setSelectedRecordId(recordId);
            wb.setViewMode('single');
          }}
          onPinCompare={wb.pinToCompare}
        />
      </div>
    );
  }

  if (wb.viewMode === 'cohort') {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto p-6">
        <AnatomyCohortView
          cohort={wb.data.cohort}
          onFilterByPart={(part, status) => wb.applyCohortFilter({ partFilter: { part, status } })}
          onFilterByDimension={(dimension, status) => wb.applyCohortFilter({ dimensionFilter: { dimension, status } })}
          onFilterByTierFunction={(tier, func) => wb.applyCohortFilter({ tierFunctionFilter: { tier, func } })}
        />
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden">
      <AnatomyStudiesSidebar
        collapsed={listCollapsed}
        onToggleCollapsed={() => setListCollapsed((v) => !v)}
        scenes={wb.filteredScenes}
        selectedRecordId={wb.selectedScene?.recordId ?? null}
        onSelectRecord={wb.setSelectedRecordId}
        filters={wb.filters}
        onUpdateFilters={wb.updateFilters}
        onResetFilters={wb.resetFilters}
        domainOptions={wb.domainOptions}
        sortBy={wb.sortBy}
        onSortChange={wb.setSortBy}
      />
      <ResizablePanelGroup direction="horizontal" className="flex-1 min-w-0">
        <ResizablePanel defaultSize={66} minSize={40}>
          <div className="h-full w-full flex flex-col overflow-hidden">
            {wb.selectedScene && (
              wb.rendererMode === '3d' ? (
                renderThreeScene({
                  scene: wb.selectedScene,
                  theme: wb.theme,
                  showIdealGhost: wb.showIdealGhost,
                  onToggleIdealGhost: () => wb.setShowIdealGhost(!wb.showIdealGhost),
                  pausePulse: wb.pausePulse,
                  onTogglePausePulse: () => wb.setPausePulse(!wb.pausePulse),
                  onSwitchTo2D: () => wb.setRendererMode('2d'),
                  selectedTarget: wb.selectedTarget,
                  onSelect: wb.setSelectedTarget,
                  focusRequest,
                })
              ) : (
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  <div className="px-3 py-2 border-b border-default bg-surface flex items-center justify-between text-xs shrink-0">
                    <span className="text-secondary">Accessible 2D anatomy view</span>
                    <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => wb.setRendererMode('3d')}>
                      3D view
                    </Button>
                  </div>
                  <Anatomy2DFallback scene={wb.selectedScene} selectedTarget={wb.selectedTarget} onSelect={wb.setSelectedTarget} />
                </div>
              )
            )}
            <AnatomyLegend />
          </div>
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize={34} minSize={22}>
          <div className="h-full w-full border-l border-default overflow-hidden">
            {wb.selectedScene && (
              <EvidencePanel
                scene={wb.selectedScene}
                selectedTarget={wb.selectedTarget}
                onSelect={wb.setSelectedTarget}
                onPinCompare={wb.pinToCompare}
                onFocusIn3D={wb.rendererMode === '3d'
                  ? (target) => setFocusRequest((prev) => ({ target, nonce: (prev?.nonce ?? 0) + 1 }))
                  : undefined}
              />
            )}
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}
