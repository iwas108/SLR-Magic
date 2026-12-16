'use client';

import React from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import type { WorkbenchArchiveMeta } from '@/ui/lib/workbench-mode';

interface ArchiveIntegrityDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly meta: WorkbenchArchiveMeta | null;
}

export function ArchiveIntegrityDrawer({
  open,
  onClose,
  meta,
}: ArchiveIntegrityDrawerProps): React.ReactElement | null {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Read-Only Archive Integrity"
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-surface border-l border-default h-full overflow-y-auto p-5 flex flex-col gap-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-default pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-accent" />
            <h2 className="text-base font-semibold text-primary">Archive Integrity &amp; Provenance</h2>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close drawer">
            <X className="h-4 w-4" />
          </Button>
        </div>

        {!meta ? (
          <p className="text-xs text-muted">Archive metadata unavailable.</p>
        ) : (
          <div className="flex flex-col gap-3 text-xs">
            <div className="rounded border border-default bg-subtle p-3 flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-muted">Project</span>
                <span className="font-semibold text-primary">{meta.projectName}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">Variant</span>
                <Badge variant="outline" className="text-xs font-mono">
                  {meta.variant}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">Protocol / Codebook</span>
                <span className="font-mono text-primary">
                  v{meta.protocolSemver} / v{meta.codebookVersion}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">Exported</span>
                <span className="font-mono text-primary">{meta.exportedAt}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">Records / Included Studies</span>
                <span className="font-mono text-primary">
                  {meta.recordCount.toLocaleString()} / {meta.studyCount.toLocaleString()}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">Human Notes</span>
                <span className="font-medium text-primary">
                  {meta.includeHumanNotes ? 'Included' : 'Stripped'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">Blind-Locked Withheld (D38)</span>
                <span className="font-mono text-primary">{meta.withheldRecordCount}</span>
              </div>
            </div>

            <div className="rounded border border-default bg-surface p-3 flex flex-col gap-1">
              <span className="font-semibold text-primary">Archive Payload SHA-256</span>
              <code className="font-mono text-xs break-all text-secondary bg-subtle p-2 rounded">
                {meta.dataBlockSha256}
              </code>
            </div>

            <div className="rounded border border-default bg-surface p-3 flex flex-col gap-1.5 text-secondary">
              <span className="font-semibold text-primary">Compliance &amp; Redactions</span>
              <ul className="list-disc pl-4 space-y-1">
                <li>Strict CSP (<code className="font-mono">default-src &apos;none&apos;</code>) — zero external network requests.</li>
                <li>API keys, credentials, local filesystem paths, and cost fields stripped.</li>
                <li>Bibliographic abstracts and full-text PDFs are omitted from this HTML file for copyright compliance (optional local PDFs may be loaded into browser memory for session-only viewing).</li>
                <li>Verbatim quotes truncated to 40 words (D39).</li>
                <li>Uncompleted D38 blind-core Stage 4 records withheld.</li>
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
