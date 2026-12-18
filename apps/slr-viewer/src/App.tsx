import { useCallback, useEffect, useMemo, useState } from 'react';
import { gzipSync } from 'fflate';
import { stripEmbeddedPdfFields, type SlrViewerSnapshotV2 } from '@slr-magic/contracts';
import { ReadOnlyWorkbenchApp } from '@/explorer/ReadOnlyWorkbenchApp';
import { resetLocalPdfStore } from '@/ui/lib/local-pdf-store';
import { safeStorageGet } from '@/ui/lib/workbench-mode';
import { DropzoneV2 } from '@viewer/components/v2/DropzoneV2';
import { downloadBlob, safeFileStem } from '@viewer/lib/v2/download';
import { hydrateWorkbenchDb } from '@viewer/lib/v2/hydrateWorkbenchDb';
import type { EmbeddedViewerPdf, SnapshotRejection } from '@viewer/lib/v2/importSnapshotV2';
import {
  clearActiveSnapshot,
  deleteSnapshot,
  listRecentSnapshots,
  loadActiveSnapshot,
  loadSnapshotById,
  saveSnapshot,
  type RecentSnapshotMeta,
} from '@viewer/lib/v2/snapshotStoreV2';
import { useLauncherBridge } from '@viewer/lib/v2/useLauncherBridge';

export default function App() {
  const [snapshot, setSnapshot] = useState<SlrViewerSnapshotV2 | null>(null);
  const [embeddedPdfs, setEmbeddedPdfs] = useState<EmbeddedViewerPdf[]>([]);
  const [recent, setRecent] = useState<RecentSnapshotMeta[]>([]);
  const [launcherRejection, setLauncherRejection] = useState<SnapshotRejection | null>(null);

  useEffect(() => {
    const saved = safeStorageGet('slr.theme') === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', saved);
  }, []);

  useEffect(() => {
    void loadActiveSnapshot().then((loaded) => {
      if (loaded) setSnapshot(loaded);
    });
    void listRecentSnapshots().then(setRecent);
  }, []);

  const handleLoadSnapshot = useCallback(
    async (next: SlrViewerSnapshotV2, unpackedPdfs: EmbeddedViewerPdf[] = []): Promise<void> => {
      setLauncherRejection(null);
      resetLocalPdfStore();
      setSnapshot(next);
      setEmbeddedPdfs(unpackedPdfs);
      await saveSnapshot(stripEmbeddedPdfFields(next));
      setRecent(await listRecentSnapshots());
    },
    [],
  );

  const onBridgeLoaded = useCallback(
    (s: SlrViewerSnapshotV2, pdfs?: EmbeddedViewerPdf[]) => {
      void handleLoadSnapshot(s, pdfs ?? []);
    },
    [handleLoadSnapshot],
  );

  const onBridgeRejected = useCallback((err: SnapshotRejection) => {
    setLauncherRejection(err);
  }, []);

  useLauncherBridge({
    onSnapshotLoaded: onBridgeLoaded,
    onSnapshotRejected: onBridgeRejected,
  });

  async function handleSelectRecent(id: string): Promise<void> {
    const loaded = await loadSnapshotById(id);
    if (loaded) await handleLoadSnapshot(loaded);
  }

  async function handleDeleteRecent(id: string): Promise<void> {
    await deleteSnapshot(id);
    setRecent(await listRecentSnapshots());
  }

  function handleSwitchSnapshot(): void {
    resetLocalPdfStore();
    clearActiveSnapshot();
    setEmbeddedPdfs([]);
    setSnapshot(null);
  }

  function handleExportSnapshot(): void {
    if (!snapshot) return;
    const clean = stripEmbeddedPdfFields(snapshot as unknown as Record<string, unknown>);
    const gz = gzipSync(new TextEncoder().encode(JSON.stringify(clean)));
    const suffix = embeddedPdfs.length > 0 ? '.publication.slr-viewer' : '.slr-viewer';
    downloadBlob(
      `${safeFileStem(snapshot.projectTitle)}${suffix}`,
      gz,
      'application/gzip',
    );
  }

  const mappedEmbeddedPdfs = useMemo(
    () =>
      embeddedPdfs.map((p) => ({
        recordId: p.paperId,
        fileName: p.fileName,
        sha256: p.sha256,
        bytes: p.bytes,
      })),
    [embeddedPdfs],
  );

  const workbenchDb = useMemo(
    () => (snapshot ? hydrateWorkbenchDb(snapshot) : null),
    [snapshot],
  );

  if (!snapshot || !workbenchDb) {
    return (
      <DropzoneV2
        recent={recent}
        initialRejection={launcherRejection}
        onLoadSnapshot={(s, pdfs) => void handleLoadSnapshot(s, pdfs)}
        onSelectRecent={(id) => void handleSelectRecent(id)}
        onDeleteRecent={(id) => void handleDeleteRecent(id)}
      />
    );
  }

  return (
    <ReadOnlyWorkbenchApp
      db={workbenchDb}
      brandLabel="SLR-Magic Viewer"
      embeddedPdfs={mappedEmbeddedPdfs}
      onSwitchSnapshot={handleSwitchSnapshot}
      onExportSnapshot={handleExportSnapshot}
    />
  );
}
