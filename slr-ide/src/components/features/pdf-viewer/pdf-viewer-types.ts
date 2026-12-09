import type { PdfHighlightSpan } from '@/lib/pdf/paper-highlight-adapter';

export type { PdfHighlightSpan };

export interface PdfCanvasViewerProps {
  readonly pdfUrl?: string | null;
  readonly pdfData?: Uint8Array | null;
  readonly initialPage?: number | null;
  readonly highlight?: PdfHighlightSpan | null;
  readonly highlights?: ReadonlyArray<PdfHighlightSpan>;
  readonly disableNativeFallback?: boolean;
  readonly onReplacePdf?: () => void;
  readonly onFallbackToNative?: () => void;
  /**
   * When true, hides AI-sourced highlights (`source === 'ai'` or unspecified `source`).
   * Explicit human/reviewer consensus highlights (`source === 'reviewer' | 'manual'`)
   * remain visible so blinded adjudicators can still verify human-submitted quotes.
   */
  readonly hideAiForBlindMode?: boolean;
  readonly onPageChange?: (page: number) => void;
  readonly controlledPage?: number | null;
  readonly scrollRatio?: number | null;
  readonly onScrollRatioChange?: (ratio: number) => void;
}
