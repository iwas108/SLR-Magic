'use client';

import React, { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import type { RecordListItemUiDto } from '@/ui/types';
import { SOURCE_DATABASES, type SearchArm, type SourceDatabase } from '@/domain/identification/types';
import { VirtualizedDataTable } from '@/ui/components/DataTable';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@/ui/components/ResizablePanels';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import { Badge } from '@/ui/components/Badge';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { AppShell } from '@/ui/shell/AppShell';
import {
  getWorkbenchSearchParams,
  syncWorkbenchSearchParams,
} from '@/ui/lib/workbench-mode';
import { ScreenLayout } from '@/ui/layout/ScreenLayout';
import type { BreadcrumbItem } from '@/ui/components/Breadcrumb';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import { RecordDetailPane } from './identification/RecordDetailPane';
import { useRecordsExplorer } from './identification/useRecordsExplorer';

export function RecordsScreen(): React.ReactElement {
  const rx = useRecordsExplorer();
  const { activeProject, activeProtocol } = rx;

  const columns = useMemo<ColumnDef<RecordListItemUiDto>[]>(
    () => [
      {
        accessorKey: 'title',
        header: 'Title & Authors',
        size: 320,
        minSize: 220,
        cell: ({ row }) => (
          <div className="flex flex-col gap-0.5 min-w-0 pr-2">
            <span className="font-medium text-xs text-primary truncate leading-tight">
              {row.original.title}
            </span>
            <span className="text-xs text-muted truncate">
              {row.original.authors || '—'}
            </span>
          </div>
        ),
      },
      {
        accessorKey: 'year',
        header: 'Year',
        size: 70,
        cell: ({ row }) => (
          <span className="text-xs text-secondary">
            {row.original.year ?? '—'}
          </span>
        ),
      },
      {
        id: 'sourceDb',
        header: 'Database',
        size: 130,
        cell: ({ row }) => (
          <span className="text-xs text-secondary truncate">
            {row.original.provenance.foundInDbs.join(', ') || '—'}
          </span>
        ),
      },
      {
        id: 'searchArm',
        header: 'Arm',
        size: 80,
        cell: ({ row }) => (
          <span className="text-xs text-secondary truncate">
            {row.original.provenance.searchArms.map(formatEnumLabel).join(', ')}
          </span>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        size: 130,
        minSize: 125,
        cell: ({ row }) => {
          const isMerged = Boolean(row.original.canonicalIntoId);
          return (
            <StatusBadge
              status={isMerged ? 'neutral' : 'include'}
              label={isMerged ? 'Merged' : 'Canonical'}
            />
          );
        },
      },
    ],
    []
  );

  const breadcrumbs: BreadcrumbItem[] = [
    { label: 'Records', href: '/?screen=records', onClick: rx.selectedRecordId ? rx.handleClearSelection : undefined },
  ];
  if (rx.selectedRecordId) {
    breadcrumbs.push({ label: rx.selectedRecordId.slice(-8), isIdentifier: true });
  }

  return (
    <AppShell
      activeNavId="records"
      activeProjectName={activeProject?.name ?? null}
      activeProtocolLabel={
        activeProtocol
          ? `v${activeProtocol.semver} ${activeProtocol.status}`
          : null
      }
      activeProtocolStatus={activeProtocol?.status ?? null}
      onDataRestored={() => void rx.loadProjects()}
    >
      <ScreenLayout
        breadcrumbs={breadcrumbs}
        title="Records"
        description={`Canonical: ${rx.counts.totalCanonical} · Merged: ${rx.counts.totalMerged} · Benchmark: ${rx.counts.benchmarkCount}`}
        badge={
          <Badge variant="outline" className="text-xs">
            {rx.counts.totalCanonical} canonical · {rx.counts.totalMerged} merged
          </Badge>
        }
        primaryAction={
          activeProject ? (
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={rx.busy}
                onClick={() => void rx.handleResolveMissingDois()}
                className="text-xs h-8"
              >
                Resolve Missing DOIs
              </Button>
              <a
                href={`/api/projects/${encodeURIComponent(activeProject.id)}/records?export=csv`}
                className="inline-flex items-center h-8 px-3 rounded border border-default bg-surface text-xs font-medium text-primary hover:bg-subtle"
              >
                Export CSV
              </a>
            </div>
          ) : undefined
        }
        filters={[
          <select
            key="sourceDb"
            aria-label="Filter by Database"
            value={rx.sourceDb}
            onChange={(e) =>
              rx.setSourceDb(e.target.value as SourceDatabase | 'ALL')
            }
            className="h-8 text-xs rounded border border-default bg-surface px-2 text-primary"
          >
            <option value="ALL">All Databases</option>
            {SOURCE_DATABASES.map((db) => (
              <option key={db} value={db}>
                {db}
              </option>
            ))}
          </select>,

          <div key="status-arm-tag" className="flex items-center gap-2">
            <select
              aria-label="Filter by Status"
              data-testid="records-status-filter"
              value={rx.status}
              onChange={(e) =>
                rx.setStatus(
                  e.target.value as 'CANONICAL' | 'MERGED' | 'EMPTY_DOI' | 'ALL'
                )
              }
              className="h-8 text-xs rounded border border-default bg-surface px-2 text-primary"
            >
              <option value="CANONICAL">
                Canonical Only ({rx.counts.totalCanonical})
              </option>
              <option value="MERGED">
                Merged Duplicates ({rx.counts.totalMerged})
              </option>
              <option value="EMPTY_DOI">Empty DOI Only</option>
              <option value="ALL">All Records ({rx.counts.totalCanonical + rx.counts.totalMerged})</option>
            </select>

            <select
              aria-label="Filter by Search Arm"
              value={rx.searchArm}
              onChange={(e) => rx.setSearchArm(e.target.value as SearchArm | 'ALL')}
              className="h-8 text-xs rounded border border-default bg-surface px-2 text-primary"
            >
              <option value="ALL">All Arms</option>
              {(['S1', 'S2', 'GS1', 'GS2', 'REVIEW_SEEDS', 'BACKWARD_CITATION', 'FORWARD_CITATION', 'MANUAL', 'OTHER'] as const).map((arm) => (
                <option key={arm} value={arm}>{formatEnumLabel(arm)}</option>
              ))}
            </select>

            <select
              aria-label="Filter by Tag"
              value={rx.tagFilter}
              onChange={(e) => rx.setTagFilter(e.target.value)}
              className="h-8 text-xs rounded border border-default bg-surface px-2 text-primary"
            >
              <option value="ALL">All Tags</option>
              <option value="benchmark">Benchmark ({rx.counts.benchmarkCount})</option>
            </select>
          </div>,
        ]}
        search={
          <Input
            type="search"
            aria-label="Search records"
            data-testid="records-search-input"
            value={rx.query}
            onChange={(e) => rx.setQuery(e.target.value)}
            placeholder="Search ID, title, author, DOI, year..."
            className="h-8 text-xs bg-surface"
          />
        }
      >
        {!activeProject ? (
          <div className="p-8 text-center text-sm text-muted">
            No project selected. Create a project on the Projects screen first.
          </div>
        ) : (
          <ResizablePanelGroup
            direction="horizontal"
            autoSaveId="records-layout"
            className="h-full w-full"
          >
            <ResizablePanel
              defaultSize={58}
              minSize={35}
              className="h-full flex flex-col min-w-0"
            >
              <VirtualizedDataTable
                caption={`Records (${rx.records.length})`}
                data={rx.records}
                columns={columns}
                getRowKey={(r) => r.id}
                selectedRowKey={rx.selectedRecordId}
                onRowClick={(r) => {
                  rx.setSelectedRecordId(r.id);
                  if (typeof window !== 'undefined') {
                    const sp = getWorkbenchSearchParams();
                    sp.set('record', r.id);
                    syncWorkbenchSearchParams(sp);
                  }
                  if (rx.activeProjectId) {
                    void rx.loadRecordDetail(rx.activeProjectId, r.id);
                  }
                }}
                emptyMessage="No records match the current filters."
                className="h-full rounded-none border-0 border-r border-default"
              />
            </ResizablePanel>

            <ResizableHandle withHandle />

            <ResizablePanel
              defaultSize={42}
              minSize={25}
              className="h-full min-w-0 bg-surface overflow-hidden"
            >
              <RecordDetailPane
                projectId={rx.activeProjectId}
                detail={rx.detail}
                busy={rx.busy}
                onToggleBenchmarkTag={rx.handleToggleBenchmarkTag}
                onDoiUpdated={rx.handleDoiUpdated}
              />
            </ResizablePanel>
          </ResizablePanelGroup>
        )}
      </ScreenLayout>
    </AppShell>
  );
}
