'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Prisma2020FlowMetrics, ReportExportCountsDto } from '@/domain/reporting/types';
import type { ReportsValidationSummary } from '@/domain/reporting/validation-summary';
import { toast } from '@/ui/components/Sonner';
import { exportSvgToPdf } from '@/ui/lib/client-pdf-export';
import { isReadOnlyEnvironment, safeStorageGet, workbenchDownload } from '@/ui/lib/workbench-mode';
import {
  fetchExplorerMeta as fetchExplorerMetaClient,
  triggerAnchorDownload,
  triggerBlobDownload,
} from './reporting-downloads';
import { useExplorerHtmlExport } from './useExplorerHtmlExport';
import { useReplicationBundleDownload } from './useReplicationBundleDownload';
import {
  fetchReportingExportCounts,
  fetchReportingPrisma,
  fetchReportingPrismaPdfBytes,
  fetchReportingProjects,
  fetchReportingValidationSummary,
  postVerificationPackExport,
} from './reportingWorkbenchApi';
import type {
  ProjectSummary,
  ReportingExportType,
  ReportingProtocolOption,
  ReportingWorkbenchState,
} from './reporting-workbench-types';

export type {
  ProjectSummary,
  ReportingExportType,
  ReportingProtocolOption,
  ReportingWorkbenchState,
};

export function useReportingWorkbench(): ReportingWorkbenchState {
  const [busy, setBusy] = useState(false);
  const [verificationPackBusy, setVerificationPackBusy] = useState(false);
  const [lastVerificationPackDir, setLastVerificationPackDir] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjects] = useState<readonly ProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [protocolVersionId, setProtocolVersionId] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<Prisma2020FlowMetrics | null>(null);
  const [svg, setSvg] = useState<string | null>(null);
  const [activeProtocolVersionId, setActiveProtocolVersionId] = useState<string | undefined>(undefined);
  const [activeProtocolSemver, setActiveProtocolSemver] = useState<string | undefined>(undefined);
  const [availableProtocols, setAvailableProtocols] = useState<ReadonlyArray<ReportingProtocolOption> | undefined>(undefined);
  const [validationSummary, setValidationSummary] = useState<ReportsValidationSummary | null>(null);
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [exportCounts, setExportCounts] = useState<ReportExportCountsDto | null>(null);
  const [exportCountsBusy, setExportCountsBusy] = useState(false);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const bundle = useReplicationBundleDownload(activeProjectId, protocolVersionId);
  const explorerExport = useExplorerHtmlExport(activeProjectId, protocolVersionId);

  const loadProjects = useCallback(async () => {
    try {
      const list = await fetchReportingProjects();
      setProjects(list);
      const savedId = safeStorageGet('slr.activeProjectId');
      const chosen = savedId && list.some((p) => p.id === savedId) ? savedId : (list[0]?.id ?? null);
      if (chosen && !activeProjectId) setActiveProjectId(chosen);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error loading projects');
    }
  }, [activeProjectId]);

  const loadReportingData = useCallback(async (projectId: string, pvId?: string | null) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    setBusy(true);
    setSummaryBusy(true);
    setExportCounts(null);
    setExportCountsBusy(true);
    setError(null);

    void fetchReportingValidationSummary(projectId, pvId ?? null, controller.signal)
      .then((summary) => { if (seq === requestSeqRef.current && summary !== undefined) setValidationSummary(summary); })
      .catch(() => { if (seq === requestSeqRef.current) setValidationSummary(null); })
      .finally(() => { if (seq === requestSeqRef.current) setSummaryBusy(false); });

    void fetchReportingExportCounts(projectId, pvId ?? null, controller.signal)
      .then((counts) => { if (seq === requestSeqRef.current && counts) setExportCounts(counts); })
      .catch(() => {})
      .finally(() => { if (seq === requestSeqRef.current) setExportCountsBusy(false); });

    try {
      const prismaData = await fetchReportingPrisma(projectId, pvId ?? null, controller.signal);
      if (seq !== requestSeqRef.current) return;
      setMetrics(prismaData.metrics);
      setSvg(prismaData.svg);
      setActiveProtocolVersionId(prismaData.activeProtocolVersionId);
      setActiveProtocolSemver(prismaData.activeProtocolSemver);
      setAvailableProtocols(prismaData.availableProtocols);
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') return;
      if (seq === requestSeqRef.current) setError(e instanceof Error ? e.message : 'Error loading reporting data');
    } finally {
      if (seq === requestSeqRef.current) setBusy(false);
    }
  }, []);

  useEffect(() => { void loadProjects(); }, [loadProjects]);
  useEffect(() => {
    if (activeProjectId) void loadReportingData(activeProjectId, protocolVersionId);
  }, [activeProjectId, protocolVersionId, loadReportingData]);

  const handleSelectProtocolVersion = useCallback(async (id: string) => {
    setProtocolVersionId(id);
    bundle.resetManifest();
  }, [bundle]);

  const handleSelectProject = useCallback(async (id: string) => {
    setActiveProjectId(id);
    bundle.resetManifest();
  }, [bundle]);

  const reload = useCallback(async () => {
    if (!activeProjectId) return;
    bundle.resetManifest();
    await loadReportingData(activeProjectId, protocolVersionId);
  }, [activeProjectId, protocolVersionId, loadReportingData, bundle]);

  const downloadFile = useCallback((fileName: string, content: string | Uint8Array, mimeType: string) => {
    triggerBlobDownload(fileName, content, mimeType);
  }, []);

  const downloadZoteroZip = useCallback((scope: 'included' | 'assessed' = 'included') => {
    if (!activeProjectId) return;
    const params = new URLSearchParams({ scope });
    if (protocolVersionId) params.set('protocolVersionId', protocolVersionId);
    triggerAnchorDownload(`/api/projects/${activeProjectId}/reports/zotero/zip?${params.toString()}`);
    toast.success('Downloading Zotero export ZIP...');
  }, [activeProjectId, protocolVersionId]);

  const triggerServerExport = useCallback((type: ReportingExportType, extraParams?: Record<string, string>) => {
    if (!activeProjectId) return;
    const params = new URLSearchParams({ type });
    if (protocolVersionId) params.set('protocolVersionId', protocolVersionId);
    if (extraParams) {
      for (const [k, v] of Object.entries(extraParams)) {
        if (v) params.set(k, v);
      }
    }
    void workbenchDownload(`/api/projects/${activeProjectId}/reports/export?${params.toString()}`, `report-${type}.csv`);
    toast.success(`Exporting ${type}...`);
  }, [activeProjectId, protocolVersionId]);

  const triggerExportVerificationPack = useCallback(async (since?: string) => {
    if (!activeProjectId) return;
    setVerificationPackBusy(true);
    setError(null);
    try {
      const data = await postVerificationPackExport(activeProjectId, protocolVersionId, since);
      setLastVerificationPackDir(data.relativeOutputDir);
      toast.success(`Exported verification pack (${data.includedCount} includes, ${data.decisionsSinceCount} decision changes) to ${data.relativeOutputDir}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Error exporting verification pack';
      setError(msg);
      toast.error(msg);
    } finally {
      setVerificationPackBusy(false);
    }
  }, [activeProjectId, protocolVersionId]);

  const triggerSvgDownload = useCallback(() => {
    if (!activeProjectId) return;
    const pvParam = protocolVersionId ? `?protocolVersionId=${protocolVersionId}` : '';
    void workbenchDownload(`/api/projects/${activeProjectId}/reports/prisma/svg${pvParam}`, 'prisma_2020_flow.svg');
    toast.success('Downloading PRISMA 2020 SVG diagram...');
  }, [activeProjectId, protocolVersionId]);

  const triggerPdfDownload = useCallback(async () => {
    if (!activeProjectId) return;
    if (isReadOnlyEnvironment() && svg) {
      try {
        await exportSvgToPdf(svg, { filename: 'prisma_2020_flow.pdf' });
        toast.success('Exported PRISMA 2020 PDF diagram.');
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Error generating PRISMA 2020 PDF diagram';
        setError(msg); toast.error(msg);
      }
      return;
    }
    try {
      downloadFile('prisma_2020_flow.pdf', await fetchReportingPrismaPdfBytes(activeProjectId, protocolVersionId), 'application/pdf');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Error downloading PRISMA 2020 PDF diagram';
      setError(msg); toast.error(msg);
    }
  }, [activeProjectId, protocolVersionId, downloadFile, svg]);

  const fetchExplorerMeta = useCallback(
    async (variant: 'light' | 'full', includeHumanNotes: boolean, signal?: AbortSignal) =>
      activeProjectId ? fetchExplorerMetaClient(activeProjectId, protocolVersionId, variant, includeHumanNotes, signal) : null,
    [activeProjectId, protocolVersionId]
  );

  return {
    busy, bundleBusy: bundle.bundleBusy, explorerExportBusy: explorerExport.explorerExportBusy, verificationPackBusy, lastVerificationPackDir, error,
    projects, activeProjectId, metrics, svg, manifest: bundle.manifest,
    activeProtocolVersionId, activeProtocolSemver, availableProtocols,
    validationSummary, summaryBusy, exportCounts, exportCountsBusy,
    handleSelectProject, handleSelectProtocolVersion, reload, downloadFile,
    triggerServerExport, triggerExportVerificationPack, triggerSvgDownload,
    triggerPdfDownload, fetchManifestOnly: bundle.downloadManifest, downloadManifest: bundle.downloadManifest,
    downloadBundleZip: bundle.downloadBundleZip, bundleProgress: bundle.bundleProgress,
    bundleError: bundle.bundleError, lastCompletedSummary: bundle.lastCompletedSummary,
    cancelBundleOperation: bundle.cancelBundleOperation, dismissBundleError: bundle.dismissBundleError,
    downloadZoteroZip, fetchExplorerMeta,
    downloadReviewExplorer: explorerExport.downloadReviewExplorer,
    explorerExportState: explorerExport.explorerExportState,
    explorerExportError: explorerExport.explorerExportError,
    lastExplorerCompleted: explorerExport.lastExplorerCompleted,
    cancelExplorerExport: explorerExport.cancelExplorerExport,
    dismissExplorerExportError: explorerExport.dismissExplorerExportError,
  };
}
