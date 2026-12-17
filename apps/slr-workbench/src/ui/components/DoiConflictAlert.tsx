'use client';

import React from 'react';
import { AlertCircle } from 'lucide-react';
import { Button } from '@/ui/components/Button';

export interface DoiConflictAlertProps {
  readonly conflictMessage: string;
}

export function DoiConflictAlert({
  conflictMessage,
}: DoiConflictAlertProps): React.ReactElement {
  return (
    <div
      className="p-2.5 rounded border border-status-exclude-border bg-status-exclude-bg/30 text-xs text-status-exclude-fg space-y-1.5"
      data-testid="doi-conflict-alert"
    >
      <div className="flex items-start gap-1.5 font-medium">
        <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
        <span>{conflictMessage}</span>
      </div>
      <div>
        <Button
          asChild
          size="sm"
          variant="outline"
          className="h-6 text-xs px-2 text-status-exclude-fg border-status-exclude-border hover:bg-status-exclude-bg"
        >
          <a href="/?screen=duplicates">Open Duplicates Screen</a>
        </Button>
      </div>
    </div>
  );
}
