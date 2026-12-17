'use client';

import React, { useEffect, useState } from 'react';
import { Drawer } from '@/ui/primitives/Drawer';
import { themeTokens } from '@/ui/theme/tokens';
import { VaultSettingsPanel } from './VaultSettingsPanel';
import { BackupSettingsPanel } from './BackupSettingsPanel';
import { ModelsSettingsPanel } from './ModelsSettingsPanel';
import { StageSettingsPanel } from './StageSettingsPanel';
import { RetrievalSettingsPanel } from './RetrievalSettingsPanel';
import type { SystemStatusUiDto, VaultStatusUiDto } from '@/ui/types';

export interface SettingsDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly activeProjectName?: string | null;
  readonly activeProjectId?: string | null;
  readonly systemStatus: SystemStatusUiDto;
  readonly onSystemUpdated: () => void;
  readonly onVaultUpdated: (vault: VaultStatusUiDto) => void;
  readonly initialTab?: 'vault' | 'backups' | 'retrieval' | 'unpaywall' | 'models' | 'stages';
}

export function SettingsDrawer({
  open,
  onClose,
  activeProjectName,
  activeProjectId,
  systemStatus,
  onSystemUpdated,
  onVaultUpdated,
  initialTab,
}: SettingsDrawerProps): React.ReactElement {
  const [activeTab, setActiveTab] = useState<'vault' | 'backups' | 'retrieval' | 'models' | 'stages'>(
    initialTab === 'unpaywall' ? 'retrieval' : (initialTab ?? 'vault')
  );

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab === 'unpaywall' ? 'retrieval' : initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    const handleOpen = (e: Event) => {
      const customEvent = e as CustomEvent<{ tab?: string }>;
      const tab = customEvent.detail?.tab;
      if (tab === 'retrieval' || tab === 'unpaywall') setActiveTab('retrieval');
      else if (tab === 'vault' || tab === 'backups' || tab === 'models' || tab === 'stages') setActiveTab(tab);
    };
    window.addEventListener('slr:open-settings', handleOpen);
    return () => window.removeEventListener('slr:open-settings', handleOpen);
  }, []);

  return (
    <Drawer open={open} title="Settings, Vault & Backups" onClose={onClose}>
      <div className="flex flex-col gap-6">
        <div
          role="tablist"
          aria-label="Settings sections"
          className="flex items-center gap-2 border-b border-[var(--border-default)] pb-3"
        >
          {(
            [
              { id: 'vault', label: 'Vault' },
              { id: 'stages', label: 'Stage Defaults' },
              { id: 'models', label: 'Models & Pricing' },
              { id: 'backups', label: 'Backups' },
              { id: 'retrieval', label: 'Retrieval' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              data-testid={`settings-tab-${tab.id}`}
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={
                activeTab === tab.id
                  ? themeTokens.classes.buttonPrimary
                  : themeTokens.classes.buttonSecondary
              }
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'vault' && (
          <VaultSettingsPanel
            vault={systemStatus.vault}
            onVaultUpdated={(next) => {
              onVaultUpdated(next);
              onSystemUpdated();
            }}
          />
        )}

        {activeTab === 'stages' && <StageSettingsPanel projectId={activeProjectId ?? undefined} />}

        {activeTab === 'models' && <ModelsSettingsPanel />}

        {activeTab === 'backups' && (
          <BackupSettingsPanel
            activeProjectName={activeProjectName}
            automaticBackups={systemStatus.settings.automaticBackups ?? 'OFF'}
            onSystemUpdated={onSystemUpdated}
            onBackupChanged={onSystemUpdated}
          />
        )}

        {activeTab === 'retrieval' && (
          <RetrievalSettingsPanel
            systemStatus={systemStatus}
            onSystemUpdated={onSystemUpdated}
          />
        )}
      </div>
    </Drawer>
  );
}
