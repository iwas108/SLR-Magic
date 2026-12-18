'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import { AppShell } from '@/ui/shell/AppShell';
import { ScreenLayout } from '@/ui/layout/ScreenLayout';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { themeTokens } from '@/ui/theme/tokens';
import { DynamicCodebookSynthesisPanel } from './reports/DynamicCodebookSynthesisPanel';
import { AnatomyTemplateValidatorDrawer } from './visual/AnatomyTemplateValidatorDrawer';
import { ChartStudioPanel } from './visual/ChartStudioPanel';
import { GenericScene3DPanel } from './visual/GenericScene3DPanel';
import { VisualStudioAnatomyContent } from './visual/VisualStudioContent';
import { useTwinAnatomyWorkbench } from './visual/useTwinAnatomyWorkbench';

const ThreeSceneRenderer = dynamic(() => import('./visual/ThreeSceneRenderer'), {
  ssr: false,
  loading: () => (
    <div className="flex-1 min-h-0 flex items-center justify-center text-xs text-secondary bg-canvas">
      Loading 3D renderer...
    </div>
  ),
});

type StudioTab = 'charts' | 'projection3d' | 'codebook' | 'anatomy';

export interface TwinAnatomyScreenProps {
  readonly initialRecordId?: string;
}

export function TwinAnatomyScreen({ initialRecordId }: TwinAnatomyScreenProps): React.ReactElement {
  const wb = useTwinAnatomyWorkbench(initialRecordId);
  const [studioTab, setStudioTab] = useState<StudioTab | null>(null);
  const [validatorOpen, setValidatorOpen] = useState(false);
  const activeProject = wb.projects.find((p) => p.id === wb.activeProjectId) ?? null;

  const hasAnatomyScenes = Boolean(
    wb.hasCompatibleTemplate && wb.data && wb.data.scenes.length > 0,
  );
  const resolvedTab: StudioTab =
    studioTab === 'anatomy' && !hasAnatomyScenes
      ? 'charts'
      : studioTab ?? (hasAnatomyScenes ? 'anatomy' : 'charts');

  const headerFilters: [React.ReactNode, React.ReactNode] = [
    wb.hasCompatibleTemplate ? (
      <div key="tpl-select" className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-secondary">Template:</span>
        <select
          aria-label="Select Anatomy Template"
          value={wb.selectedTemplateFile}
          onChange={(e) => wb.setSelectedTemplateFile(e.target.value)}
          className="h-7 px-2 rounded border border-default bg-surface text-xs font-mono cursor-pointer"
          data-identifier
        >
          {wb.templates.length === 0 ? (
            <option value={wb.selectedTemplateFile}>{wb.selectedTemplateFile || 'Generic Codebook'}</option>
          ) : (
            wb.templates.map((t) => (
              <option key={t.fileName} value={t.fileName} disabled={!t.selectable}>
                {t.fileName}{t.selectable ? '' : ' (invalid)'}
              </option>
            ))
          )}
        </select>
        {activeProject && (
          <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setValidatorOpen((v) => !v)}>
            Validate YAML
          </Button>
        )}
      </div>
    ) : (
      <div key="tpl-select" className="flex items-center gap-2 text-xs text-secondary">
        <span>Codebook-driven Studio</span>
        {activeProject && (
          <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setValidatorOpen((v) => !v)}>
            Validate YAML
          </Button>
        )}
      </div>
    ),
    <div key="view-tabs" className="flex flex-wrap items-center gap-1" role="group" aria-label="Visual studio view mode">
      <Button type="button" size="sm" variant={resolvedTab === 'charts' ? 'default' : 'outline'} className="h-7 px-2.5 text-xs" onClick={() => setStudioTab('charts')}>
        19-Chart Studio
      </Button>
      <Button type="button" size="sm" variant={resolvedTab === 'projection3d' ? 'default' : 'outline'} className="h-7 px-2.5 text-xs" onClick={() => setStudioTab('projection3d')}>
        3D Projection
      </Button>
      <Button type="button" size="sm" variant={resolvedTab === 'codebook' ? 'default' : 'outline'} className="h-7 px-2.5 text-xs" onClick={() => setStudioTab('codebook')}>
        Codebook Analytics
      </Button>
      {hasAnatomyScenes && (
        ([
          { id: 'single', label: 'Study view' },
          { id: 'compare', label: 'Compare' },
          { id: 'gallery', label: 'Gallery' },
          { id: 'cohort', label: 'Cohort body' },
        ] as const).map((tab) => (
          <Button
            key={tab.id}
            type="button"
            size="sm"
            variant={resolvedTab === 'anatomy' && wb.viewMode === tab.id ? 'default' : 'outline'}
            className="h-7 px-2.5 text-xs"
            onClick={() => {
              setStudioTab('anatomy');
              wb.setViewMode(tab.id);
            }}
          >
            {tab.label}
          </Button>
        ))
      )}
    </div>,
  ];

  return (
    <AppShell
      activeNavId="anatomy"
      activeProjectName={activeProject?.name ?? null}
      onDataRestored={() => void wb.reload()}
    >
      <ScreenLayout
        title="3D & Visual Studio"
        badge={
          wb.data ? (
            <Badge variant="outline" className="text-xs">
              {wb.data.cohort.totalStudies} coded studies
            </Badge>
          ) : wb.totalCodedStudies !== null ? (
            <Badge variant="outline" className="text-xs">
              {wb.totalCodedStudies} coded studies
            </Badge>
          ) : undefined
        }
        description="Interactive 19-Chart ECharts Studio, template-driven 3D projection, and dynamic codebook synthesis paired with verbatim evidence."
        filters={headerFilters}
      >
        {resolvedTab === 'anatomy' && wb.error && (
          <div className="mx-4 mt-3 p-3 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)] text-xs flex justify-between items-center shrink-0">
            <span>{wb.error}</span>
            <button type="button" onClick={() => void wb.reload()} className={`${themeTokens.classes.buttonSecondary} text-xs py-1 px-2`}>
              Retry
            </button>
          </div>
        )}

        {wb.data?.blindLock.active && (
          <div className="mx-4 mt-3 px-3 py-2 rounded border border-[var(--status-review-border)] bg-[var(--status-review-bg)] text-[var(--status-review-text)] text-xs shrink-0">
            {wb.data.blindLock.withheldRecordCount} record(s) withheld under active blind core-check lock.
          </div>
        )}

        {validatorOpen && activeProject && (
          <AnatomyTemplateValidatorDrawer projectId={activeProject.id} onClose={() => setValidatorOpen(false)} />
        )}

        {wb.busy && studioTab === null ? (
          <div className="flex-1 flex items-center justify-center text-xs text-secondary">
            Loading 3D &amp; visual scenes...
          </div>
        ) : resolvedTab === 'charts' && activeProject ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-6">
            <ChartStudioPanel projectId={activeProject.id} dark={wb.theme === 'dark'} />
          </div>
        ) : resolvedTab === 'projection3d' && activeProject ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-6">
            <GenericScene3DPanel projectId={activeProject.id} dark={wb.theme === 'dark'} />
          </div>
        ) : resolvedTab === 'codebook' && activeProject ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-4">
            <DynamicCodebookSynthesisPanel projectId={activeProject.id} />
          </div>
        ) : resolvedTab === 'anatomy' ? (
          <VisualStudioAnatomyContent
            wb={wb}
            renderThreeScene={(props) => <ThreeSceneRenderer {...props} />}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center text-xs text-secondary">
            {wb.busy ? 'Loading 3D & visual scenes...' : 'Select a project to view 3D & Visual Studio.'}
          </div>
        )}
      </ScreenLayout>
    </AppShell>
  );
}
