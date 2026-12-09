'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { broadcastSync, subscribeSyncChannel } from '@/lib/sync-utils';
import type {
  PdfishClassificationResult,
  PdfishConnectionTestOutcome,
  PdfishQueuePushOutcome,
  PdfishQueueSyncMode,
  PdfishScope,
} from '@/lib/pdfish/pdfish-grouping';

export interface PdfishConfigState {
  readonly enabled: boolean;
  readonly baseUrl: string;
  readonly batchId: string;
  readonly defaultFolderId: string;
}

export interface PdfishPushSummary {
  readonly batchId?: string;
  readonly uniqueFolderId?: string;
  readonly batchUrl?: string;
  readonly exportableCount: number;
  readonly missingDoiPendingCount: number;
  readonly summary?: PdfishQueuePushOutcome['summary'];
}

export interface PdfishQueryState {
  readonly baseUrl: string;
  readonly batchId: string;
  readonly scope: PdfishScope;
  readonly totalScoped: number;
  readonly summary: PdfishClassificationResult;
}

export interface PdfishImportProgress {
  readonly current: number;
  readonly total: number;
  readonly importedCount: number;
  readonly skippedCount: number;
  readonly errorCount: number;
  readonly errors: ReadonlyArray<{ paperId: string; reason: string }>;
  readonly lastPaperId?: string;
}

export function usePdfish(params: {
  readonly projectId: string;
  readonly onToast?: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
  readonly onImported?: () => void;
}) {
  const { projectId, onToast, onImported } = params;

  const [config, setConfig] = useState<PdfishConfigState>({
    enabled: true,
    baseUrl: 'http://localhost:5000',
    batchId: '',
    defaultFolderId: 'slr_queue',
  });
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [scope, setScope] = useState<PdfishScope>('stage1_included');
  const [syncMode, setSyncMode] = useState<PdfishQueueSyncMode>('replace_sought');
  const [folderId, setFolderId] = useState('slr_queue');

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<PdfishConnectionTestOutcome | null>(null);

  const [pushing, setPushing] = useState(false);
  const [pushResult, setPushResult] = useState<PdfishPushSummary | null>(null);

  const [querying, setQuerying] = useState(false);
  const [queryResult, setQueryResult] = useState<PdfishQueryState | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<PdfishImportProgress | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const currentProjectIdRef = useRef(projectId);
  currentProjectIdRef.current = projectId;

  const loadConfig = useCallback(async () => {
    const targetProjectId = currentProjectIdRef.current;
    if (!targetProjectId) return;
    setLoadingConfig(true);
    try {
      const res = await fetch(`/api/pdfish/config?projectId=${encodeURIComponent(targetProjectId)}`);
      const data = await res.json();
      if (res.ok && data.success) {
        const next: PdfishConfigState = {
          enabled: Boolean(data.enabled),
          baseUrl: data.baseUrl || 'http://localhost:5000',
          batchId: data.batchId || '',
          defaultFolderId: data.defaultFolderId || 'slr_queue',
        };
        setConfig(next);
        setFolderId((prev) => (prev === 'slr_queue' || !prev.trim() ? next.defaultFolderId : prev));
      }
    } catch {
      // Keep existing state on transient error
    } finally {
      setLoadingConfig(false);
    }
  }, []);

  const loadConfigRef = useRef(loadConfig);
  loadConfigRef.current = loadConfig;

  useEffect(() => {
    setFolderId('slr_queue');
    setPushResult(null);
    setQueryResult(null);
    setTestResult(null);
    loadConfig();
  }, [projectId, loadConfig]);

  useEffect(() => {
    const unsubscribe = subscribeSyncChannel((syncType) => {
      if (syncType === 'SYNC_PROJECTS') {
        loadConfigRef.current();
      }
    });
    return unsubscribe;
  }, []);

  const downloadCsvUrl = useMemo(() => {
    if (!projectId) return '#';
    return `/api/pdfish/export-csv?projectId=${encodeURIComponent(projectId)}&scope=${encodeURIComponent(scope)}`;
  }, [projectId, scope]);

  const testConnection = useCallback(async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/pdfish/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: config.baseUrl }),
      });
      const data = (await res.json()) as PdfishConnectionTestOutcome;
      setTestResult(data);
      if (data.ok) onToast?.(data.message, 'success');
      else onToast?.(data.message, 'warning');
      return data;
    } catch (err) {
      const outcome: PdfishConnectionTestOutcome = {
        ok: false,
        message: err instanceof Error ? err.message : 'Connection test failed',
      };
      setTestResult(outcome);
      onToast?.(outcome.message, 'error');
      return outcome;
    } finally {
      setTesting(false);
    }
  }, [config.baseUrl, onToast]);

  const pushQueue = useCallback(async () => {
    if (!projectId) return;
    setPushing(true);
    setPushResult(null);
    try {
      const res = await fetch('/api/pdfish/push-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          uniqueFolderId: folderId,
          syncMode,
          scope,
          baseUrl: config.baseUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onToast?.(data.error || 'Failed to push queue to PDFish', 'error');
        return;
      }
      setPushResult({
        batchId: data.batchId,
        uniqueFolderId: data.uniqueFolderId,
        batchUrl: data.batchUrl,
        exportableCount: data.exportableCount ?? 0,
        missingDoiPendingCount: data.missingDoiPendingCount ?? 0,
        summary: data.summary,
      });
      if (data.batchId) {
        setConfig((prev) => ({ ...prev, batchId: data.batchId }));
      }
      onToast?.(`Pushed ${data.exportableCount ?? 0} paper(s) to PDFish`, 'success');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to push queue to PDFish', 'error');
    } finally {
      setPushing(false);
    }
  }, [projectId, folderId, syncMode, scope, config.baseUrl, onToast]);

  const queryCandidates = useCallback(async () => {
    if (!projectId) return;
    setQuerying(true);
    try {
      const res = await fetch('/api/pdfish/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          batchId: config.batchId || null,
          baseUrl: config.baseUrl,
          scope,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        onToast?.(data.error || 'Failed to query PDFish', 'error');
        return;
      }
      setQueryResult({
        baseUrl: data.baseUrl,
        batchId: data.batchId || '',
        scope: data.scope,
        totalScoped: data.totalScoped ?? 0,
        summary: data.summary,
      });
      setIsDrawerOpen(true);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to query PDFish', 'error');
    } finally {
      setQuerying(false);
    }
  }, [projectId, config.batchId, config.baseUrl, scope, onToast]);

  const importFromPdfish = useCallback(
    async (paperIds: string[], overwrite: boolean = false) => {
      const targetProjectId = currentProjectIdRef.current;
      if (!targetProjectId || paperIds.length === 0 || importing) return;

      const controller = new AbortController();
      abortControllerRef.current = controller;
      setImporting(true);
      setImportProgress({
        current: 0,
        total: paperIds.length,
        importedCount: 0,
        skippedCount: 0,
        errorCount: 0,
        errors: [],
      });

      let finalImportedCount = 0;
      let finalErrors: Array<{ paperId: string; reason: string }> = [];

      try {
        const res = await fetch('/api/pdfish/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: targetProjectId,
            batchId: config.batchId || null,
            baseUrl: config.baseUrl,
            paperIds,
            overwrite,
          }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || `Import failed (HTTP ${res.status})`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              const evt = JSON.parse(line);
              if (evt.event === 'progress') {
                finalImportedCount = evt.importedCount ?? finalImportedCount;
                if (evt.status === 'error' && evt.error) {
                  finalErrors = [...finalErrors, { paperId: evt.paperId, reason: evt.error }];
                }
                setImportProgress({
                  current: evt.current ?? 0,
                  total: evt.total ?? paperIds.length,
                  importedCount: evt.importedCount ?? 0,
                  skippedCount: evt.skippedCount ?? 0,
                  errorCount: evt.errorCount ?? 0,
                  errors: finalErrors,
                  lastPaperId: evt.paperId,
                });
              } else if (evt.event === 'complete') {
                finalImportedCount = evt.importedCount ?? finalImportedCount;
                finalErrors = Array.isArray(evt.errors) ? evt.errors : finalErrors;
                setImportProgress((prev) => ({
                  current: prev?.total ?? paperIds.length,
                  total: prev?.total ?? paperIds.length,
                  importedCount: evt.importedCount ?? finalImportedCount,
                  skippedCount: evt.skippedCount ?? 0,
                  errorCount: evt.errorCount ?? finalErrors.length,
                  errors: finalErrors,
                }));
              }
            } catch {
              // Ignore malformed NDJSON fragment
            }
          }
        }

        if (finalImportedCount > 0) {
          broadcastSync('SYNC_PAPERS');
          broadcastSync('SYNC_PROJECTS');
          onImported?.();
          onToast?.(`Imported ${finalImportedCount} PDF(s) from PDFish.`, 'success');
          await queryCandidates();
        } else {
          onToast?.('PDFish import finished with 0 new files.', 'info');
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          onToast?.('PDFish import cancelled.', 'warning');
          if (finalImportedCount > 0) {
            broadcastSync('SYNC_PAPERS');
            broadcastSync('SYNC_PROJECTS');
            onImported?.();
          }
        } else {
          onToast?.(err instanceof Error ? err.message : 'PDFish import failed', 'error');
        }
      } finally {
        abortControllerRef.current = null;
        setImporting(false);
      }
    },
    [importing, config.batchId, config.baseUrl, onImported, onToast, queryCandidates]
  );

  const cancelImport = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  return {
    config,
    loadingConfig,
    loadConfig,
    scope,
    setScope,
    syncMode,
    setSyncMode,
    folderId,
    setFolderId,
    testing,
    testResult,
    testConnection,
    pushing,
    pushResult,
    pushQueue,
    downloadCsvUrl,
    querying,
    queryResult,
    isDrawerOpen,
    setIsDrawerOpen,
    queryCandidates,
    importing,
    importProgress,
    importFromPdfish,
    cancelImport,
  };
}
