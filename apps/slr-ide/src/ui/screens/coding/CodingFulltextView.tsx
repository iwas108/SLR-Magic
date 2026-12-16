'use client';

import React from 'react';
import type { CodingWorkbenchItem } from './types';
import { useWorkbenchMode } from '@/ui/lib/workbench-mode';

export function CodingFulltextView(props: {
  readonly item: CodingWorkbenchItem;
  readonly loading?: boolean;
}): React.ReactElement {
  const { item, loading = false } = props;
  const { isReadOnly } = useWorkbenchMode();

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-muted">
        <span className="font-semibold uppercase tracking-wider">
          Full-Text Document
        </span>
        <span>{item.hasFullText ? 'Stored full-text content' : 'No full-text attached'}</span>
      </div>

      {loading && (!item.pages || item.pages.length === 0) && !item.fullTextSnippet ? (
        <div className="p-8 text-center text-xs text-muted italic">
          Loading extracted full text...
        </div>
      ) : item.pages && item.pages.length > 0 ? (
        <div className="space-y-4" data-identifier="document-pages">
          {item.pages.map((p) => (
            <div
              key={p.pageNumber}
              id={`coding-page-${p.pageNumber}`}
              className="p-4 rounded border border-default bg-surface space-y-2 shadow-xs"
            >
              <div className="font-mono text-xs font-semibold text-muted bg-subtle px-2 py-0.5 rounded inline-block">
                [Page {p.pageNumber}]
              </div>
              <div
                data-identifier="page-content"
                className="text-xs text-secondary leading-relaxed whitespace-pre-wrap font-serif"
              >
                {p.text}
              </div>
            </div>
          ))}
        </div>
      ) : item.fullTextSnippet ? (
        <div
          id="coding-page-1"
          data-identifier="document-snippet"
          className="p-4 rounded border border-default bg-surface space-y-2 shadow-xs text-xs text-secondary leading-relaxed whitespace-pre-wrap font-serif"
        >
          <div className="font-mono text-xs font-semibold text-muted bg-subtle px-2 py-0.5 rounded inline-block">
            [Page 1]
          </div>
          <div>{item.fullTextSnippet}</div>
        </div>
      ) : (
        <div className="p-8 text-center text-xs text-muted italic">
          {isReadOnly
            ? 'No full text stored in this snapshot. Attach local PDFs using the Local PDFs button in the top bar.'
            : 'No full text extracted for this record. Attach or inspect the file on the Full texts screen.'}
        </div>
      )}
    </div>
  );
}
