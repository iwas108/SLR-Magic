'use client';

import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import type { PreSaveIncompleteWarning } from './coding-save-feedback';

export function CodingIncompleteSaveWarning({
  warning,
  onFixFirstMissing,
  onCancel,
}: {
  readonly warning: PreSaveIncompleteWarning;
  readonly onFixFirstMissing?: () => void;
  readonly onCancel: () => void;
}): React.ReactElement {
  const shownFlags = warning.missingFlags.slice(0, 5);
  const extraCount = warning.missingFlags.length - shownFlags.length;

  return (
    <div
      role="alert"
      data-testid="coding-incomplete-save-warning"
      className="px-3 py-2.5 border-t border-status-review-border bg-status-review-bg text-xs text-status-review-fg space-y-2"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div className="space-y-1 min-w-0">
            <p className="font-semibold">
              Review not saved: required subfields are missing, so saving as incomplete would leave the AI coding as the coding of record.
            </p>
            <ul className="list-disc pl-4 space-y-0.5">
              {shownFlags.map((flag, idx) => (
                <li key={`${flag.fieldId ?? 'flag'}-${flag.rule}-${idx}`}>
                  <code data-identifier="true" className="font-sans">{flag.message}</code>
                </li>
              ))}
              {extraCount > 0 && <li>+{extraCount} more missing required subfield(s).</li>}
            </ul>
          </div>
        </div>
        <button
          type="button"
          aria-label="Cancel incomplete save warning"
          onClick={onCancel}
          className="p-0.5 rounded text-status-review-fg hover:opacity-80 shrink-0 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {onFixFirstMissing && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="coding-incomplete-warning-fix-btn"
            onClick={onFixFirstMissing}
            className="h-7 text-xs"
          >
            Fix first missing
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          data-testid="coding-incomplete-warning-cancel-btn"
          onClick={onCancel}
          className="h-7 text-xs"
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
