import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SlrViewerSnapshotV2 } from '@slr-magic/contracts';
import { ReadOnlyWorkbenchApp } from '@/explorer/ReadOnlyWorkbenchApp';
import { resetLocalPdfStore } from '@/ui/lib/local-pdf-store';
import { safeStorageGet } from '@/ui/lib/workbench-mode';
import { DropzoneV2 } from '@viewer/components/v2/DropzoneV2';
import { downloadBlob, safeFileStem } from '@viewer/lib/v2/download';
import { hydrateWorkbenchDb } from '@viewer/lib/v2/hydrateWorkbenchDb';
import type { SnapshotRejection } from '@viewer/lib/v2/importSnapshotV2';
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

  const handleLoadSnapshot = useCallback(async (next: SlrViewerSnapshotV2): Promise<void> => {
    setLauncherRejection(null);
    setSnapshot(next);
    await saveSnapshot(next);
    setRecent(await listRecentSnapshots());
  }, []);

  const onBridgeLoaded = useCallback(
    (s: SlrViewerSnapshotV2) => {
      void handleLoadSnapshot(s);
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
    setSnapshot(null);
  }

  function handleExportSnapshot(): void {
    if (!snapshot) return;
    downloadBlob(
      `${safeFileStem(snapshot.projectTitle)}.slr-viewer.json`,
      JSON.stringify(snapshot, null, 2),
      'application/json',
    );
  }

  const workbenchDb = useMemo(
    () => (snapshot ? hydrateWorkbenchDb(snapshot) : null),
    [snapshot],
  );

  if (!snapshot || !workbenchDb) {
    return (
      <DropzoneV2
        recent={recent}
        initialRejection={launcherRejection}
        onLoadSnapshot={(s) => void handleLoadSnapshot(s)}
        onSelectRecent={(id) => void handleSelectRecent(id)}
        onDeleteRecent={(id) => void handleDeleteRecent(id)}
      />
    );
  }

  return (
    <ReadOnlyWorkbenchApp
      db={workbenchDb}
      brandLabel="SLR-Magic Viewer"
      onSwitchSnapshot={handleSwitchSnapshot}
      onExportSnapshot={handleExportSnapshot}
    />
  );
}
