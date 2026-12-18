'use client';

import { Button } from '@/ui/components/Button';
import type { RcloneRunResultDto } from './v2GovernanceApi';

export interface V2HostingAndRcloneSectionProps {
  readonly busy: boolean;
  readonly hostingMode: 'loopback' | 'lan';
  readonly hostingPort: string;
  readonly lanAck: boolean;
  readonly launchCommand?: string | null;
  readonly rcloneEnabled: boolean;
  readonly remoteName: string;
  readonly remotePath: string;
  readonly rcloneMode: 'DRY_RUN' | 'COPY_VERBATIM' | 'SYNC_VERBATIM';
  readonly rcloneOutput?: RcloneRunResultDto | null;
  readonly onHostingModeChange: (v: 'loopback' | 'lan') => void;
  readonly onHostingPortChange: (v: string) => void;
  readonly onLanAckChange: (v: boolean) => void;
  readonly onSaveHosting: () => void;
  readonly onRcloneEnabledChange: (v: boolean) => void;
  readonly onRemoteNameChange: (v: string) => void;
  readonly onRemotePathChange: (v: string) => void;
  readonly onRcloneModeChange: (v: 'DRY_RUN' | 'COPY_VERBATIM' | 'SYNC_VERBATIM') => void;
  readonly onRunRclone: () => void;
}

export function V2HostingAndRcloneSection(props: V2HostingAndRcloneSectionProps): React.ReactElement {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-default text-xs">
      <div className="space-y-2">
        <div className="font-medium">Per-Project Hosting Mode</div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Hosting mode"
            value={props.hostingMode}
            onChange={(e) => props.onHostingModeChange(e.target.value as 'loopback' | 'lan')}
            className="h-7 px-2 rounded border border-default bg-surface"
          >
            <option value="loopback">Loopback only (127.0.0.1)</option>
            <option value="lan">Opt-in LAN (0.0.0.0)</option>
          </select>
          <input
            aria-label="Hosting port"
            type="number"
            value={props.hostingPort}
            onChange={(e) => props.onHostingPortChange(e.target.value)}
            className="h-7 w-20 px-2 rounded border border-default bg-surface font-mono"
          />
          <Button size="sm" disabled={props.busy} onClick={props.onSaveHosting}>
            Save Hosting
          </Button>
        </div>
        {props.hostingMode === 'lan' && (
          <label className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
            <input type="checkbox" checked={props.lanAck} onChange={(e) => props.onLanAckChange(e.target.checked)} />
            Acknowledge local network (0.0.0.0) exposure
          </label>
        )}
        {props.launchCommand && (
          <div className="p-2 rounded border border-default bg-subtle font-mono text-xs break-all">
            Launch CLI: {props.launchCommand}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <label className="flex items-center gap-1.5 font-medium">
          <input type="checkbox" checked={props.rcloneEnabled} onChange={(e) => props.onRcloneEnabledChange(e.target.checked)} />
          Opt-In Verbatim rclone Sync (disabled by default)
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            placeholder="Remote (e.g. gdrive)"
            value={props.remoteName}
            onChange={(e) => props.onRemoteNameChange(e.target.value)}
            className="h-7 w-32 px-2 rounded border border-default bg-surface"
          />
          <input
            placeholder="Remote path"
            value={props.remotePath}
            onChange={(e) => props.onRemotePathChange(e.target.value)}
            className="h-7 w-32 px-2 rounded border border-default bg-surface"
          />
          <select
            aria-label="rclone mode"
            value={props.rcloneMode}
            onChange={(e) => props.onRcloneModeChange(e.target.value as 'DRY_RUN' | 'COPY_VERBATIM' | 'SYNC_VERBATIM')}
            className="h-7 px-2 rounded border border-default bg-surface"
          >
            <option value="DRY_RUN">Dry Run</option>
            <option value="COPY_VERBATIM">Copy Verbatim</option>
            <option value="SYNC_VERBATIM">Sync Verbatim</option>
          </select>
          <Button size="sm" disabled={props.busy || !props.rcloneEnabled} onClick={props.onRunRclone}>
            Run rclone
          </Button>
        </div>
        {props.rcloneOutput && (
          <div className="p-2 rounded border border-default bg-subtle font-mono text-xs space-y-1">
            <div>Exit: {props.rcloneOutput.exitCode} · rclone {props.rcloneOutput.commandArgs.join(' ')}</div>
            {(props.rcloneOutput.stdout || props.rcloneOutput.stderr) && (
              <pre className="max-h-28 overflow-auto whitespace-pre-wrap text-secondary">
                {[props.rcloneOutput.stdout, props.rcloneOutput.stderr].filter(Boolean).join('\n')}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
