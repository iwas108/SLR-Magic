'use client';

import { useState } from 'react';
import {
  exportArchiveV2,
  exportViewerSnapshotV2,
  fetchHitlProvenance,
  importArchiveV2,
  runProjectRcloneSync,
  saveProjectHostingConfig,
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

  const [rcloneEnabled, setRcloneEnabled] = useState(false);
  const [remoteName, setRemoteName] = useState('');
  const [remotePath, setRemotePath] = useState('');
  const [rcloneMode, setRcloneMode] = useState<'DRY_RUN' | 'COPY_VERBATIM' | 'SYNC_VERBATIM'>('DRY_RUN');

  const [snapshotStage, setSnapshotStage] = useState<'1' | '2' | '3' | '4'>('4');
  const [compressSnapshot, setCompressSnapshot] = useState(true);
  const [snapshotVariant, setSnapshotVariant] = useState<'full' | 'light'>('full');
  const [provenance, setProvenance] = useState<ProvenanceCounts | null>(null);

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
        variant: snapshotVariant,
      });
      setStatusMessage(msg);
    });
  };

  const handleExportArchive = (): Promise<void> =>
    runAction(async () => {
      await exportArchiveV2(projectId);
      setStatusMessage('Exported .slr-archive v2.0 bundle.');
    });

  const handleImportArchive = (file: File | null): Promise<void> => {
    if (!file) return Promise.resolve();
    return runAction(async () => {
      const body = await importArchiveV2(projectId, file);
      setStatusMessage(`Imported .slr-archive v2.0 into project ${body.projectId} (${body.importedRecords ?? 0} records).`);
      onImported?.();
    });
  };

  const handleSaveHosting = (): Promise<void> =>
    runAction(async () => {
      const binding = await saveProjectHostingConfig(projectId, {
        mode: hostingMode,
        port: Number(hostingPort),
        lanWarningAcknowledged: lanAck,
      });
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
    hostingMode, setHostingMode, hostingPort, setHostingPort, lanAck, setLanAck,
    rcloneEnabled, setRcloneEnabled, remoteName, setRemoteName, remotePath, setRemotePath, rcloneMode, setRcloneMode,
    snapshotStage, setSnapshotStage, compressSnapshot, setCompressSnapshot, snapshotVariant, setSnapshotVariant,
    provenance,
    handleExportViewerSnapshot, handleExportArchive, handleImportArchive,
    handleSaveHosting, handleRunRclone, handleRefreshProvenance,
  };
}
