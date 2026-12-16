'use client';

import React from 'react';
import { formatUnpaywallStatusChip } from '@/domain/fulltext/folder-grouping';

export interface UnpaywallStatusChipProps {
  readonly enabled: boolean;
  readonly email?: string | null;
  readonly className?: string;
}

export function UnpaywallStatusChip({
  enabled,
  email,
  className = '',
}: UnpaywallStatusChipProps): React.ReactElement {
  const label = formatUnpaywallStatusChip(enabled, email);

  const handleOpenSettings = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('slr:open-settings', { detail: { tab: 'retrieval' } })
      );
    }
  };

  return (
    <div
      data-testid="unpaywall-status-chip"
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] select-none ${className}`}
    >
      <span className="font-mono">{label}</span>
      <button
        type="button"
        data-testid="unpaywall-status-change-link"
        onClick={handleOpenSettings}
        className="text-[var(--accent-primary)] hover:underline font-medium cursor-pointer"
      >
        Change
      </button>
    </div>
  );
}
