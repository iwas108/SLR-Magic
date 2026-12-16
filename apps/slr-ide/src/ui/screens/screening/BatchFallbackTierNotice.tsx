'use client';

import React from 'react';
import type { BatchFallbackTier } from '@/domain/screening/types';
import { themeTokens } from '@/ui/theme/tokens';

export function BatchFallbackTierNotice(props: {
  readonly batchFallbackTier?: BatchFallbackTier;
  readonly setBatchFallbackTier: (val: BatchFallbackTier) => void;
}): React.ReactElement {
  return (
    <div className="col-span-3 p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] space-y-2">
      <div className="flex items-center justify-between gap-3">
        <label className="text-xs font-medium text-[var(--text-primary)]" htmlFor="run-batch-fallback-tier">
          Stage 4 cutoff fallback tier (live streaming, 65,536 tokens)
        </label>
        <select
          id="run-batch-fallback-tier"
          value={props.batchFallbackTier ?? 'flex'}
          onChange={(e) => props.setBatchFallbackTier(e.target.value as BatchFallbackTier)}
          className={`${themeTokens.classes.input} w-40`}
        >
          <option value="flex">Flex (default)</option>
          <option value="standard">Standard</option>
        </select>
      </div>
      <p className="text-[11px] text-[var(--text-secondary)]">
        Batch runs non-streaming (32,768 output-token cap). Any paper truncated at 32,768 is automatically re-queued as a live streaming call using this tier.
      </p>
    </div>
  );
}
