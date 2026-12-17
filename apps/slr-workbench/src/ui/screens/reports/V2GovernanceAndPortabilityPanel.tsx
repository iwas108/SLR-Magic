'use client';

import { Button } from '@/ui/components/Button';
import { Card } from '@/ui/components/Card';
import { Badge } from '@/ui/components/Badge';
import { V2HostingAndRcloneSection } from './V2HostingAndRcloneSection';
import { useV2GovernancePortability } from './useV2GovernancePortability';

interface Props {
  readonly projectId: string;
  readonly protocolVersionId: string | null;
  readonly isReadOnly?: boolean;
  readonly onImported?: () => void;
}

export function V2GovernanceAndPortabilityPanel({
  projectId,
  protocolVersionId,
  isReadOnly = false,
  onImported,
}: Props): React.ReactElement {
  const g = useV2GovernancePortability({ projectId, protocolVersionId, onImported });

  return (
    <Card className="p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">v2.0 Portability, HITL Provenance &amp; Hosting</h3>
          <p className="text-xs text-muted">
            Export `.slr-viewer` / `.slr-archive` v2.0 bundles, inspect authoritative HITL counts, and configure local-first hosting or opt-in `rclone`.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Export stage"
            value={g.snapshotStage}
            onChange={(e) => g.setSnapshotStage(e.target.value as '1' | '2' | '3' | '4')}
            className="h-7 px-2 rounded border border-default bg-surface text-xs"
          >
            <option value="4">Stage 4 (Full Synthesis)</option>
            <option value="3">Stage 3 (QA)</option>
            <option value="2">Stage 2 (Eligibility)</option>
            <option value="1">Stage 1 (T&amp;A)</option>
          </select>
          <select
            aria-label="Snapshot variant"
            value={g.snapshotVariant}
            onChange={(e) => g.setSnapshotVariant(e.target.value as 'full' | 'light')}
            className="h-7 px-2 rounded border border-default bg-surface text-xs"
          >
            <option value="full">Full Snapshot</option>
            <option value="light">Light Snapshot</option>
          </select>
          <label className="flex items-center gap-1 text-xs cursor-pointer select-none">
            <input
              type="checkbox"
              checked={g.compressSnapshot}
              onChange={(e) => g.setCompressSnapshot(e.target.checked)}
            />
            <span>Gzip (.slr-viewer)</span>
          </label>
          <Button size="sm" variant="secondary" disabled={g.busy || !protocolVersionId} onClick={() => void g.handleExportViewerSnapshot()}>
            Export .slr-viewer v2.0
          </Button>
          <Button size="sm" variant="secondary" disabled={g.busy} onClick={() => void g.handleExportArchive()}>
            Export .slr-archive v2.0
          </Button>
          {!isReadOnly && (
            <label className="inline-flex items-center px-3 py-1.5 rounded border border-default text-xs font-medium cursor-pointer hover:bg-surface-muted">
              Import .slr-archive v2.0
              <input
                type="file"
                accept=".json,.slr,.slr-archive"
                className="hidden"
                onChange={(e) => void g.handleImportArchive(e.target.files?.[0] ?? null)}
              />
            </label>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Button size="sm" variant="outline" disabled={g.busy || !protocolVersionId} onClick={() => void g.handleRefreshProvenance()}>
          Refresh HITL Provenance
        </Button>
        {g.provenance && (
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">HUMAN_VERIFIED: {g.provenance.humanVerifiedCount}</Badge>
            <Badge variant="outline">SUPERVISED_UNANIMOUS: {g.provenance.humanSupervisedUnanimousCount}</Badge>
            <Badge variant="outline">PENDING: {g.provenance.pendingCount}</Badge>
          </div>
        )}
      </div>

      {!isReadOnly && (
        <V2HostingAndRcloneSection
          busy={g.busy}
          hostingMode={g.hostingMode}
          hostingPort={g.hostingPort}
          lanAck={g.lanAck}
          rcloneEnabled={g.rcloneEnabled}
          remoteName={g.remoteName}
          remotePath={g.remotePath}
          rcloneMode={g.rcloneMode}
          onHostingModeChange={g.setHostingMode}
          onHostingPortChange={g.setHostingPort}
          onLanAckChange={g.setLanAck}
          onSaveHosting={() => void g.handleSaveHosting()}
          onRcloneEnabledChange={g.setRcloneEnabled}
          onRemoteNameChange={g.setRemoteName}
          onRemotePathChange={g.setRemotePath}
          onRcloneModeChange={g.setRcloneMode}
          onRunRclone={() => void g.handleRunRclone()}
        />
      )}

      {g.statusMessage && <p className="text-xs text-emerald-600 dark:text-emerald-400">{g.statusMessage}</p>}
      {g.errorMessage && <p className="text-xs text-rose-600 dark:text-rose-400">{g.errorMessage}</p>}
    </Card>
  );
}
