'use client';

import React from 'react';
import { AlertTriangle, ExternalLink } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import { useWorkbenchMode } from '@/ui/lib/workbench-mode';

export interface SourceLinksProps {
  readonly projectId: string;
  readonly doi?: string | null;
  readonly activeFileId?: string | null;
  readonly fileNeedsCheck?: boolean;
  readonly isRejected?: boolean;
  readonly showCheckBadge?: boolean;
  readonly className?: string;
}

export function getDoiUrl(doi?: string | null): string | null {
  if (!doi) return null;
  const clean = doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').trim();
  return clean ? `https://doi.org/${clean}` : null;
}

/**
 * Shared source links component for Review, Coding, and other reader views.
 * Shows local PDF link first when available, with publisher DOI as secondary link.
 * All doi.org URLs are isolated to this component.
 */
export function SourceLinks(props: SourceLinksProps): React.ReactElement {
  const {
    projectId,
    doi,
    activeFileId,
    fileNeedsCheck = false,
    isRejected = false,
    showCheckBadge = false,
    className = 'flex items-center gap-2 flex-wrap',
  } = props;

  const { isReadOnly } = useWorkbenchMode();
  const doiUrl = getDoiUrl(doi);
  const localFileUrl = !isReadOnly && activeFileId
    ? `/api/projects/${projectId}/fulltexts/files/${activeFileId}`
    : null;

  return (
    <div className={className}>
      {showCheckBadge && (fileNeedsCheck || isRejected) && (
        <span
          title={isRejected ? 'File was rejected for screening' : 'File check not yet confirmed'}
          className="px-2 py-0.5 rounded text-xs font-semibold bg-status-review-bg text-status-review-fg border border-status-review-border flex items-center gap-1"
        >
          <AlertTriangle className="h-3 w-3" />
          <span>{isRejected ? 'File rejected' : 'File not confirmed'}</span>
        </span>
      )}

      {localFileUrl ? (
        <>
          <Button asChild size="sm" variant="outline" className="h-7 text-xs gap-1.5 shrink-0">
            <a href={localFileUrl} target="_blank" rel="noopener noreferrer" title="Open local PDF in new window">
              <span>Open PDF</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </Button>
          {doiUrl && (
            <a
              href={doiUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-muted hover:text-primary hover:underline flex items-center gap-1"
              title="Open publisher DOI page"
            >
              <span>Publisher page (DOI)</span>
              <ExternalLink className="h-2.5 w-2.5" />
            </a>
          )}
        </>
      ) : doiUrl ? (
        <Button asChild size="sm" variant="outline" className="h-7 text-xs gap-1.5 shrink-0">
          <a href={doiUrl} target="_blank" rel="noopener noreferrer" title="Open publisher DOI in new window">
            <span>Publisher page (DOI)</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </Button>
      ) : (
        <Button
          size="sm"
          variant="outline"
          disabled
          title="No PDF or DOI available"
          className="h-7 text-xs gap-1.5 shrink-0 opacity-50"
        >
          <span>Open PDF</span>
        </Button>
      )}
    </div>
  );
}
