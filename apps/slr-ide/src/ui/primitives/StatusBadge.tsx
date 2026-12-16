'use client';

import React from 'react';
import {
  Check,
  X,
  AlertCircle,
  AlertTriangle,
  Minus,
  Lock,
  FileEdit,
} from 'lucide-react';

export type StatusKind =
  | 'include'
  | 'exclude'
  | 'needs_review'
  | 'error'
  | 'neutral'
  | 'frozen'
  | 'draft';

export interface StatusBadgeProps {
  readonly status: StatusKind;
  readonly label: string;
  readonly icon?: React.ReactNode;
}

const STATUS_ICONS: Record<StatusKind, React.ReactElement> = {
  include: <Check className="h-3 w-3 shrink-0" aria-hidden="true" />,
  exclude: <X className="h-3 w-3 shrink-0" aria-hidden="true" />,
  needs_review: <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />,
  error: <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />,
  neutral: <Minus className="h-3 w-3 shrink-0" aria-hidden="true" />,
  frozen: <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />,
  draft: <FileEdit className="h-3 w-3 shrink-0" aria-hidden="true" />,
};

const STATUS_CLASSES: Record<StatusKind, string> = {
  include:
    'bg-[var(--status-include-bg)] text-[var(--status-include-text)] border-[var(--status-include-border)]',
  exclude:
    'bg-[var(--status-exclude-bg)] text-[var(--status-exclude-text)] border-[var(--status-exclude-border)]',
  needs_review:
    'bg-[var(--status-review-bg)] text-[var(--status-review-text)] border-[var(--status-review-border)]',
  error:
    'bg-[var(--status-error-bg)] text-[var(--status-error-text)] border-[var(--status-error-border)]',
  neutral:
    'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-default)]',
  frozen:
    'bg-[var(--status-include-bg)] text-[var(--status-include-text)] border-[var(--status-include-border)]',
  draft:
    'bg-[var(--status-review-bg)] text-[var(--status-review-text)] border-[var(--status-review-border)]',
};

export function StatusBadge({
  status,
  label,
  icon,
}: StatusBadgeProps): React.ReactElement {
  const badgeIcon = icon ?? STATUS_ICONS[status];
  const className = STATUS_CLASSES[status];

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium border rounded whitespace-nowrap ${className}`}
    >
      {badgeIcon}
      <span>{label}</span>
    </span>
  );
}
