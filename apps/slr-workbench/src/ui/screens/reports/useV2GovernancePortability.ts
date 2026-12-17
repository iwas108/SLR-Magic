'use client';

import { useEffect, useState } from 'react';
import {
  exportArchiveV2,
  exportViewerSnapshotV2,
  fetchHitlProvenance,
  fetchPdfPackagingEstimate,
  fetchProjectHostingConfig,
  importArchiveV2,
  runProjectRcloneSync,
  saveProjectHostingConfig,
  stripPdfsViaApi,
  type PdfEstimateDto,
  type ProvenanceCounts,
} from './v2GovernanceApi';

export function useV2GovernancePortability({
  projectId,
  protocolVersionId,
  onImported,
}: {
  readonly projectId: string;
  readonly protocolVersionId: string | null;
  readonly onImported?: () => void;
}) {
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [hostingMode, setHostingMode] = useState<'loopback' | 'lan'>('loopback');
  const [hostingPort, setHostingPort] = useState('3000');
  const [lanAck, setLanAck] = useState(false);
  const [launchCommand, setLaunchCommand] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId) return;
    let active = true;
    void fetchProjectHostingConfig(projectId).then((res) => {
      if (!active || !res?.binding) return;
      setHostingMode(res.binding.mode);
      setHostingPort(String(res.binding.port));
      setLaunchCommand(res.launchCommand ?? null);
    });
    return () => { active = false; };
  }, [projectId]);

  const [rcloneEnabled, setRcloneEnabled] = useState(false);
  const [remoteName, setRemoteName] = useState('');
  const [remotePath, setRemotePath] = useState('');
  const [rcloneMode, setRcloneMode] = useState<'DRY_RUN' | 'COPY_VERBATIM' | 'SYNC_VERBATIM'>('DRY_RUN');

  const [snapshotStage, setSnapshotStage] = useState<'1' | '2' | '3' | '4'>('4');
  const [compressSnapshot, setCompressSnapshot] = useState(true);
  const [embedPdfs, setEmbedPdfs] = useState<'none' | 'included'>('none');
  const [pdfEstimate, setPdfEstimate] = useState<PdfEstimateDto | null>(null);
  const [snapshotVariant, setSnapshotVariant] = useState<'full' | 'light'>('full');
  const [provenance, setProvenance] = useState<ProvenanceCounts | null>(null);

  useEffect(() => {
    if (!projectId || embedPdfs === 'none') {
      setPdfEstimate(null);
      return;
    }
    let active = true;
    void fetchPdfPackagingEstimate({ projectId, protocolVersionId, embedPdfs })
      .then((res) => { if (active) setPdfEstimate(res); })
      .catch(() => { if (active) setPdfEstimate(null); });
    return () => { active = false; };
  }, [projectId, protocolVersionId, embedPdfs]);

  const runAction = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await fn();
    } catch (err) {
      setErrorMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleExportViewerSnapshot = (): Promise<void> => {
    if (!protocolVersionId) {
      setErrorMessage('Select a protocol version before exporting .slr-viewer v2.0.');
      return Promise.resolve();
    }
    return runAction(async () => {
      const msg = await exportViewerSnapshotV2({
        projectId,
        protocolVersionId,
        stage: snapshotStage,
        compress: compressSnapshot,
        embedPdfs,
        variant: snapshotVariant,
      });
      setStatusMessage(msg);
    });
  };

  const handleExportArchive = (): Promise<void> =>
    runAction(async () => {
      const msg = await exportArchiveV2({
        projectId,
        compress: compressSnapshot,
        embedPdfs,
      });
      setStatusMessage(msg);
    });

  const handleImportArchive = (file: File | null): Promise<void> => {
    if (!file) return Promise.resolve();
    return runAction(async () => {
      const body = await importArchiveV2(projectId, file);
      const pdfNote = body.importedPdfs ? `, ${body.importedPdfs} PDFs` : '';
      setStatusMessage(`Imported .slr-archive v2.0 into project ${body.projectId} (${body.importedRecords ?? 0} records${pdfNote}).`);
      onImported?.();
    });
  };

  const handleStripPdfs = (file: File | null): Promise<void> => {
    if (!file) return Promise.resolve();
    return runAction(async () => {
      const res = await stripPdfsViaApi(projectId, file);
      const origMb = (res.originalBytes / (1024 * 1024)).toFixed(2);
      const cleanKb = (res.sanitizedBytes / 1024).toFixed(1);
      setStatusMessage(`Re-exported ${res.fileName}: stripped ${res.strippedPdfCount} PDFs (${origMb} MB -> ${cleanKb} KB).`);
    });
  };

  const handleSaveHosting = (): Promise<void> =>
    runAction(async () => {
      const binding = await saveProjectHostingConfig(projectId, {
        mode: hostingMode,
        port: Number(hostingPort),
        lanWarningAcknowledged: lanAck,
      });
      if (binding?.launchCommand) setLaunchCommand(binding.launchCommand);
      setStatusMessage(`Saved hosting binding: ${binding?.host}:${binding?.port}.`);
    });

  const handleRunRclone = (): Promise<void> =>
    runAction(async () => {
      const exitCode = await runProjectRcloneSync(projectId, {
        enabled: rcloneEnabled,
        remoteName,
        remotePath,
        mode: rcloneMode,
      });
      setStatusMessage(`rclone ${rcloneMode} completed (exit ${exitCode}).`);
    });

  const handleRefreshProvenance = (): Promise<void> => {
    if (!protocolVersionId) {
      setErrorMessage('Select a protocol version to inspect Track A/B provenance.');
      return Promise.resolve();
    }
    return runAction(async () => {
      const summary = await fetchHitlProvenance(projectId, protocolVersionId, snapshotStage);
      if (summary) setProvenance(summary);
    });
  };

  return {
    statusMessage, errorMessage, busy,
    hostingMode, setHostingMode, hostingPort, setHostingPort, lanAck, setLanAck, launchCommand,
    rcloneEnabled, setRcloneEnabled, remoteName, setRemoteName, remotePath, setRemotePath, rcloneMode, setRcloneMode,
    snapshotStage, setSnapshotStage, compressSnapshot, setCompressSnapshot, embedPdfs, setEmbedPdfs, pdfEstimate,
    snapshotVariant, setSnapshotVariant,
    provenance,
    handleExportViewerSnapshot, handleExportArchive, handleImportArchive, handleStripPdfs,
    handleSaveHosting, handleRunRclone, handleRefreshProvenance,
  };
}
