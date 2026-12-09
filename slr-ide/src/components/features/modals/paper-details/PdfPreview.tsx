'use client';

import React from 'react';
import { Eye, ExternalLink } from 'lucide-react';
import { PdfCanvasViewer, type PdfHighlightSpan } from '@/components/features/pdf-viewer/PdfCanvasViewer';

interface PdfPreviewProps {
  localPdfPath: string;
  highlight?: PdfHighlightSpan | null;
  highlights?: readonly PdfHighlightSpan[];
  initialPage?: number | null;
  hideAiForBlindMode?: boolean;
  onPageChange?: (page: number) => void;
}

export default function PdfPreview({
  localPdfPath,
  highlight = null,
  highlights = [],
  initialPage = null,
  hideAiForBlindMode = false,
  onPageChange,
}: PdfPreviewProps) {
  if (!localPdfPath) return null;

  const serveUrl = `/api/pdf/serve?path=${encodeURIComponent(localPdfPath)}`;

  return (
    <div className="flex-1 bg-secondary/15 flex flex-col h-full min-h-0 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 border-b border-border bg-card shrink-0 select-none">
        <span className="text-[10px] font-bold text-muted-foreground uppercase flex items-center gap-1.5">
          <Eye className="w-3.5 h-3.5 text-primary" />
          PDF Preview
        </span>
        <a
          href={serveUrl}
          target="_blank"
          rel="noreferrer"
          className="text-[9px] font-bold uppercase tracking-wider text-primary hover:underline flex items-center gap-1"
        >
          Open in New Tab <ExternalLink className="w-3 h-3" />
        </a>
      </div>
      <div className="flex-1 min-h-0 relative bg-secondary/10">
        <PdfCanvasViewer
          pdfUrl={serveUrl}
          highlight={highlight}
          highlights={highlights}
          initialPage={initialPage}
          hideAiForBlindMode={hideAiForBlindMode}
          onPageChange={onPageChange}
        />
      </div>
    </div>
  );
}
