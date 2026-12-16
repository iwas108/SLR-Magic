'use client';

import React from 'react';
import { useLocalPdfForRecord } from '@/ui/lib/local-pdf-store';
import { LocalPdfDropzone } from './LocalPdfDropzone';
import { LocalPdfStatusBar } from './LocalPdfStatusBar';
import { PdfCanvasViewer } from './PdfCanvasViewer';
import type { PdfHighlightSpan } from './pdf-viewer-types';

export interface OfflinePdfReaderSlotProps {
  readonly recordId: string;
  readonly initialPage?: number | null;
  readonly highlight?: PdfHighlightSpan | null;
  readonly highlights?: ReadonlyArray<PdfHighlightSpan>;
  readonly hideAiForBlindMode?: boolean;
  readonly onPageChange?: (page: number) => void;
  readonly containerClassName?: string;
}

export function OfflinePdfReaderSlot({
  recordId,
  initialPage = 1,
  highlight,
  highlights = [],
  hideAiForBlindMode = false,
  onPageChange,
  containerClassName = 'w-full h-[650px]',
}: OfflinePdfReaderSlotProps): React.ReactElement {
  const { localPdf, expectedEntry } = useLocalPdfForRecord(recordId);

  if (!localPdf) {
    return (
      <LocalPdfDropzone
        recordId={recordId}
        expectedEntry={expectedEntry}
        pendingHighlight={highlight}
      />
    );
  }

  return (
    <div className={`${containerClassName} flex flex-col gap-2`}>
      <LocalPdfStatusBar recordId={recordId} entry={localPdf} />
      <div className="flex-1 min-h-0">
        <PdfCanvasViewer
          pdfData={localPdf.bytes}
          initialPage={initialPage}
          highlight={highlight}
          highlights={highlights}
          hideAiForBlindMode={hideAiForBlindMode}
          disableNativeFallback
          onPageChange={onPageChange}
        />
      </div>
    </div>
  );
}
