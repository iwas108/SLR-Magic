'use client';

import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/ui/components/Dialog';
import { Button } from '@/ui/components/Button';

interface TechnicalRemediationCandidateUi {
  readonly runId: string;
  readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
  readonly recordId: string;
  readonly title: string;
  readonly currentStageResultId: string;
  readonly currentDecision: string | null;
  readonly currentPrimaryCode: string | null;
  readonly targetOutcomeStatus: 'NOT_ASSESSED';
  readonly targetErrorCode: string;
}

interface TechnicalRemediationReport {
  readonly mode: 'DRY_RUN' | 'APPLY';
  readonly projectId: string;
  readonly dryRunHash: string;
  readonly candidateCount: number;
  readonly invalidCodingCount: number;
  readonly remediatedCount: number;
  readonly alreadyRemediatedCount: number;
  readonly backupPath: string | null;
  readonly backupSha256: string | null;
  readonly candidates: readonly TechnicalRemediationCandidateUi[];
}

export interface TechnicalRemediationDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly projectId: string | null;
  readonly hasActiveRun: boolean;
  readonly onApplied?: () => void;
}

function formatBackupFileName(backupPath: string | null): string {
  if (!backupPath) return '—';
  const parts = backupPath.split(/[\\/]/);
  return parts[parts.length - 1] || backupPath;
}

export function TechnicalRemediationDialog({
  open,
  onOpenChange,
  projectId,
  hasActiveRun,
  onApplied,
}: TechnicalRemediationDialogProps): React.ReactElement {
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [report, setReport] = useState<TechnicalRemediationReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !projectId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setReport(null);
    void fetch(`/api/projects/${projectId}/remediate-technical-errors`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'DRY_RUN' }),
    })
      .then(async (res) => {
        const data = (await res.json()) as { remediation?: TechnicalRemediationReport; error?: string };
        if (cancelled) return;
        if (!res.ok || !data.remediation) {
          setError(data.error ?? 'Failed to load technical-error remediation dry run.');
        } else {
          setReport(data.remediation);
        }
      })
      .catch(() => {
        if (!cancelled) setError('Network error while loading technical-error remediation dry run.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, projectId]);

  const handleApply = async () => {
    if (!projectId || !report || hasActiveRun) return;
    setApplying(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/remediate-technical-errors`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'APPLY', expectedDryRunHash: report.dryRunHash }),
      });
      const data = (await res.json()) as { remediation?: TechnicalRemediationReport; error?: string };
      if (!res.ok || !data.remediation) {
        setError(data.error ?? 'Failed to apply technical-error remediation.');
        return;
      }
      setReport(data.remediation);
      onApplied?.();
    } catch {
      setError('Network error while applying technical-error remediation.');
    } finally {
      setApplying(false);
    }
  };

  const isApplied = report?.mode === 'APPLY';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Correct technical-error results</DialogTitle>
          <DialogDescription>
            Dry-run inspection of technical-failure rows that stored a scientific decision. Applying creates a verified database backup and appends NOT_ASSESSED rows without deleting history.
          </DialogDescription>
        </DialogHeader>

        {hasActiveRun && (
          <div role="alert" className="p-2.5 rounded border border-[var(--status-review-fg)] bg-[var(--status-review-bg)] text-[var(--status-review-fg)] text-xs">
            A run is currently active. Pause or wait for the active run to finish before applying remediation.
          </div>
        )}

        {error && (
          <div role="alert" className="p-2.5 rounded border border-[var(--status-exclude-fg)] bg-[var(--status-exclude-bg)] text-[var(--status-exclude-fg)] text-xs">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-6 text-xs text-muted text-center" data-testid="remediation-loading">
            Scanning stored results for technical-error decisions…
          </div>
        ) : report ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-2 p-2.5 rounded bg-subtle border border-default font-mono" data-testid="remediation-counts">
              <div>Candidates: <strong>{report.candidateCount}</strong></div>
              <div>Legacy INVALID coding: <strong>{report.invalidCodingCount}</strong></div>
              <div>Already remediated: <strong>{report.alreadyRemediatedCount}</strong></div>
            </div>

            {isApplied && (
              <div className="p-3 rounded border border-[var(--status-include-fg)] bg-[var(--status-include-bg)] text-[var(--status-include-fg)] space-y-1 font-mono" data-testid="remediation-apply-result">
                <div><strong>Applied:</strong> {report.remediatedCount} row(s) corrected to NOT_ASSESSED.</div>
                <div><strong>Backup file:</strong> <span data-testid="remediation-backup-filename">{formatBackupFileName(report.backupPath)}</span></div>
                {report.backupSha256 && <div className="text-[11px] opacity-90">SHA-256: {report.backupSha256.slice(0, 16)}…</div>}
              </div>
            )}

            {!isApplied && report.candidates.length === 0 ? (
              <div className="py-4 text-center text-muted" data-testid="remediation-empty">
                No technical-error results require correction.
              </div>
            ) : !isApplied && (
              <div className="max-h-72 overflow-y-auto rounded border border-default">
                <table className="w-full text-left border-collapse text-xs" data-testid="remediation-candidates-table">
                  <thead>
                    <tr className="border-b border-default bg-subtle uppercase text-[11px] text-secondary">
                      <th className="py-2 px-2.5">Record</th>
                      <th className="py-2 px-2.5">Run</th>
                      <th className="py-2 px-2.5">Stage</th>
                      <th className="py-2 px-2.5">Error code</th>
                      <th className="py-2 px-2.5">Transition</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-default">
                    {report.candidates.map((c) => (
                      <tr key={c.currentStageResultId}>
                        <td className="py-1.5 px-2.5 max-w-[220px] truncate" title={c.title}>
                          {c.title} <span className="font-mono text-muted">({c.recordId.slice(-6)})</span>
                        </td>
                        <td className="py-1.5 px-2.5 font-mono">{c.runId.slice(-8)}</td>
                        <td className="py-1.5 px-2.5 font-mono">{c.stage}</td>
                        <td className="py-1.5 px-2.5 font-mono text-status-exclude-fg">{c.targetErrorCode}</td>
                        <td className="py-1.5 px-2.5 font-mono">
                          {c.currentDecision ?? 'ASSESSED'}{c.currentPrimaryCode ? ` (${c.currentPrimaryCode})` : ''} → NOT_ASSESSED
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        <DialogFooter>
          <Button variant="outline" size="sm" disabled={applying} onClick={() => onOpenChange(false)}>
            {isApplied ? 'Close' : 'Cancel'}
          </Button>
          {!isApplied && (
            <Button
              variant="default"
              size="sm"
              id="btn-confirm-remediation"
              disabled={loading || applying || hasActiveRun || !report || report.candidateCount === 0}
              onClick={() => void handleApply()}
            >
              {applying ? 'Backing up & applying…' : 'Back up and apply'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
