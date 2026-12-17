'use client';

import React from 'react';
import { StopCircle } from 'lucide-react';
import { Button } from '@/ui/components/Button';

export interface PdfishImportProgress {
  readonly done: number;
  readonly total: number;
  readonly attached: number;
  readonly errors: string[];
}

export interface PdfishImportProgressCardProps {
  readonly importProgress: PdfishImportProgress;
  readonly importing: boolean;
  readonly onCancel: () => void;
}

export function PdfishImportProgressCard({
  importProgress,
  importing,
  onCancel,
}: PdfishImportProgressCardProps): React.ReactElement {
  return (
    <div className="p-3 rounded border border-default bg-subtle space-y-2">
      <div className="flex justify-between items-center text-xs">
        <span className="font-semibold text-primary">
          Importing: {importProgress.done} of {importProgress.total} records
        </span>
        <span className="text-secondary">{importProgress.attached} attached</span>
      </div>
      <div className="w-full bg-border h-2 rounded overflow-hidden">
        <div
          className="bg-accent h-full transition-all duration-200"
          style={{
            width: `${importProgress.total > 0 ? (importProgress.done / importProgress.total) * 100 : 0}%`,
          }}
        />
      </div>
      {importing && (
        <div className="flex justify-end pt-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={onCancel}
            className="text-xs h-7 gap-1 text-[var(--status-exclude-text)] hover:bg-[var(--status-exclude-bg)]"
          >
            <StopCircle className="h-3.5 w-3.5" />
            Stop Import
          </Button>
        </div>
      )}
      {importProgress.errors.length > 0 && (
        <div className="text-xs text-[var(--status-exclude-text)] space-y-0.5 pt-1 border-t border-border">
          {importProgress.errors.slice(-3).map((err, i) => (
            <div key={i} className="truncate">
              • {typeof err === 'string' ? err : `${(err as { recordId?: string }).recordId ?? ''}: ${(err as { reason?: string }).reason ?? 'Error'}`}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
