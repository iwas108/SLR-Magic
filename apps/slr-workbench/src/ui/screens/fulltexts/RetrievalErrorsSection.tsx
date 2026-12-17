'use client';

import React from 'react';
import type { BatchUnpaywallErrorDetailUiDto } from '@/ui/types';

export interface RetrievalErrorsSectionProps {
  readonly projectId: string;
  readonly errors: ReadonlyArray<BatchUnpaywallErrorDetailUiDto>;
}

export function RetrievalErrorsSection({
  projectId,
  errors,
}: RetrievalErrorsSectionProps): React.ReactElement | null {
  if (errors.length === 0) return null;

  return (
    <div
      data-testid="unpaywall-errors-list"
      className="border border-destructive/40 bg-destructive/5 rounded p-3 text-xs flex flex-col gap-2"
    >
      <div className="flex items-center justify-between font-semibold text-destructive">
        <span>Unpaywall Errors ({errors.length})</span>
        <a
          href={`/api/projects/${projectId}/fulltexts?export=errors`}
          download
          className="text-[11px] underline font-normal text-secondary hover:text-foreground"
        >
          Export errors (CSV)
        </a>
      </div>
      <div className="overflow-x-auto max-h-48 overflow-y-auto">
        <table className="w-full text-left text-[11px]">
          <thead>
            <tr className="border-b">
              <th className="py-1 pr-2">Record ID</th>
              <th className="py-1 pr-2">DOI</th>
              <th className="py-1 pr-2">Host</th>
              <th className="py-1 pr-2">Status</th>
              <th className="py-1">Message</th>
            </tr>
          </thead>
          <tbody>
            {errors.map((err, i) => (
              <tr key={`${err.recordId}-${i}`} className="border-b border-border/50">
                <td className="py-1 pr-2 font-mono">{err.recordId.slice(-8)}</td>
                <td className="py-1 pr-2 font-mono">{err.doi}</td>
                <td className="py-1 pr-2">{err.host}</td>
                <td className="py-1 pr-2">{err.httpStatus ?? '—'}</td>
                <td className="py-1 text-destructive">{err.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
