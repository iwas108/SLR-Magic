'use client';

import React, { useState } from 'react';
import { assessPrismaSCompleteness } from '@/domain/identification/search-log-export';
import type {
  ImportBatch,
  SearchEntry,
} from '@/domain/identification/types';
import { DataTable } from '@/ui/primitives/DataTable';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { Drawer } from '@/ui/primitives/Drawer';
import { themeTokens } from '@/ui/theme/tokens';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import type { CreateSearchInputUiDto } from '@/ui/types';
import { SearchEntryForm } from './SearchEntryForm';

export interface SearchLogTabProps {
  readonly searches: readonly SearchEntry[];
  readonly batches: readonly ImportBatch[];
  readonly busy: boolean;
  readonly onCreateSearch: (input: CreateSearchInputUiDto) => Promise<boolean>;
}

export function SearchLogTab({
  searches,
  batches,
  busy,
  onCreateSearch,
}: SearchLogTabProps): React.ReactElement {
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">PRISMA-S Search Log ({searches.length})</h3>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className={themeTokens.classes.buttonPrimary}
          >
            Add search
          </button>
        </div>
        <DataTable
          caption="PRISMA-S search entries"
          rows={searches}
          getRowKey={(s) => s.id}
          emptyMessage="No search entries recorded yet."
          columns={[
            {
              id: 'sourceDb',
              header: 'Database',
              render: (s) => (
                <div className="flex flex-col">
                  <span className="font-semibold">{s.sourceDb}</span>
                  {s.platformInterface && (
                    <span className="text-xs text-[var(--text-secondary)]">{s.platformInterface}</span>
                  )}
                </div>
              ),
            },
            {
              id: 'searchString',
              header: 'Query String',
              render: (s) => (
                <span data-identifier="query" className="font-mono text-xs whitespace-pre-wrap break-words max-w-[420px] block">
                  {s.searchString || s.notes || '—'}
                </span>
              ),
            },
            {
              id: 'searchDate',
              header: 'Date Run',
              render: (s) => (
                <span className="text-xs">{s.searchDate}</span>
              ),
            },
            {
              id: 'recordsImported',
              header: 'Records Imported',
              render: (s) => {
                const linkedBatches = batches.filter((b) => b.searchId === s.id);
                const totalInserted = linkedBatches.reduce((acc, b) => acc + b.rowsInserted, 0);
                const totalInFiles = linkedBatches.reduce((acc, b) => acc + b.rowsInFile, 0);
                if (linkedBatches.length === 0) {
                  return (
                    <span className="text-xs text-[var(--text-secondary)]">
                      {s.hitsReported !== null ? `${s.hitsReported} hits reported (0 imported)` : '—'}
                    </span>
                  );
                }
                return (
                  <span className="text-xs font-medium">
                    {totalInserted} canonical ({totalInFiles} raw)
                  </span>
                );
              },
            },
            {
              id: 'searchArm',
              header: 'Search Arm & PRISMA-S',
              render: (s) => {
                const prismaS = assessPrismaSCompleteness(s);
                return (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs">{s.searchArm}</span>
                    <StatusBadge status={s.prismaColumn === 'DATABASES' ? 'include' : 'neutral'} label={formatEnumLabel(s.prismaColumn)} />
                    <StatusBadge
                      status={prismaS.complete ? 'include' : 'needs_review'}
                      label={prismaS.complete ? 'PRISMA-S OK' : `Missing ${prismaS.missingFields.length}`}
                    />
                  </div>
                );
              },
            },
          ]}
        />
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Import Batches ({batches.length})</h3>
        <DataTable
          caption="Imported bibliographic batches"
          rows={batches}
          getRowKey={(b) => b.id}
          emptyMessage="No files imported yet."
          columns={[
            {
              id: 'fileName',
              header: 'File',
              render: (b) => (
                <div className="flex flex-col">
                  <span className="font-medium text-xs">{b.fileName}</span>
                  <span className="font-mono text-xs text-[var(--text-secondary)]">
                    SHA-256: {b.fileSha256.slice(0, 12)}…
                  </span>
                </div>
              ),
            },
            {
              id: 'format',
              header: 'Format',
              render: (b) => <span className="text-xs">{formatEnumLabel(b.format)}</span>,
            },
            {
              id: 'rowsInFile',
              header: 'Rows in File',
              render: (b) => <span className="font-mono text-xs">{b.rowsInFile}</span>,
            },
            {
              id: 'rowsInserted',
              header: 'Inserted (Canonical)',
              render: (b) => <span className="font-mono text-xs font-semibold">{b.rowsInserted}</span>,
            },
            {
              id: 'dups',
              header: 'Duplicates (In-File / Existing)',
              render: (b) => <span className="font-mono text-xs">{b.rowsDupWithinFile} / {b.rowsDupExisting}</span>,
            },
            {
              id: 'removed',
              header: 'Invalid / Auto-Removed',
              render: (b) => <span className="font-mono text-xs">{b.rowsInvalid} / {b.automationRemovedCount}</span>,
            },
          ]}
        />
      </div>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Add PRISMA-S Search Entry"
      >
        <SearchEntryForm
          busy={busy}
          onCreateSearch={async (input) => {
            const ok = await onCreateSearch(input);
            if (ok) setDrawerOpen(false);
            return ok;
          }}
        />
      </Drawer>
    </div>
  );
}
