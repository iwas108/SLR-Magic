'use client';

import { useCallback, useEffect, useState } from 'react';
import type { RetrievalProgressReport } from '@/domain/fulltext/retrieval-progress';
import { toast } from '@/ui/components/Sonner';
import type { PdfishConfigUiDto, PdfishQueuePushResultUiDto } from '@/ui/types';
import {
  fetchRetrievalProgressData,
  pushQueueToPdfish,
  rescanRecordFolder,
  runBulkUnpaywallPass,
  type BulkUnpaywallSummaryState,
} from './retrievalProgressApi';

export type { BulkUnpaywallSummaryState } from './retrievalProgressApi';

export function useRetrievalProgress(projectId: string | null) {
  const [report, setReport] = useState<RetrievalProgressReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unpaywallRunning, setUnpaywallRunning] = useState(false);
  const [unpaywallSummary, setUnpaywallSummary] = useState<BulkUnpaywallSummaryState | null>(null);
  const [rescanRunningId, setRescanRunningId] = useState<string | null>(null);
  const [unpaywallConfig, setUnpaywallConfig] = useState({ enabled: false, contactEmail: '' });
  const [pdfishConfig, setPdfishConfig] = useState<PdfishConfigUiDto>({ enabled: false, baseUrl: 'http://localhost:5000' });
  const [pushingToPdfish, setPushingToPdfish] = useState(false);
  const [pushResult, setPushResult] = useState<PdfishQueuePushResultUiDto | null>(null);

  const fetchProgress = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchRetrievalProgressData(projectId);
      setReport(data.report);
      if (data.unpaywallConfig) setUnpaywallConfig(data.unpaywallConfig);
      if (data.pdfishConfig) setPdfishConfig(data.pdfishConfig);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to fetch retrieval progress';
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void fetchProgress();
  }, [fetchProgress]);

  const handleExportPdfishQueue = useCallback(() => {
    if (!projectId) return;
    const a = document.createElement('a');
    a.href = `/api/projects/${projectId}/fulltexts?export=retrieval_queue`;
    a.download = `retrieval_queue_${projectId}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast.success('Exporting PDFish retrieval queue (CSV)...');
  }, [projectId]);

  const handlePushToPdfish = useCallback(async (
    uniqueFolderId: string,
    syncMode: 'replace_sought' | 'merge',
  ) => {
    if (!projectId) return;
    setPushingToPdfish(true);
    try {
      const result = await pushQueueToPdfish(projectId, uniqueFolderId, syncMode);
      setPushResult(result);
      toast.success(`Sent ${result.exportedCount} record(s) to PDFish (${result.batchId}).`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to send queue to PDFish');
    } finally {
      setPushingToPdfish(false);
    }
  }, [projectId]);

  const handleRescanRecord = useCallback(async (recordId: string, folderPath?: string) => {
    if (!projectId) return;
    setRescanRunningId(recordId);
    try {
      const data = await rescanRecordFolder(projectId, recordId, folderPath);
      if (data.found) {
        toast.success(data.message || 'File found and linked!');
        await fetchProgress();
      } else {
        toast.info(data.message || 'No matching file found.');
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Rescan failed');
    } finally {
      setRescanRunningId(null);
    }
  }, [projectId, fetchProgress]);

  const handleBulkUnpaywall = useCallback(async () => {
    if (!projectId) return;
    setUnpaywallRunning(true);
    setUnpaywallSummary(null);
    try {
      const summaryState = await runBulkUnpaywallPass(projectId);
      setUnpaywallSummary(summaryState);
      const toastMsg = summaryState.message
        ? `Unpaywall pass completed: ${summaryState.foundAndAttached} attached, ${summaryState.errors} errors (${summaryState.message})`
        : `Unpaywall pass completed: ${summaryState.foundAndAttached} attached, ${summaryState.oaLandingOnly} landing only, ${summaryState.closed} closed, ${summaryState.errors} errors`;
      toast.success(toastMsg);
      await fetchProgress();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Batch Unpaywall failed');
    } finally {
      setUnpaywallRunning(false);
    }
  }, [projectId, fetchProgress]);

  return {
    report, loading, error,
    unpaywallRunning, unpaywallSummary, unpaywallConfig,
    pdfishConfig, pushingToPdfish, pushResult, rescanRunningId,
    refresh: fetchProgress,
    handleExportPdfishQueue,
    handlePushToPdfish,
    handleRescanRecord,
    handleBulkUnpaywall,
  };
}
