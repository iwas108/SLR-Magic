'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getBundleProgressSteps,
  isBundleProgressActive,
  type BundleOperationKind,
} from '@/domain/reporting/bundle-progress';
import type { ReplicationManifest } from '@/domain/reporting/types';
import { toast } from '@/ui/components/Sonner';
import {
  extractFileNameFromDisposition,
  fetchBundleProgressOnce,
  generateBundleJobId,
  readZipResponseBlob,
  type ReplicationBundleCompletedSummary,
  type ReplicationBundleUiProgress,
} from './replication-bundle-client';
import { triggerBlobDownload } from './reporting-downloads';

export type { ReplicationBundleCompletedSummary, ReplicationBundleUiProgress };

export function useReplicationBundleDownload(
  activeProjectId: string | null,
  protocolVersionId: string | null
) {
  const [manifest, setManifest] = useState<ReplicationManifest | null>(null);
  const [bundleProgress, setBundleProgress] = useState<ReplicationBundleUiProgress | null>(null);
  const [bundleError, setBundleError] = useState<string | null>(null);
  const [lastCompletedSummary, setLastCompletedSummary] =
    useState<ReplicationBundleCompletedSummary | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const bytesReceivedRef = useRef(0);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const cancelBundleOperation = useCallback(() => {
    stopPolling();
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setBundleProgress(null);
  }, [stopPolling]);

  useEffect(() => {
    cancelBundleOperation();
    setManifest(null);
    setBundleError(null);
    setLastCompletedSummary(null);
  }, [activeProjectId, protocolVersionId, cancelBundleOperation]);

  useEffect(() => () => cancelBundleOperation(), [cancelBundleOperation]);

  const startPolling = useCallback(
    (projectId: string, jobId: string, kind: BundleOperationKind, startedAtMs: number, signal: AbortSignal) => {
      stopPolling();
      bytesReceivedRef.current = 0;
      const steps = getBundleProgressSteps(kind);
      setBundleProgress({
        jobId, projectId, kind, phase: 'STARTING', stepIndex: 0, totalSteps: steps.length, percent: 0,
        stepLabel: kind === 'zip' ? 'Starting replication bundle build...' : 'Starting manifest compilation...',
        currentFile: null, detail: null, filesCompleted: 0, bytesCompressed: 0, error: null,
        startedAtMs, updatedAtMs: startedAtMs, elapsedMs: 0, bytesReceived: 0,
      });

      let inflight = false;
      pollTimerRef.current = window.setInterval(() => {
        if (signal.aborted || inflight) return;
        inflight = true;
        void fetchBundleProgressOnce(projectId, jobId, signal)
          .then((data) => {
            if (!data?.progress || signal.aborted) return;
            const next = data.progress;
            const bytesReceived = bytesReceivedRef.current;
            setBundleProgress((prev) => {
              if (
                prev &&
                prev.phase === next.phase &&
                prev.stepIndex === next.stepIndex &&
                prev.percent === next.percent &&
                prev.stepLabel === next.stepLabel &&
                prev.currentFile === next.currentFile &&
                prev.detail === next.detail &&
                prev.filesCompleted === next.filesCompleted &&
                prev.bytesCompressed === next.bytesCompressed &&
                prev.error === next.error &&
                prev.updatedAtMs === next.updatedAtMs &&
                prev.bytesReceived === bytesReceived
              ) {
                return prev;
              }
              return {
                ...next,
                elapsedMs: Date.now() - startedAtMs,
                bytesReceived,
              };
            });
          })
          .finally(() => { inflight = false; });
      }, 500);
    },
    [stopPolling]
  );

  const downloadManifest = useCallback(async (): Promise<ReplicationManifest | null> => {
    if (!activeProjectId || (bundleProgress && isBundleProgressActive(bundleProgress.phase))) return null;
    if (manifest) {
      triggerBlobDownload('replication_manifest.json', JSON.stringify(manifest, null, 2), 'application/json');
      return manifest;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    const jobId = generateBundleJobId();
    const startedAtMs = Date.now();
    setBundleError(null);
    setLastCompletedSummary(null);
    startPolling(activeProjectId, jobId, 'manifest', startedAtMs, controller.signal);

    try {
      const params = new URLSearchParams({ manifestOnly: '1', jobId });
      if (protocolVersionId) params.set('protocolVersionId', protocolVersionId);
      const res = await fetch(`/api/projects/${activeProjectId}/reports/bundle?${params.toString()}`, { signal: controller.signal });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Failed to load replication manifest');
      }
      const data = (await res.json()) as { manifest: ReplicationManifest };
      const jsonText = JSON.stringify(data.manifest, null, 2);
      stopPolling();
      abortRef.current = null;
      setBundleProgress(null);
      setManifest(data.manifest);
      setLastCompletedSummary({
        kind: 'manifest', fileName: 'replication_manifest.json',
        fileCount: data.manifest.files.length, sizeBytes: jsonText.length, durationMs: Date.now() - startedAtMs,
      });
      triggerBlobDownload('replication_manifest.json', jsonText, 'application/json');
      return data.manifest;
    } catch (e) {
      stopPolling();
      abortRef.current = null;
      setBundleProgress(null);
      if (controller.signal.aborted || (e as { name?: string })?.name === 'AbortError') {
        toast.info('Manifest compilation cancelled.');
        return null;
      }
      const finalPayload = await fetchBundleProgressOnce(activeProjectId, jobId);
      const msg = finalPayload?.progress?.error || (e instanceof Error ? e.message : 'Error loading replication manifest');
      setBundleError(msg);
      toast.error(msg);
      return null;
    }
  }, [activeProjectId, protocolVersionId, manifest, bundleProgress, startPolling, stopPolling]);

  const downloadBundleZip = useCallback(async (): Promise<void> => {
    if (!activeProjectId || (bundleProgress && isBundleProgressActive(bundleProgress.phase))) return;
    const controller = new AbortController();
    abortRef.current = controller;
    const jobId = generateBundleJobId();
    const startedAtMs = Date.now();
    setBundleError(null);
    setLastCompletedSummary(null);
    startPolling(activeProjectId, jobId, 'zip', startedAtMs, controller.signal);

    try {
      const params = new URLSearchParams({ jobId });
      if (protocolVersionId) params.set('protocolVersionId', protocolVersionId);
      const res = await fetch(`/api/projects/${activeProjectId}/reports/bundle/zip?${params.toString()}`, { signal: controller.signal });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Failed to generate replication bundle ZIP');
      }
      const fallbackName = `slr_replication_bundle_${new Date().toISOString().slice(0, 10)}.zip`;
      const fileName = extractFileNameFromDisposition(res.headers.get('Content-Disposition'), fallbackName);
      const { blob, totalBytes } = await readZipResponseBlob(res, (bytes) => {
        bytesReceivedRef.current = bytes;
        setBundleProgress((prev) => (prev ? { ...prev, bytesReceived: bytes } : prev));
      });
      const finalPayload = await fetchBundleProgressOnce(activeProjectId, jobId);
      if (finalPayload?.manifest) setManifest((prev) => prev ?? finalPayload.manifest ?? null);
      const fileCount = finalPayload?.manifest?.files.length ?? finalPayload?.progress?.filesCompleted ?? 0;

      stopPolling();
      abortRef.current = null;
      setBundleProgress(null);
      setLastCompletedSummary({ kind: 'zip', fileName, fileCount, sizeBytes: totalBytes, durationMs: Date.now() - startedAtMs });
      triggerBlobDownload(fileName, blob, 'application/zip');
    } catch (e) {
      stopPolling();
      abortRef.current = null;
      setBundleProgress(null);
      if (controller.signal.aborted || (e as { name?: string })?.name === 'AbortError') {
        toast.info('Replication bundle download cancelled.');
        return;
      }
      const finalPayload = await fetchBundleProgressOnce(activeProjectId, jobId);
      const msg = finalPayload?.progress?.error || (e instanceof Error ? e.message : 'Error downloading replication bundle ZIP');
      setBundleError(msg);
      toast.error(msg);
    }
  }, [activeProjectId, protocolVersionId, bundleProgress, startPolling, stopPolling]);

  return {
    manifest,
    bundleBusy: Boolean(bundleProgress && isBundleProgressActive(bundleProgress.phase)),
    bundleProgress,
    bundleError,
    lastCompletedSummary,
    resetManifest: useCallback(() => setManifest(null), []),
    dismissBundleError: useCallback(() => setBundleError(null), []),
    downloadManifest,
    downloadBundleZip,
    cancelBundleOperation,
  };
}
