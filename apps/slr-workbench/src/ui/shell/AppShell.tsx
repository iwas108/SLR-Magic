'use client';

import React, { useEffect, useState } from 'react';
import { TopBar } from './TopBar';
import { SidebarNav } from './SidebarNav';
import { SettingsDrawer } from './SettingsDrawer';
import { ArchiveIntegrityDrawer } from './ArchiveIntegrityDrawer';
import { LocalPdfLibraryDrawer } from './LocalPdfLibraryDrawer';
import { useLocalPdfLibrary } from '@/ui/lib/local-pdf-store';
import { Toaster } from '@/ui/components/Sonner';
import { useWorkbenchMode } from '@/ui/lib/workbench-mode';
import type { ProtocolStatus } from '@/domain/protocol/protocol-version';
import { useAppShellStatus } from './useAppShellStatus';

export interface AppShellProps {
  readonly activeNavId: string;
  readonly activeProjectName: string | null;
  readonly activeProtocolLabel?: string | null;
  readonly activeProtocolStatus?: ProtocolStatus | null;
  readonly onDataRestored?: () => void;
  readonly children: React.ReactNode;
}

export function AppShell({
  activeNavId,
  activeProjectName,
  activeProtocolLabel,
  activeProtocolStatus,
  onDataRestored,
  children,
}: AppShellProps): React.ReactElement {
  const { isReadOnly, hasEmbeddedPdfs, archiveMeta, brandLabel, onSwitchSnapshot, onExportSnapshot } = useWorkbenchMode();
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [archiveIntegrityOpen, setArchiveIntegrityOpen] = useState(false);
  const [localPdfLibraryOpen, setLocalPdfLibraryOpen] = useState(false);
  const { files: localPdfFiles } = useLocalPdfLibrary();
  const {
    systemStatus,
    setSystemStatus,
    statusReady,
    refreshSystemStatus,
    handleToggleTheme,
    handleStartWorker,
    handleStopWorker,
  } = useAppShellStatus(isReadOnly);

  useEffect(() => {
    const onOpen = () => setSettingsOpen(true);
    const onOpenLocalPdfs = () => setLocalPdfLibraryOpen(true);
    window.addEventListener('slr:open-settings', onOpen);
    window.addEventListener('slr:open-local-pdf-library', onOpenLocalPdfs);
    return () => {
      window.removeEventListener('slr:open-settings', onOpen);
      window.removeEventListener('slr:open-local-pdf-library', onOpenLocalPdfs);
    };
  }, []);

  return (
    <div
      data-status-ready={statusReady ? 'true' : 'false'}
      className="h-dvh max-h-dvh flex flex-col overflow-hidden bg-canvas text-primary"
    >
      <TopBar
        activeProjectName={activeProjectName}
        activeProtocolLabel={activeProtocolLabel}
        activeProtocolStatus={activeProtocolStatus}
        systemStatus={systemStatus}
        isReadOnly={isReadOnly}
        hasEmbeddedPdfs={hasEmbeddedPdfs}
        brandLabel={brandLabel}
        onOpenArchiveIntegrity={() => setArchiveIntegrityOpen(true)}
        onOpenLocalPdfLibrary={isReadOnly ? () => setLocalPdfLibraryOpen(true) : undefined}
        onSwitchSnapshot={onSwitchSnapshot}
        onExportSnapshot={onExportSnapshot}
        localPdfCount={localPdfFiles.length}
        onToggleTheme={() => void handleToggleTheme()}
        onOpenSettings={() => setSettingsOpen(true)}
        onStartWorker={handleStartWorker}
        onStopWorker={handleStopWorker}
      />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <SidebarNav
          activeNavId={activeNavId}
          collapsed={navCollapsed}
          onToggleCollapse={() => setNavCollapsed((c) => !c)}
        />

        <main className="flex-1 min-h-0 overflow-hidden flex flex-col bg-canvas">
          {children}
        </main>
      </div>

      {isReadOnly ? (
        <>
          <ArchiveIntegrityDrawer
            open={archiveIntegrityOpen}
            onClose={() => setArchiveIntegrityOpen(false)}
            meta={archiveMeta}
          />
          <LocalPdfLibraryDrawer
            open={localPdfLibraryOpen}
            onClose={() => setLocalPdfLibraryOpen(false)}
          />
        </>
      ) : (
        <SettingsDrawer
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          activeProjectName={activeProjectName}
          systemStatus={systemStatus}
          onSystemUpdated={() => {
            void refreshSystemStatus();
            onDataRestored?.();
          }}
          onVaultUpdated={(vault) => setSystemStatus((prev) => ({ ...prev, vault }))}
        />
      )}
      <Toaster
        position="bottom-center"
        duration={3000}
        offset={64}
        theme={systemStatus.settings.theme}
      />
    </div>
  );
}
