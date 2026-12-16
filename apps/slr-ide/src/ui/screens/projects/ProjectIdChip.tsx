'use client';

import * as React from 'react';
import { Copy, Check } from 'lucide-react';
import { toast } from '@/ui/components/Sonner';

export function ProjectIdChip({ id }: { readonly id: string }): React.ReactElement {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = (e: React.MouseEvent): void => {
    e.stopPropagation();
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(id).catch(() => null);
    }
    setCopied(true);
    toast.success('Copied project ID');
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title="Click to copy project ID"
      aria-label={`Copy project ID ${id}`}
      className="inline-flex items-center gap-1 font-mono text-xs px-2 py-0.5 rounded border border-default bg-subtle hover:bg-surface text-muted hover:text-primary transition-colors cursor-pointer"
    >
      <span>{id}</span>
      {copied ? (
        <Check className="h-3 w-3 text-status-include-fg shrink-0" />
      ) : (
        <Copy className="h-3 w-3 text-muted shrink-0" />
      )}
    </button>
  );
}
