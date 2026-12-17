'use client';

import * as React from 'react';
import {
  Sun,
  Moon,
  Settings,
  Activity,
} from 'lucide-react';
import { Button } from '@/ui/components/Button';
import { Badge } from '@/ui/components/Badge';
import { TopBarProjectSwitcher } from './TopBarProjectSwitcher';
import { TopBarReadOnlyActions } from './TopBarReadOnlyActions';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/ui/components/Popover';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/ui/components/Tooltip';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import type { SystemStatusUiDto } from '@/ui/types';
import type { ProtocolStatus } from '@/domain/protocol/protocol-version';

export interface TopBarProps {
  readonly activeProjectName: string | null;
  readonly activeProtocolLabel?: string | null;
  readonly activeProtocolStatus?: ProtocolStatus | null;
  readonly systemStatus: SystemStatusUiDto;
  readonly isReadOnly?: boolean;
  readonly hasEmbeddedPdfs?: boolean;
  readonly brandLabel?: string;
  readonly onOpenArchiveIntegrity?: () => void;
  readonly onOpenLocalPdfLibrary?: () => void;
  readonly onSwitchSnapshot?: () => void;
  readonly onExportSnapshot?: () => void;
  readonly localPdfCount?: number;
  readonly onToggleTheme: () => void;
  readonly onOpenSettings: () => void;
  readonly onStartWorker?: () => void;
  readonly onStopWorker?: () => void;
}

export function TopBar({
  activeProjectName,
  activeProtocolLabel,
  activeProtocolStatus,
  systemStatus,
  isReadOnly = false,
  hasEmbeddedPdfs = false,
  brandLabel,
  onOpenArchiveIntegrity,
  onOpenLocalPdfLibrary,
  onSwitchSnapshot,
  onExportSnapshot,
  localPdfCount = 0,
  onToggleTheme,
  onOpenSettings,
  onStartWorker,
  onStopWorker,
}: TopBarProps): React.ReactElement {
  const isDark = systemStatus.settings.theme === 'dark';

  const inFlight = systemStatus.worker.inFlightCalls ?? 0;
  const queuedReqs = systemStatus.worker.queuedRequests ?? 0;
  const isBusy = inFlight > 0 || queuedReqs > 0;
  const isVaultUnlocked = Boolean(systemStatus.worker.vaultUnlocked || systemStatus.worker.geminiKeyAvailable);

  const statusDotClass = !systemStatus.worker.online
    ? 'bg-status-error-border'
    : isBusy
      ? 'bg-status-review-border'
      : 'bg-status-include-border';

  const statusLabel = !systemStatus.worker.online
    ? 'Worker offline'
    : isBusy
      ? `Worker: busy (${inFlight} calls, ${queuedReqs} requests)`
      : isVaultUnlocked
        ? 'Worker: ready (vault unlocked)'
        : 'Worker: ready (local)';

  return (
    <header className="h-10 shrink-0 border-b border-default bg-surface px-4 flex items-center justify-between gap-3 z-30 select-none">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="font-semibold text-[13px] tracking-tight text-primary">
          {brandLabel ?? (isReadOnly ? 'SLR-Magic Viewer' : 'SLR Workbench')}
        </span>
        <span className="text-default">/</span>

        <TopBarProjectSwitcher activeProjectName={activeProjectName} isReadOnly={isReadOnly} />

        {activeProtocolLabel && (
          <Badge
            variant={activeProtocolStatus === 'FROZEN' ? 'outline' : 'secondary'}
            className="text-xs font-normal"
          >
            {activeProtocolLabel.replace(/\s*(DRAFT|FROZEN|Draft|Frozen)\s*/gi, '').trim()}
            {activeProtocolStatus ? ` · ${formatEnumLabel(activeProtocolStatus)}` : ''}
          </Badge>
        )}

        {Boolean(systemStatus.pendingMigrationsCount && systemStatus.pendingMigrationsCount > 0) && (
          <span className="px-2 py-0.5 text-xs bg-amber-500/10 text-amber-500 border border-amber-500/30 rounded font-medium">
            Restart the app to apply {systemStatus.pendingMigrationsCount} pending migration{systemStatus.pendingMigrationsCount === 1 ? '' : 's'}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        {isReadOnly ? (
          <TopBarReadOnlyActions
            localPdfCount={localPdfCount}
            hasEmbeddedPdfs={hasEmbeddedPdfs}
            onOpenLocalPdfLibrary={onOpenLocalPdfLibrary}
            onOpenArchiveIntegrity={onOpenArchiveIntegrity}
            onExportSnapshot={onExportSnapshot}
            onSwitchSnapshot={onSwitchSnapshot}
          />
        ) : (
        <Popover>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 px-2 gap-2 text-xs text-muted hover:text-primary"
                    aria-label={`System status: ${statusLabel}`}
                  >
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${statusDotClass} ring-1 ring-default shrink-0`}
                      aria-hidden="true"
                    />
                    <span className="text-xs hidden sm:inline">
                      {statusLabel}
                    </span>
                  </Button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent>System status and background health</TooltipContent>
            </Tooltip>
          </TooltipProvider>

          <PopoverContent align="end" className="w-68 p-3 text-xs flex flex-col gap-2.5">
            <div className="font-semibold text-primary flex items-center gap-1.5 border-b border-default pb-1.5">
              <Activity className="h-3.5 w-3.5 text-accent" />
              <span>System Health</span>
            </div>
            <div className="flex justify-between py-0.5">
              <span className="text-muted">Worker Process:</span>
              <span className="font-medium text-primary">
                {formatEnumLabel(systemStatus.worker.state)}
              </span>
            </div>
            {systemStatus.worker.pid !== null && (
              <div className="flex justify-between py-0.5">
                <span className="text-muted">Worker PID:</span>
                <span className="font-mono text-primary">{systemStatus.worker.pid}</span>
              </div>
            )}
            {systemStatus.worker.startedAt && (
              <div className="flex justify-between py-0.5">
                <span className="text-muted">Worker Started:</span>
                <span className="font-medium text-primary">
                  {new Date(systemStatus.worker.startedAt).toLocaleTimeString()}
                </span>
              </div>
            )}
            <div className="flex justify-between py-0.5">
              <span className="text-muted">Worker Key:</span>
              <span className="font-medium text-primary">
                {systemStatus.worker.geminiKeyAvailable ? 'key available' : 'no key'}
              </span>
            </div>
            <div className="flex justify-between py-0.5">
              <span className="text-muted">Vault Status:</span>
              <span className="font-medium text-primary">
                {!systemStatus.vault.initialized
                  ? 'Unset'
                  : systemStatus.vault.unlocked
                    ? 'Unlocked'
                    : 'Locked'}
              </span>
            </div>
            <div className="flex justify-between py-0.5">
              <span className="text-muted">Verified Backups:</span>
              <span className="font-medium text-primary">
                {systemStatus.backupCount}
              </span>
            </div>

            {onStartWorker && (
              <div className="mt-2 pt-2 border-t border-default flex items-center gap-2">
                <button
                  type="button"
                  onClick={onStartWorker}
                  className="flex-1 px-2.5 py-1 text-xs font-medium rounded border border-default bg-surface hover:bg-subtle text-primary transition-colors cursor-pointer"
                >
                  {systemStatus.worker.online ? 'Restart worker' : 'Start worker'}
                </button>
                {systemStatus.worker.online && onStopWorker && (
                  <button
                    type="button"
                    onClick={onStopWorker}
                    className="px-2.5 py-1 text-xs font-medium rounded border border-default bg-surface hover:bg-subtle text-primary transition-colors cursor-pointer"
                  >
                    Stop worker
                  </button>
                )}
              </div>
            )}

            {systemStatus.worker.state !== 'ONLINE' && (
              <div className="mt-1 pt-2 border-t border-default flex flex-col gap-1.5">
                <p className="text-xs text-muted leading-relaxed">
                  Runs and PDF extraction are paused.
                </p>
                <div className="rounded bg-subtle p-2 border border-default text-xs font-mono text-primary select-all">
                  npm run worker
                </div>
                <p className="text-xs text-muted">
                  Run in a terminal to start the background worker.
                </p>
              </div>
            )}
          </PopoverContent>
        </Popover>
        )}

        {/* Theme Toggle Icon Button */}
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onToggleTheme}
                className="h-8 w-8 rounded border border-default bg-surface hover:bg-subtle text-primary flex items-center justify-center cursor-pointer transition-colors"
                aria-label={`Theme: ${isDark ? 'Dark' : 'Light'}`}
                title={`Switch to ${isDark ? 'light' : 'dark'} theme`}
              >
                {isDark ? (
                  <Moon className="h-4 w-4 text-primary" />
                ) : (
                  <Sun className="h-4 w-4 text-primary" />
                )}
                <span className="sr-only">Theme: {isDark ? 'Dark' : 'Light'}</span>
              </button>
            </TooltipTrigger>
            <TooltipContent>
              Switch to {isDark ? 'light' : 'dark'} theme
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>

        {!isReadOnly && (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onOpenSettings}
                className="h-8 w-8 rounded border border-default bg-surface hover:bg-subtle text-primary flex items-center justify-center cursor-pointer transition-colors"
                aria-label="Settings & Vault"
                title="Settings, Vault & Backups"
              >
                <Settings className="h-4 w-4 text-primary" />
                <span className="sr-only">Settings & Vault</span>
              </button>
            </TooltipTrigger>
            <TooltipContent>Settings, Vault & Backups</TooltipContent>
          </Tooltip>
        </TooltipProvider>
        )}
      </div>
    </header>
  );
}
