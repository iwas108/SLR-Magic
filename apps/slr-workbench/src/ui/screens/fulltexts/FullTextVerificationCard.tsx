'use client';

import React, { useState } from 'react';
import { CheckCircle, Loader2, PlayCircle, ShieldCheck, XCircle } from 'lucide-react';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import type { FileCheckDecisionRecord, FileCheckRecord } from '@/domain/fulltext/pdf-checks';

export interface FullTextVerificationCardProps {
  readonly activeFile: { id: string; fileName: string };
  readonly fileCheck?: FileCheckRecord | null;
  readonly fileDecision?: FileCheckDecisionRecord | null;
  readonly extractorVersion?: number | null;
  readonly needsV2?: boolean;
  readonly busy: boolean;
  readonly onRunCheck?: (fileId: string) => Promise<void>;
  readonly onConfirmFile?: (fileId: string, note?: string) => Promise<void>;
  readonly onRejectFile?: (fileId: string, note?: string) => Promise<void>;
}

export function FullTextVerificationCard({
  activeFile,
  fileCheck,
  fileDecision,
  extractorVersion,
  needsV2,
  busy,
  onRunCheck,
  onConfirmFile,
  onRejectFile,
}: FullTextVerificationCardProps): React.ReactElement {
  const [decisionNote, setDecisionNote] = useState('');

  let checkReasons: string[] = [];
  if (fileCheck?.reasonsJson) {
    try {
      checkReasons = JSON.parse(fileCheck.reasonsJson);
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="p-3.5 rounded border border-default bg-subtle space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-primary uppercase tracking-wider flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-accent" /> PDF Verification Check
        </span>
        <div className="flex items-center gap-1.5">
          {fileDecision?.action === 'CONFIRM' ? (
            <StatusBadge status="include" label="Confirmed by Human" />
          ) : (
            <StatusBadge
              status={
                fileCheck?.status === 'OK'
                  ? 'include'
                  : fileCheck?.status === 'INVALID'
                    ? 'exclude'
                    : 'needs_review'
              }
              label={formatEnumLabel(fileCheck?.status ?? 'OK')}
            />
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <div>
          <span className="text-muted block">Similarity Score:</span>
          <span className="font-mono font-medium text-primary">
            {fileCheck
              ? `${(fileCheck.titleSimilarity * 100).toFixed(1)}%`
              : '—'}
          </span>
        </div>
        <div>
          <span className="text-muted block">Matched Rule:</span>
          <span
            data-identifier="true"
            className="font-mono font-medium text-primary"
          >
            {fileCheck?.matchedRule || 'NONE'}
          </span>
        </div>
        <div>
          <span className="text-muted block">Text Version:</span>
          <span className="font-mono font-medium text-primary">
            {extractorVersion
              ? `v${extractorVersion}${needsV2 ? ' (needs v2)' : ''}`
              : 'No text'}
          </span>
        </div>
        <div>
          <span className="text-muted block">File:</span>
          <span
            data-identifier="true"
            className="font-mono text-xs text-secondary truncate block"
            title={activeFile.fileName}
          >
            {activeFile.fileName}
          </span>
        </div>
      </div>

      {checkReasons.length > 0 && (
        <div className="text-xs text-status-exclude-fg bg-status-exclude-bg/40 p-2 rounded border border-status-exclude-border">
          <strong>Check Reasons:</strong> {checkReasons.join(', ')}
        </div>
      )}

      {(fileDecision?.action === 'REJECT' ||
        fileDecision?.action === 'REPLACE') && (
        <div className="text-xs text-status-exclude-fg bg-status-exclude-bg/40 p-2 rounded border border-status-exclude-border">
          <strong>Decision:</strong> Rejected (needs a new PDF). File is
          retained on disk/database but excluded from screening.
          {fileDecision?.note && (
            <span className="block mt-0.5 text-muted">
              Note: {fileDecision.note}
            </span>
          )}
        </div>
      )}

      {fileDecision?.action === 'CONFIRM' && fileDecision.note && (
        <div className="text-xs text-status-include-fg bg-status-include-bg/30 p-2 rounded border border-status-include-border">
          <strong>Note:</strong> {fileDecision.note}
        </div>
      )}

      {(onConfirmFile || onRejectFile) && (
        <div className="pt-1">
          <Input
            type="text"
            value={decisionNote}
            onChange={(e) => setDecisionNote(e.target.value)}
            placeholder="Decision note (optional, e.g. Confirmed correct paper / Wrong publication)"
            className="h-7 text-xs bg-surface"
          />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-default/50">
        {onRunCheck && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void onRunCheck(activeFile.id)}
            className="text-xs h-7 gap-1"
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <PlayCircle className="h-3.5 w-3.5" />
            )}
            <span>{busy ? 'Running...' : 'Re-run check'}</span>
          </Button>
        )}
        {onConfirmFile && fileDecision?.action !== 'CONFIRM' && (
          <Button
            size="sm"
            variant="default"
            disabled={busy}
            onClick={() => {
              void onConfirmFile(activeFile.id, decisionNote);
              setDecisionNote('');
            }}
            className="text-xs h-7 gap-1"
          >
            <CheckCircle className="h-3.5 w-3.5" />
            <span>Confirm as correct</span>
          </Button>
        )}
        {onRejectFile &&
          fileDecision?.action !== 'REJECT' &&
          fileDecision?.action !== 'REPLACE' && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                void onRejectFile(activeFile.id, decisionNote);
                setDecisionNote('');
              }}
              className="text-xs h-7 gap-1 text-status-exclude-fg border-status-exclude-border hover:bg-status-exclude-bg"
            >
              <XCircle className="h-3.5 w-3.5" />
              <span>Reject PDF</span>
            </Button>
          )}
      </div>
    </div>
  );
}
