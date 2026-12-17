'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { FolderSync, Info, RefreshCw } from 'lucide-react';
import { Drawer } from '@/ui/primitives/Drawer';
import { Button } from '@/ui/components/Button';
import { toast } from '@/ui/components/Sonner';
import { pollGeminiRequest } from '@/ui/screens/screening/poll-request';
import {
  groupScannedFolderResults,
  GROUP_LABELS,
  type ScannedFileItem,
} from '@/domain/fulltext/folder-grouping';
import type { BulkFolderMatchSummaryUiDto } from '@/ui/types';
import { FullTextImportGroupCard } from './FullTextImportGroupCard';
import {
  FullTextImportOutcomeCard,
  type AcceptOutcome,
} from './FullTextImportOutcomeCard';

export interface FullTextImportDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly projectId: string | null;
  readonly onAttached?: () => void;
  readonly onNavigateToProgress?: () => void;
}

export function FullTextImportDrawer({
  open,
  onClose,
  projectId,
  onAttached,
  onNavigateToProgress,
}: FullTextImportDrawerProps): React.ReactElement {
  const [scanning, setScanning] = useState(false);
  const [summary, setSummary] = useState<BulkFolderMatchSummaryUiDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [outcome, setOutcome] = useState<AcceptOutcome | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    recordIdMatches: true, doiMatches: true, titleMatches: false,
    secondFiles: false, unmatched: false, failedChecks: true,
  });

  const scanFolder = useCallback(async (keepOutcome = false) => {
    if (!projectId) return;
    setScanning(true);
    setError(null);
    if (!keepOutcome) {
      setOutcome(null);
    }
    try {
      const res = await fetch(`/api/projects/${projectId}/fulltexts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'bulk_match_folder', folderPath: 'pdf_library', previewOnly: true, async: true }),
      });
      let data: { error?: string; summary?: BulkFolderMatchSummaryUiDto };
      if (res.status === 202) {
        const acc = (await res.json()) as { requestId: string };
        const poll = await pollGeminiRequest<{ summary?: BulkFolderMatchSummaryUiDto }>(acc.requestId);
        if (!poll.ok) throw new Error(poll.error ?? 'Failed to scan pdf_library folder.');
        data = poll.result ?? {};
      } else {
        data = (await res.json()) as typeof data;
      }
      if (!data.summary) throw new Error(data.error ?? 'Failed to scan pdf_library folder.');
      setSummary(data.summary);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      toast.error(msg);
    } finally {
      setScanning(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (open) void scanFolder();
    else { setOutcome(null); setError(null); }
  }, [open, scanFolder]);

  const toggleGroup = (key: string) => setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));

  const handleAcceptItems = async (
    items: ReadonlyArray<ScannedFileItem>,
    methodFilter?: 'ALL' | 'DOI' | 'TITLE_SIMILARITY'
  ): Promise<void> => {
    if (!projectId || items.length === 0) return;
    setAccepting(true);
    setError(null);
    try {
      const proposals = items
        .filter((it) => it.recordId)
        .map((it) => ({
          fileName: it.fileName,
          recordId: it.recordId!,
          matchedBy: it.matchedBy ?? 'RECORD_ID_FILENAME',
        }));

      const res = await fetch(`/api/projects/${projectId}/fulltexts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'accept_proposals',
          folderPath: summary?.folderPath ?? 'pdf_library',
          methodFilter,
          proposals,
          async: true,
        }),
      });
      let data: {
        error?: string;
        acceptedCount?: number;
        duplicateCount?: number;
        failedChecksCount?: number;
        failedChecks?: ReadonlyArray<{ fileName: string; recordId: string; reason: string }>;
      };
      if (res.status === 202) {
        const acc = (await res.json()) as { requestId: string };
        const poll = await pollGeminiRequest<typeof data>(acc.requestId);
        if (!poll.ok) throw new Error(poll.error ?? 'Failed to attach matched files.');
        data = poll.result ?? {};
      } else {
        data = (await res.json()) as typeof data;
      }
      if (!res.ok && res.status !== 202) {
        throw new Error(data.error ?? 'Failed to attach matched files.');
      }
      const outcomeData: AcceptOutcome = {
        acceptedCount: data.acceptedCount ?? 0,
        duplicateCount: data.duplicateCount ?? 0,
        failedChecksCount: data.failedChecksCount ?? 0,
        failedChecks: data.failedChecks,
      };
      setOutcome(outcomeData);
      toast.success(`Attached ${outcomeData.acceptedCount} full-text report(s).`);
      onAttached?.();
      void scanFolder(true);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      toast.error(msg);
    } finally {
      setAccepting(false);
    }
  };

  const grouped = groupScannedFolderResults(summary ?? {});

  return (
    <Drawer open={open} title="Import from pdf_library" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="border border-[var(--border-default)] rounded p-3 bg-[var(--bg-subtle)] text-xs flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <FolderSync className="h-4 w-4" />
              <span>Folder: <code className="font-mono bg-[var(--bg-surface)] px-1 py-0.5 rounded">pdf_library/</code> (read-only)</span>
            </div>
            <Button
              size="sm"
              variant="ghost"
              disabled={scanning || accepting}
              onClick={() => void scanFolder()}
              className="h-6 text-xs gap-1"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
              Rescan
            </Button>
          </div>
          <div className="text-[var(--text-secondary)] flex items-start gap-1.5">
            <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>Put PDFs named <code className="font-mono">&lt;record_id&gt;.pdf</code> directly in this folder.</span>
          </div>
        </div>

        {scanning && (
          <div className="text-xs text-[var(--text-secondary)] py-2 flex items-center gap-2">
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            Scanning pdf_library/…
          </div>
        )}

        {error && (
          <div className="text-xs text-[var(--status-error-text)] p-2 rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)]/20">
            {error}
          </div>
        )}

        {outcome && (
          <FullTextImportOutcomeCard
            outcome={outcome}
            onClose={onClose}
            onNavigateToProgress={onNavigateToProgress}
            onRescan={() => void scanFolder()}
          />
        )}

        {!outcome && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] pb-3">
            <Button
              size="sm"
              data-testid="attach-record-id-matches-btn"
              disabled={accepting || scanning || grouped.recordIdMatches.length === 0}
              onClick={() => void handleAcceptItems(grouped.recordIdMatches)}
              className="text-xs h-8 font-semibold gap-1.5"
            >
              <span>{accepting ? 'Attaching…' : `Attach ${grouped.recordIdMatches.length} record-ID match${grouped.recordIdMatches.length === 1 ? '' : 'es'}`}</span>
            </Button>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                data-testid="attach-doi-matches-btn"
                disabled={accepting || scanning || grouped.doiMatches.length === 0}
                onClick={() => void handleAcceptItems(grouped.doiMatches, 'DOI')}
                className="text-xs h-8"
              >
                Attach All DOI Matches ({grouped.doiMatches.length})
              </Button>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          {([
            {
              key: 'recordIdMatches' as const,
              accent: 'bg-[var(--status-include-bg)] text-[var(--status-include-text)] font-semibold',
              action: () => void handleAcceptItems(grouped.recordIdMatches),
              label: `Attach ${grouped.recordIdMatches.length}`,
            },
            {
              key: 'doiMatches' as const,
              accent: 'bg-[var(--accent-primary)]/10 text-[var(--accent-primary)] font-semibold',
              action: () => void handleAcceptItems(grouped.doiMatches, 'DOI'),
              label: `Attach DOI (${grouped.doiMatches.length})`,
            },
            {
              key: 'titleMatches' as const,
              accent: 'bg-[var(--status-review-bg)] text-[var(--status-review-text)]',
              action: () => void handleAcceptItems(grouped.titleMatches, 'TITLE_SIMILARITY'),
              label: `Attach Title (${grouped.titleMatches.length})`,
            },
            { key: 'secondFiles' as const, accent: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]' },
            { key: 'unmatched' as const, accent: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]' },
            { key: 'failedChecks' as const, accent: 'bg-[var(--status-error-bg)] text-[var(--status-error-text)]' },
          ] as const).map((cfg) => (
            <FullTextImportGroupCard
              key={cfg.key}
              groupKey={cfg.key}
              title={GROUP_LABELS[cfg.key]}
              items={grouped[cfg.key]}
              isExpanded={Boolean(expanded[cfg.key])}
              onToggle={() => toggleGroup(cfg.key)}
              accentClass={cfg.accent}
              onAttachGroup={'action' in cfg ? cfg.action : undefined}
              attachLabel={'label' in cfg ? cfg.label : undefined}
              accepting={accepting}
              hasOutcome={Boolean(outcome)}
              onAcceptSingleItem={(it) => void handleAcceptItems([it])}
            />
          ))}
        </div>
      </div>
    </Drawer>
  );
}
