'use client';

import React from 'react';
import type { FilePageText, FullTextHygieneReport, StoredFile } from '@/domain/fulltext/fulltext-rules';

export interface FullTextPagesInspectorSectionProps {
  readonly activeFile: StoredFile;
  readonly pages: ReadonlyArray<FilePageText>;
  readonly hygiene?: FullTextHygieneReport | null;
  readonly showExtractedPagesList?: boolean;
}

export function FullTextPagesInspectorSection(props: FullTextPagesInspectorSectionProps): React.ReactElement {
  const { activeFile, pages, hygiene, showExtractedPagesList = true } = props;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded border border-default bg-subtle text-xs">
        <span><strong>Pages:</strong> {pages.length}</span>
        <span><strong>Text quality:</strong> {hygiene?.isGarbled ? 'Garbled' : hygiene?.isShortText ? 'Short' : 'OK'}</span>
        <span data-identifier="true" className="font-mono text-xs text-muted">{activeFile.fileName}</span>
      </div>
      {showExtractedPagesList && (
        <div tabIndex={0} role="region" aria-label="Extracted full-text pages" className="max-h-64 overflow-y-auto space-y-2 pr-1">
          {pages.map((p) => (
            <div key={p.pageNumber} className="p-2.5 rounded border border-default bg-subtle space-y-1">
              <div className="text-xs font-mono font-semibold text-muted">Page {p.pageNumber} ({p.textRaw.length} chars)</div>
              <div className="text-xs leading-relaxed whitespace-pre-wrap max-w-[70ch] text-primary">{p.textRaw}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
