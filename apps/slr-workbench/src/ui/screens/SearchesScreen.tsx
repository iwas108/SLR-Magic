'use client';

import React, { useState } from 'react';
import { Tabs } from '@/ui/primitives/Tabs';
import { AppShell } from '@/ui/shell/AppShell';
import { ScreenLayout } from '@/ui/layout/ScreenLayout';
import { Badge } from '@/ui/components/Badge';
import { themeTokens } from '@/ui/theme/tokens';
import { BatchImportTab } from './identification/BatchImportTab';
import { ManualAndV1ImportTab } from './identification/ManualAndV1ImportTab';
import { PrismaIdentificationPanel } from './identification/PrismaIdentificationPanel';
import { SearchLogTab } from './identification/SearchLogTab';
import { useIdentificationWorkbench } from './identification/useIdentificationWorkbench';

export function SearchesScreen(): React.ReactElement {
  const [activeTab, setActiveTab] = useState('search_log');
  const wb = useIdentificationWorkbench();
  const { activeProject, activeProtocol, overview } = wb;

  return (
    <AppShell
      activeNavId="searches"
      activeProjectName={activeProject?.name ?? null}
      activeProtocolLabel={
        activeProtocol
          ? `v${activeProtocol.semver}`
          : null
      }
      activeProtocolStatus={activeProtocol?.status ?? null}
      onDataRestored={() => void wb.loadAll()}
    >
      <ScreenLayout
        title="Searches & Import"
        badge={
          overview ? (
            <Badge variant="outline" className="text-xs">
              {overview.searches.length} searches · {overview.batches.length} batches
            </Badge>
          ) : undefined
        }
        description="PRISMA-S database search entries, bibliographic imports (Scopus, IEEE, RIS, BibTeX), and provenance accounting."
      >
        <div className="flex flex-col h-full overflow-y-auto p-6 gap-4">
          {wb.error && (
            <div
              role="alert"
              className="p-3 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)] text-xs"
            >
              {wb.error}
            </div>
          )}

          {!activeProject ? (
            <div className={themeTokens.classes.surfaceCard}>
              <p className="text-sm text-[var(--text-secondary)]">
                No project selected. Create a project on the Projects screen first.
              </p>
            </div>
          ) : !overview ? (
            <div className={themeTokens.classes.surfaceCard}>
              <p className="text-sm text-[var(--text-secondary)]">
                Loading project searches and imports...
              </p>
            </div>
          ) : (
            <>
              <PrismaIdentificationPanel
                report={overview.prismaReport}
                projectId={activeProject.id}
              />

              <Tabs
                ariaLabel="Searches and import sections"
                activeTabId={activeTab}
                onSelectTab={setActiveTab}
                items={[
                  {
                    id: 'search_log',
                    label: `Search Log & Batches (${overview.searches.length} / ${overview.batches.length})`,
                    content: (
                      <SearchLogTab
                        searches={overview.searches}
                        batches={overview.batches}
                        busy={wb.busy}
                        onCreateSearch={wb.handleCreateSearch}
                      />
                    ),
                  },
                  {
                    id: 'batch_import',
                    label: 'Import File (CSV / RIS / BibTeX)',
                    content: (
                      <BatchImportTab
                        searches={overview.searches}
                        preview={wb.preview}
                        busy={wb.busy}
                        onPreviewFile={wb.handlePreviewFile}
                        onImportBatch={wb.handleImportBatch}
                        onClearPreview={() => wb.setPreview(null)}
                      />
                    ),
                  },
                  {
                    id: 'manual_v1',
                    label: 'Manual Entry',
                    content: (
                      <ManualAndV1ImportTab
                        busy={wb.busy}
                        searches={overview.searches}
                        onCreateManualRecord={wb.handleCreateManualRecord}
                      />
                    ),
                  },
                ]}
              />
            </>
          )}
        </div>
      </ScreenLayout>
    </AppShell>
  );
}
