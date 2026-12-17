'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@/ui/components/Sonner';
import { buildExplorerUrl, triggerBlobDownload } from './reporting-downloads';

export type ExplorerExportPhase = 'IDLE' | 'BUILDING' | 'DOWNLOADING';

export interface ExplorerExportActiveState {
  readonly phase: 'BUILDING' | 'DOWNLOADING';
  readonly variant: 'light' | 'full';
  readonly includeHumanNotes: boolean;
  readonly startedAtMs: number;
  readonly bytesReceived: number;
  readonly totalBytes: number | null;
}

export interface ExplorerExportCompletedSummary {
  readonly fileName: string;
  readonly sizeBytes: number;
  readonly durationMs: number;
  readonly variant: 'light' | 'full';
}

export function useExplorerHtmlExport(
  activeProjectId: string | null,
  protocolVersionId: string | null
) {
  const [exportState, setExportState] = useState<ExplorerExportActiveState | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastCompleted, setLastCompleted] = useState<ExplorerExportCompletedSummary | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const cancelExplorerExport = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setExportState(null);
  }, []);

  useEffect(() => {
    cancelExplorerExport();
    setExportError(null);
    setLastCompleted(null);
  }, [activeProjectId, protocolVersionId, cancelExplorerExport]);

  useEffect(() => () => cancelExplorerExport(), [cancelExplorerExport]);

  const dismissExplorerExportError = useCallback(() => setExportError(null), []);

  const downloadReviewExplorer = useCallback(
    async (variant: 'light' | 'full', includeHumanNotes: boolean): Promise<void> => {
      if (!activeProjectId || abortRef.current) return;
      const controller = new AbortController();
      abortRef.current = controller;
      const startedAtMs = Date.now();
      setExportError(null);
      setExportState({
        phase: 'BUILDING',
        variant,
        includeHumanNotes,
        startedAtMs,
        bytesReceived: 0,
        totalBytes: null,
      });
      toast.info(`Building Read-Only SLR Workbench HTML (${variant})...`, {
        id: 'explorer-html-export-toast',
      });

      try {
        const url = buildExplorerUrl(activeProjectId, protocolVersionId, variant, includeHumanNotes, false);
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errBody.error ?? `Failed to export ${variant} Review Explorer HTML`);
        }

        const cd = res.headers.get('content-disposition') ?? '';
        const match = cd.match(/filename="?([^";]+)"?/i);
        const fileName = match?.[1] ?? `review-explorer-${variant}.html`;
        const lenHeader = Number(res.headers.get('content-length') ?? 0);
        const totalBytes = Number.isFinite(lenHeader) && lenHeader > 0 ? lenHeader : null;

        setExportState({
          phase: 'DOWNLOADING',
          variant,
          includeHumanNotes,
          startedAtMs,
          bytesReceived: 0,
          totalBytes,
        });

        let blob: Blob;
        if (res.body) {
          const reader = res.body.getReader();
          const chunks: BlobPart[] = [];
          let bytesReceived = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
              chunks.push(value.slice());
              bytesReceived += value.byteLength;
              setExportState((prev) => (prev ? { ...prev, phase: 'DOWNLOADING', bytesReceived, totalBytes } : prev));
            }
          }
          blob = new Blob(chunks, { type: 'text/html; charset=utf-8' });
        } else {
          blob = await res.blob();
        }

        if (controller.signal.aborted) return;
        abortRef.current = null;
        setExportState(null);
        setLastCompleted({
          fileName,
          sizeBytes: blob.size,
          durationMs: Date.now() - startedAtMs,
          variant,
        });
        triggerBlobDownload(fileName, blob, 'text/html; charset=utf-8');
      } catch (e) {
        abortRef.current = null;
        setExportState(null);
        if (controller.signal.aborted || (e as { name?: string })?.name === 'AbortError') {
          toast.info('Review Explorer HTML export cancelled.', { id: 'explorer-html-export-toast' });
          return;
        }
        const msg = e instanceof Error ? e.message : 'Failed to export Review Explorer HTML';
        setExportError(msg);
        toast.error(msg, { id: 'explorer-html-export-toast' });
      }
    },
    [activeProjectId, protocolVersionId]
  );

  return {
    explorerExportBusy: Boolean(exportState),
    explorerExportState: exportState,
    explorerExportError: exportError,
    lastExplorerCompleted: lastCompleted,
    downloadReviewExplorer,
    cancelExplorerExport,
    dismissExplorerExportError,
  };
}
