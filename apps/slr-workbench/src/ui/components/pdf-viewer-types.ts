export interface PdfHighlightSpan {
  readonly id?: string;
  readonly pageNumber: number;
  readonly quote?: string;
  readonly matchStart?: number | null;
  readonly matchEnd?: number | null;
  readonly matchType?: string;
  readonly similarityScore?: number;
  readonly label?: string;
  readonly criterionLabel?: string;
  readonly criterionCode?: string;
}

export interface PdfCanvasViewerProps {
  readonly pdfUrl?: string | null;
  readonly pdfData?: Uint8Array | null;
  readonly initialPage?: number | null;
  readonly highlight?: PdfHighlightSpan | null;
  readonly highlights?: ReadonlyArray<PdfHighlightSpan>;
  readonly disableNativeFallback?: boolean;
  readonly onReplacePdf?: () => void;
  readonly onFallbackToNative?: () => void;
  readonly hideAiForBlindMode?: boolean;
  readonly showHighlights?: boolean;
  readonly onPageChange?: (page: number) => void;
  readonly controlledPage?: number | null;
  readonly scrollRatio?: number | null;
  readonly onScrollRatioChange?: (ratio: number) => void;
}
