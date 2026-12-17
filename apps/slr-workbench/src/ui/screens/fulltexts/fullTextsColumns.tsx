import React from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import type { FullTextQueueItemUiDto } from '@/ui/types';

export function createFullTextsColumns(params: {
  readonly onSelectRecord: (id: string) => void;
}): ColumnDef<FullTextQueueItemUiDto>[] {
  const { onSelectRecord } = params;

  return [
    {
      id: 'title',
      accessorKey: 'record.title',
      header: 'Title & DOI',
      minSize: 260,
      enableSorting: true,
      cell: ({ row }) => {
        const item = row.original;
        const shortId = item.record.id.slice(-8);
        const fileName = item.retrieval.activeFile?.fileName;
        return (
          <div className="flex flex-col gap-0.5 min-w-0 pr-2">
            <button
              type="button"
              title={item.record.title}
              onClick={() => onSelectRecord(item.record.id)}
              className="text-left font-medium text-xs text-primary truncate leading-tight hover:underline cursor-pointer block w-full"
            >
              {item.record.title}
            </button>
            <div className="flex items-center gap-1.5 font-mono text-[11px] text-muted truncate">
              <span data-identifier="true" className="font-semibold text-secondary" title={`Record ID: ${item.record.id}`}>
                #{shortId}
              </span>
              <span>·</span>
              <span data-identifier="true" className="truncate" title={item.record.doi ?? 'No DOI'}>
                {item.record.doi ?? 'No DOI'}
              </span>
              {fileName && (
                <>
                  <span>·</span>
                  <span data-identifier="true" className="text-secondary truncate max-w-[130px]" title={fileName}>
                    {fileName}
                  </span>
                </>
              )}
            </div>
          </div>
        );
      },
    },
    {
      id: 'year',
      accessorKey: 'record.year',
      header: 'Year',
      size: 55,
      minSize: 55,
      maxSize: 55,
      enableSorting: true,
      cell: ({ row }) => <span className="text-xs text-secondary">{row.original.record.year ?? '—'}</span>,
    },
    {
      id: 'retrievalStatus',
      header: 'Retrieval',
      size: 105,
      minSize: 95,
      maxSize: 115,
      enableSorting: true,
      cell: ({ row }) => {
        const dec = row.original.fileDecision?.action;
        if (dec === 'REJECT' || dec === 'REPLACE') return <StatusBadge status="exclude" label="Needs new PDF" />;
        const st = row.original.retrieval.status;
        const reason = row.original.retrieval.notRetrievedReason;
        const label = st === 'RETRIEVED' ? 'Found' : st === 'NOT_RETRIEVED' ? (reason ? `Not retrieved (${formatEnumLabel(reason)})` : 'Not retrieved') : 'Pending';
        const badgeStatus = st === 'RETRIEVED' ? 'include' : st === 'NOT_RETRIEVED' ? 'exclude' : 'needs_review';
        return <StatusBadge status={badgeStatus} label={label} />;
      },
    },
    {
      id: 'checkStatus',
      header: 'Status',
      size: 130,
      minSize: 120,
      maxSize: 150,
      enableSorting: true,
      cell: ({ row }) => {
        const item = row.original;
        if (item.retrieval.status !== 'RETRIEVED' || !item.retrieval.activeFile) return <span className="text-xs text-secondary">—</span>;
        if (item.fileDecision?.action === 'REJECT' || item.fileDecision?.action === 'REPLACE') return <StatusBadge status="exclude" label="Needs new PDF" />;
        if (item.fileDecision?.action === 'CONFIRM') return <StatusBadge status="include" label="Confirmed (OK)" />;
        const check = item.fileCheck;
        if (!check) return <StatusBadge status="needs_review" label="Needs check" />;
        if (check.status === 'OK') return <StatusBadge status="include" label="OK" />;
        let reasons: string[] = [];
        try { reasons = JSON.parse(check.reasonsJson); } catch { /* ignore */ }
        const reasonStr = reasons.join(', ');
        if (check.status === 'NEEDS_REVIEW') return <StatusBadge status="needs_review" label={reasonStr ? `Review (${reasonStr})` : 'Needs review'} />;
        return <StatusBadge status="exclude" label={reasonStr ? `Invalid (${reasonStr})` : 'Invalid'} />;
      },
    },
    {
      id: 'pages',
      header: 'Pages',
      size: 60,
      minSize: 60,
      maxSize: 60,
      enableSorting: true,
      cell: ({ row }) => (
        <span className="text-xs text-secondary">
          {row.original.retrieval.activeFile?.pageCount ?? row.original.extractedPageCount ?? row.original.retrieval.hygiene?.pageCount ?? '—'}
        </span>
      ),
    },
    {
      id: 'extractorVersion',
      header: 'Text',
      size: 95,
      minSize: 85,
      maxSize: 110,
      enableSorting: true,
      cell: ({ row }) => {
        const item = row.original;
        if (item.retrieval.status !== 'RETRIEVED' || !item.retrieval.activeFile) {
          return <span className="text-xs text-secondary">—</span>;
        }
        if (item.needsV2) {
          return <StatusBadge status="needs_review" label="Needs v2" />;
        }
        if (item.extractorVersion && item.extractorVersion >= 2) {
          return <StatusBadge status="include" label="v2" />;
        }
        if (item.extractorVersion === 1) {
          return <StatusBadge status="needs_review" label="v1" />;
        }
        return <StatusBadge status="exclude" label="No text" />;
      },
    },
    {
      id: 'textQuality',
      header: 'Hygiene',
      size: 105,
      minSize: 95,
      maxSize: 115,
      enableSorting: true,
      cell: ({ row }) => {
        if (row.original.retrieval.status !== 'RETRIEVED' || !row.original.retrieval.hygiene) {
          return <span className="text-xs text-secondary">—</span>;
        }
        const flags = row.original.retrieval.hygiene?.flags ?? [];
        if (flags.length === 0) {
          return <span className="inline-flex items-center text-xs text-status-include-fg font-medium">OK</span>;
        }
        const label = flags.map((f) => (f === 'SHORT_FULLTEXT' ? 'Short' : f === 'GARBLED_TEXT' ? 'Garbled' : f)).join(', ');
        return <StatusBadge status="needs_review" label={label} />;
      },
    },
  ];
}
