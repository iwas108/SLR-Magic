'use client';

import React, { useState } from 'react';
import { X, Copy, ArrowRight, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { HumanMigrationPreviewResult } from '@/domain/coding/human-coding-migration';
import { Button } from '@/ui/components/Button';
import { Badge } from '@/ui/components/Badge';

export interface CodingHumanMigrationDrawerProps {
  readonly open: boolean;
  readonly preview: HumanMigrationPreviewResult | null;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onApplyAll: () => void;
  readonly onApplyOne: (recordId: string) => void;
  readonly onJumpToPaper: (recordId: string) => void;
}

function buildMarkdownChecklist(preview: HumanMigrationPreviewResult): string {
  const lines: string[] = [
    `# Human Coding Migration Checklist (Codebook ${preview.codebookVersion ?? 'active'})`,
    '',
  ];
  for (const p of preview.papers.filter((x) => x.needsAction)) {
    lines.push(`## ${p.shortId} — ${p.title}`);
    if (p.exactMappings.length > 0) {
      lines.push(`- Exact mappings ready (${p.exactMappings.length}):`);
      for (const m of p.exactMappings) lines.push(`  - ${m.description}`);
    }
    if (p.unmappedItems.length > 0) {
      lines.push(`- Manual completion needed (${p.unmappedItems.length}):`);
      for (const u of p.unmappedItems) lines.push(`  - [ ] ${u.message}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function CodingHumanMigrationDrawer({
  open,
  preview,
  busy,
  onClose,
  onApplyAll,
  onApplyOne,
  onJumpToPaper,
}: CodingHumanMigrationDrawerProps): React.ReactElement | null {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const papersNeeding = preview?.papers.filter((p) => p.needsAction) ?? [];
  const totalExact = papersNeeding.reduce((s, p) => s + p.exactMappings.length, 0);

  const handleCopy = async () => {
    if (!preview) return;
    await navigator.clipboard.writeText(buildMarkdownChecklist(preview));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      role="dialog"
      aria-label="Human Coding Migration & Unmapped Checklist"
      className="fixed inset-y-0 right-0 z-50 w-full max-w-xl bg-surface border-l border-default shadow-xl flex flex-col"
    >
      <div className="p-4 border-b border-default bg-subtle flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-primary">
            Saved Human Codings · Codebook {preview?.codebookVersion ?? ''} Check
          </h2>
          <p className="text-xs text-muted">
            Preview exact mappings before applying. Unmapped fields stay untouched and are listed per paper.
          </p>
        </div>
        <button
          type="button"
          aria-label="Close migration drawer"
          onClick={onClose}
          className="p-1 rounded text-muted hover:text-primary cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="p-3 border-b border-default bg-surface flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-secondary">
          <strong>{papersNeeding.length}</strong> of {preview?.totalHumanRecords ?? 0} saved human codings need attention
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void handleCopy()}
            disabled={!preview || papersNeeding.length === 0}
            className="h-7 text-xs gap-1"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>{copied ? 'Copied' : 'Copy checklist'}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onApplyAll}
            disabled={busy || totalExact === 0}
            className="h-7 text-xs"
          >
            Apply exact mappings ({totalExact})
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {papersNeeding.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted flex flex-col items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-status-include-fg" />
            <span>All saved human codings match the active codebook.</span>
          </div>
        ) : (
          papersNeeding.map((p) => (
            <div key={p.recordId} className="p-3 rounded border border-default bg-subtle space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <code data-identifier="true" className="text-xs font-mono text-muted">
                      {p.shortId}
                    </code>
                    <Badge variant="outline" className="text-xs">
                      v{p.codebookVersion}
                    </Badge>
                  </div>
                  <p className="text-xs font-semibold text-primary truncate" title={p.title}>
                    {p.title}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {p.exactMappings.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => onApplyOne(p.recordId)}
                      className="h-7 text-xs"
                    >
                      Apply ({p.exactMappings.length})
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      onJumpToPaper(p.recordId);
                      onClose();
                    }}
                    className="h-7 text-xs gap-1"
                  >
                    <span>Open</span>
                    <ArrowRight className="h-3 w-3" />
                  </Button>
                </div>
              </div>

              {p.exactMappings.length > 0 && (
                <div className="p-2 rounded bg-surface border border-default space-y-1">
                  <div className="text-[11px] font-semibold text-primary">
                    Exact mappings ready ({p.exactMappings.length}):
                  </div>
                  <ul className="list-disc pl-4 text-xs text-secondary space-y-0.5">
                    {p.exactMappings.map((m, i) => (
                      <li key={i}>{m.description}</li>
                    ))}
                  </ul>
                </div>
              )}

              {p.unmappedItems.length > 0 && (
                <div className="p-2 rounded bg-surface border border-status-review-border space-y-1">
                  <div className="text-[11px] font-semibold text-status-review-fg flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" />
                    <span>Needs manual completion ({p.unmappedItems.length}):</span>
                  </div>
                  <ul className="list-disc pl-4 text-xs text-secondary space-y-0.5">
                    {p.unmappedItems.map((u, i) => (
                      <li key={i}>{u.message}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
