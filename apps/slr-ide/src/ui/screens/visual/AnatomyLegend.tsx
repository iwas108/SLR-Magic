'use client';

import React from 'react';

export function AnatomyLegend(): React.ReactElement {
  return (
    <div className="border-t border-default bg-surface px-4 py-2 text-xs text-secondary flex flex-wrap items-center gap-x-5 gap-y-1.5 shrink-0">
      <span className="font-medium text-primary">Legend:</span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--status-include-text)]" aria-hidden="true" />
        <span>Reported (R): lit ring</span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-full border border-[var(--status-review-text)] bg-[var(--status-review-bg)]" aria-hidden="true" />
        <span>Mentioned (M): translucent dashed</span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-full border border-dashed border-[var(--border-strong)]" aria-hidden="true" />
        <span>Not reported (N): empty ghost socket</span>
      </span>
      <span className="text-secondary">
        Inner band: edge devices · Outer band: edge servers, simulators &amp; cloud
      </span>
    </div>
  );
}
