'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@/ui/components/Sonner';
import type { PdfishImportProgress } from './PdfishImportProgressCard';
import { importPdfishRecords, previewPdfishCandidates, testPdfishConnection } from './pdfishApi';
import type { PdfishCandidateItemUiDto, PdfishConfigUiDto, PdfishImportSummaryUiDto } from '@/ui/types';

export function usePdfishImport(
  open: boolean,
  projectId: string | null,
  onAttached?: () => void,
) {
  const [config, setConfig] = useState<PdfishConfigUiDto | null>(null);
  const [summary, setSummary] = useState<PdfishImportSummaryUiDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<PdfishImportProgress | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const fetchPreview = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await previewPdfishCandidates(projectId);
      if (!data.summary) throw new Error(data.error ?? 'Failed to query PDFish service.');
      setConfig(data.config ?? (data.baseUrl ? { enabled: true, baseUrl: data.baseUrl } : null));
      setSummary(data.summary);
      setSelectedIds(new Set(data.summary.readyToAttach.map((r: PdfishCandidateItemUiDto) => r.recordId)));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (open) {
      void fetchPreview();
    } else {
      setSummary(null);
      setError(null);
      setTestResult(null);
      setImportProgress(null);
    }
  }, [open, fetchPreview]);

  const handleTestConnection = async (): Promise<void> => {
    if (!projectId) return;
    setTesting(true);
    setTestResult(null);
    try {
      setTestResult(await testPdfishConnection(projectId, config?.baseUrl));
    } catch (e) {
      setTestResult({ ok: false, message: e instanceof Error ? e.message : 'Connection test failed' });
    } finally {
      setTesting(false);
    }
  };

  const handleToggleSelectAll = () => {
    if (!summary) return;
    setSelectedIds(
      selectedIds.size === summary.readyToAttach.length
        ? new Set()
        : new Set(summary.readyToAttach.map((r: PdfishCandidateItemUiDto) => r.recordId)),
    );
  };

  const handleToggleRecord = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleStartImport = async (): Promise<void> => {
    if (!projectId || selectedIds.size === 0) return;
    setImporting(true);
    setError(null);
    const targetIds = Array.from(selectedIds);
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setImportProgress({ done: 0, total: targetIds.length, attached: 0, errors: [] });
    try {
      const { attachedCount, errors } = await importPdfishRecords({
        projectId,
        recordIds: targetIds,
        baseUrl: config?.baseUrl,
        signal: controller.signal,
        onProgress: setImportProgress,
      });
      setImportProgress({ done: targetIds.length, total: targetIds.length, attached: attachedCount, errors });
      toast.success(`PDFish import finished: ${attachedCount} file(s) attached and double-checked.`);
      onAttached?.();
      void fetchPreview();
    } catch (e) {
      if (controller.signal.aborted) {
        toast.info('Import cancelled by researcher.');
      } else {
        const msg = e instanceof Error ? e.message : 'Import failed';
        setError(msg);
        toast.error(msg);
      }
    } finally {
      setImporting(false);
      abortControllerRef.current = null;
    }
  };

  return {
    config, summary, loading, testing, testResult, error,
    selectedIds, importing, importProgress,
    fetchPreview,
    handleTestConnection,
    handleToggleSelectAll,
    handleToggleRecord,
    handleStartImport,
    handleCancelImport: () => abortControllerRef.current?.abort(),
  };
}
