'use client';

import React from 'react';
import { ExternalLink, FileCheck } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import { PdfCanvasViewer } from '@/ui/components/PdfCanvasViewer';
import { buildNativePdfFragmentUrl } from '@/domain/fulltext/pdf-viewport-rects';
import type { FilePageText } from '@/domain/fulltext/fulltext-rules';
import type { CanonicalRecord } from '@/ui/types';

export function FullTextReaderViewTabs(props: {
  readonly viewMode: 'pdf' | 'fulltext' | 'metadata';
  readonly localPdfUrl: string | null;
  readonly doiUrl: string | null;
  readonly useInteractiveViewer: boolean;
  readonly onFallbackToNative: () => void;
  readonly pages: ReadonlyArray<FilePageText>;
  readonly extractorVersion?: number | null;
  readonly activeFileExists: boolean;
  readonly record: CanonicalRecord;
}): React.ReactElement {
  const {
    viewMode, localPdfUrl, doiUrl, useInteractiveViewer, onFallbackToNative,
    pages, extractorVersion, activeFileExists, record,
  } = props;

  if (viewMode === 'pdf') {
    return (
      <div className="h-full flex flex-col flex-1 min-h-[500px]">
        {localPdfUrl ? (
          useInteractiveViewer ? (
            <div className="w-full h-[650px]">
              <PdfCanvasViewer pdfUrl={localPdfUrl} initialPage={1} onFallbackToNative={onFallbackToNative} />
            </div>
          ) : (
            <iframe
              key={localPdfUrl}
              src={buildNativePdfFragmentUrl(localPdfUrl, 1, null)}
              className="w-full h-[650px] rounded border border-default bg-surface"
              title="PDF full text document viewer"
            />
          )
        ) : (
          <div className="p-8 rounded border border-default bg-subtle text-center space-y-3 my-auto">
            <FileCheck className="h-8 w-8 mx-auto text-muted" />
            <p className="text-sm font-semibold text-primary">No Local PDF File Attached</p>
            <p className="text-xs text-muted max-w-[55ch] mx-auto">
              No PDF has been attached to this record yet. You can attach a local PDF via the dropzone on the right or check external services.
            </p>
            {doiUrl && (
              <Button asChild size="sm" variant="default" className="text-xs">
                <a href={doiUrl} target="_blank" rel="noopener noreferrer">
                  Open Publisher Page <ExternalLink className="h-3 w-3 ml-1.5" />
                </a>
              </Button>
            )}
          </div>
        )}
      </div>
    );
  }

  if (viewMode === 'fulltext') {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between text-xs text-muted">
          <span className="font-semibold uppercase tracking-wider">
            Extracted Text Pages ({pages.length})
          </span>
          <span>{extractorVersion ? `Extractor v${extractorVersion}` : 'No text version'}</span>
        </div>
        {pages.length > 0 ? (
          <div className="space-y-3">
            {pages.map((p) => (
              <article key={p.pageNumber} className="p-3.5 rounded border border-default bg-surface space-y-2 shadow-xs">
                <header className="flex items-center justify-between border-b border-default pb-1.5 text-xs text-muted">
                  <span className="font-semibold text-primary">Page {p.pageNumber} of {pages.length}</span>
                  <span className="font-mono text-[11px]">{p.textRaw.length} chars</span>
                </header>
                <div className="text-xs text-secondary leading-relaxed whitespace-pre-wrap font-serif">
                  {p.textRaw}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="p-8 text-center text-xs text-muted italic rounded border border-default bg-subtle">
            {activeFileExists ? 'No extracted text found for this attached file. Click "Re-extract full texts (v2)" in the actions menu.' : 'No PDF file attached to extract text from.'}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">Abstract</h3>
        <div className="p-4 rounded border border-default bg-subtle text-sm leading-[1.6] whitespace-pre-wrap text-primary">
          {record.abstract || 'No abstract recorded for this report.'}
        </div>
      </div>
      {(record.authorKeywords || record.indexTerms) && (
        <div className="text-xs text-muted space-y-1.5 pt-2 border-t border-default">
          {record.authorKeywords && <div><strong>Author keywords:</strong> {record.authorKeywords}</div>}
          {record.indexTerms && <div><strong>Index terms:</strong> {record.indexTerms}</div>}
        </div>
      )}
    </div>
  );
}
