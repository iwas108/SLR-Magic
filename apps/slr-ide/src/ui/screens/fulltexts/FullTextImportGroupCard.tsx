'use client';

import React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import type { GROUP_LABELS, ScannedFileItem } from '@/domain/fulltext/folder-grouping';

export interface FullTextImportGroupCardProps {
  readonly groupKey: keyof typeof GROUP_LABELS;
  readonly title: string;
  readonly items: ReadonlyArray<ScannedFileItem>;
  readonly isExpanded: boolean;
  readonly onToggle: () => void;
  readonly accentClass?: string;
  readonly onAttachGroup?: () => void;
  readonly attachLabel?: string;
  readonly accepting: boolean;
  readonly hasOutcome: boolean;
  readonly onAcceptSingleItem: (item: ScannedFileItem) => void;
}

export function FullTextImportGroupCard({
  groupKey,
  title,
  items,
  isExpanded,
  onToggle,
  accentClass = '',
  onAttachGroup,
  attachLabel,
  accepting,
  hasOutcome,
  onAcceptSingleItem,
}: FullTextImportGroupCardProps): React.ReactElement {
  return (
    <div
      data-testid={`import-group-${groupKey}`}
      className="border border-[var(--border-default)] rounded bg-[var(--bg-surface)] overflow-hidden"
    >
      <div
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') onToggle();
        }}
        className="flex items-center justify-between px-3 py-2 bg-[var(--bg-subtle)] cursor-pointer select-none"
      >
        <div className="flex items-center gap-2">
          {isExpanded ? (
            <ChevronDown className="h-4 w-4 text-[var(--text-secondary)]" />
          ) : (
            <ChevronRight className="h-4 w-4 text-[var(--text-secondary)]" />
          )}
          <span className="text-xs font-semibold text-[var(--text-primary)]">{title}</span>
          <span
            className={`px-1.5 py-0.2 rounded text-[11px] font-mono ${
              items.length > 0
                ? accentClass || 'bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            {items.length}
          </span>
        </div>
        {onAttachGroup && items.length > 0 && !hasOutcome && (
          <Button
            size="sm"
            variant="outline"
            disabled={accepting}
            onClick={(e) => {
              e.stopPropagation();
              onAttachGroup();
            }}
            className="h-6 text-[11px] px-2"
          >
            {attachLabel ?? `Attach ${items.length}`}
          </Button>
        )}
      </div>
      {isExpanded && (
        <div className="max-h-48 overflow-y-auto divide-y divide-[var(--border-default)]">
          {items.map((it, idx) => (
            <div
              key={`${it.fileName}_${idx}`}
              className="px-3 py-1.5 text-xs flex items-center justify-between gap-2 hover:bg-[var(--bg-subtle)]/50"
            >
              <div className="flex flex-col min-w-0 flex-1">
                <span className="font-mono text-xs font-medium text-[var(--text-primary)] truncate">
                  {it.fileName}
                </span>
                {it.recordTitle && (
                  <span className="text-[11px] text-[var(--text-secondary)] truncate">
                    {it.recordTitle}
                  </span>
                )}
                {it.reason && (
                  <span className="text-[10px] text-[var(--status-error-text)]">{it.reason}</span>
                )}
                {it.existingFileName && (
                  <span className="text-[10px] text-[var(--text-secondary)]">
                    Existing file: {it.existingFileName}
                  </span>
                )}
              </div>
              {it.recordId && !hasOutcome && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={accepting}
                  onClick={() => onAcceptSingleItem(it)}
                  className="h-6 text-[11px] px-2 shrink-0"
                >
                  Attach
                </Button>
              )}
            </div>
          ))}
          {items.length === 0 && (
            <div className="px-3 py-2 text-xs text-[var(--text-secondary)] italic">
              None found in pdf_library/
            </div>
          )}
        </div>
      )}
    </div>
  );
}
