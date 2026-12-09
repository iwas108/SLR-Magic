export const DEFAULT_PDF_MAX_SIZE_MB = 50;
export const DEFAULT_PDF_MAX_BYTES = DEFAULT_PDF_MAX_SIZE_MB * 1024 * 1024; // 52,428,800 B (50 MiB)
export const DEFAULT_PDF_MAX_PAGES = 1000;
export const MIN_PDF_MAX_SIZE_MB = 1;
export const MAX_PDF_MAX_SIZE_MB = 500;
export const MIN_PDF_MAX_PAGES = 1;
export const MAX_PDF_MAX_PAGES = 5000;

export const TEXT_RASTER_MIN_DPI = 150;
export const MIN_RESAMPLE_DIMENSION_PX = 256;

export type DerivativeMethod = 'NODE_LOSSLESS' | 'NODE_IMAGE_DOWNSAMPLE' | 'WRONG_FILE_CHECK';
export type DownsampleLadderRungId = 'LOSSLESS' | '200_Q85' | '150_Q80' | '150_Q75' | '120_Q70';
export type DerivativeStatus =
  | 'PENDING_CONFIRMATION'
  | 'CONFIRMED'
  | 'REJECTED'
  | 'FAILED_VALIDATION'
  | 'FLOOR_EXHAUSTED'
  | 'WRONG_FILE';

export type PdfImageClass = 'SKIP' | 'LINE_ART' | 'TEXT_OR_TABLE_RASTER' | 'PHOTO';

export interface DownsampleLadderRung {
  readonly id: Exclude<DownsampleLadderRungId, 'LOSSLESS'>;
  readonly targetDpi: number;
  readonly jpegQuality: number;
  readonly textRasterMinDpi: number;
}

export const DOWNSAMPLE_LADDER: readonly DownsampleLadderRung[] = [
  { id: '200_Q85', targetDpi: 200, jpegQuality: 85, textRasterMinDpi: TEXT_RASTER_MIN_DPI },
  { id: '150_Q80', targetDpi: 150, jpegQuality: 80, textRasterMinDpi: TEXT_RASTER_MIN_DPI },
  { id: '150_Q75', targetDpi: 150, jpegQuality: 75, textRasterMinDpi: TEXT_RASTER_MIN_DPI },
  { id: '120_Q70', targetDpi: 120, jpegQuality: 70, textRasterMinDpi: TEXT_RASTER_MIN_DPI },
] as const;

export interface EffectivePdfLimits {
  readonly maxSizeMb: number;
  readonly maxBytes: number;
  readonly targetBytes: number;
  readonly maxPages: number;
  readonly source: 'global' | 'project_override';
  readonly globalMaxSizeMb: number;
  readonly globalMaxPages: number;
  readonly projectMaxSizeMb: number | null;
  readonly projectMaxPages: number | null;
}

function parseBoundedNumber(
  raw: number | string | null | undefined,
  min: number,
  max: number
): number | null {
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const n = typeof raw === 'number' ? raw : Number.parseFloat(String(raw));
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, n));
}

export function computeOptimizationTargetBytes(maxBytes: number): number {
  const safeMax = Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : DEFAULT_PDF_MAX_BYTES;
  return Math.max(512 * 1024, Math.min(safeMax - 256 * 1024, Math.floor(safeMax * 0.95)));
}

export function computeEffectivePdfLimits(params: {
  readonly globalMaxSizeMb?: number | string | null;
  readonly globalMaxPages?: number | string | null;
  readonly projectMaxSizeMb?: number | string | null;
  readonly projectMaxPages?: number | string | null;
}): EffectivePdfLimits {
  const globalMaxSizeMb =
    parseBoundedNumber(params.globalMaxSizeMb, MIN_PDF_MAX_SIZE_MB, MAX_PDF_MAX_SIZE_MB) ??
    DEFAULT_PDF_MAX_SIZE_MB;
  const globalMaxPagesRaw =
    parseBoundedNumber(params.globalMaxPages, MIN_PDF_MAX_PAGES, MAX_PDF_MAX_PAGES) ??
    DEFAULT_PDF_MAX_PAGES;
  const globalMaxPages = Math.floor(globalMaxPagesRaw);

  const projectMaxSizeMb = parseBoundedNumber(
    params.projectMaxSizeMb,
    MIN_PDF_MAX_SIZE_MB,
    MAX_PDF_MAX_SIZE_MB
  );
  const projectMaxPagesRaw = parseBoundedNumber(
    params.projectMaxPages,
    MIN_PDF_MAX_PAGES,
    MAX_PDF_MAX_PAGES
  );
  const projectMaxPages = projectMaxPagesRaw !== null ? Math.floor(projectMaxPagesRaw) : null;

  const maxSizeMb = projectMaxSizeMb ?? globalMaxSizeMb;
  const maxPages = projectMaxPages ?? globalMaxPages;
  const maxBytes = Math.round(maxSizeMb * 1024 * 1024);
  const targetBytes = computeOptimizationTargetBytes(maxBytes);
  const source: 'global' | 'project_override' =
    projectMaxSizeMb !== null || projectMaxPages !== null ? 'project_override' : 'global';

  return {
    maxSizeMb,
    maxBytes,
    targetBytes,
    maxPages,
    source,
    globalMaxSizeMb,
    globalMaxPages,
    projectMaxSizeMb,
    projectMaxPages,
  };
}

export interface ReplacedImageTelemetry {
  readonly page: number;
  readonly objectName: string;
  readonly imageClass: PdfImageClass;
  readonly originalPixelWidth: number;
  readonly originalPixelHeight: number;
  readonly originalEffectiveDpi: number;
  readonly newPixelWidth: number;
  readonly newPixelHeight: number;
  readonly newEffectiveDpi: number;
  readonly encoding: 'DCTDecode' | 'FlateDecode';
  readonly quality: number | null;
  readonly bytesBefore: number;
  readonly bytesAfter: number;
}

export interface DerivativeValidationResult {
  readonly passed: boolean;
  readonly pageCountEqual: boolean;
  readonly fontsEqual: boolean;
  readonly contentStreamsEqual: boolean;
  readonly extractedTextEqual: boolean;
  readonly underTargetBytes: boolean;
  readonly originalPageCount: number;
  readonly derivedPageCount: number;
  readonly originalFontCount: number;
  readonly derivedFontCount: number;
  readonly originalContentSha256: string;
  readonly derivedContentSha256: string;
  readonly failureReason: string | null;
}

export interface FileDerivativeRecord {
  readonly id: string;
  readonly projectId: string;
  readonly paperId: string;
  readonly originalRelPath: string;
  readonly originalSha256: string;
  readonly derivedSha256: string | null;
  readonly derivedRelPath: string | null;
  readonly originalSizeBytes: number;
  readonly derivedSizeBytes: number | null;
  readonly pageCount: number;
  readonly method: DerivativeMethod;
  readonly ladderRung: DownsampleLadderRungId | null;
  readonly targetMaxBytes: number;
  readonly paramsJson: string;
  readonly toolVersionsJson: string;
  readonly validationJson: string;
  readonly status: DerivativeStatus;
  readonly confirmedBy: string | null;
  readonly confirmedAt: string | null;
  readonly rejectionReason: string | null;
  readonly createdAt: string;
}

export interface WrongFileCheckInput {
  readonly pageCount: number;
  readonly maxPages?: number;
  readonly fileCheckStatus?: string | null;
  readonly fileCheckReasons?: readonly string[];
  readonly hasManualConfirm?: boolean;
  readonly allowWrongFileOverride?: boolean;
}

export function evaluateOversizedWrongFileFlag(input: WrongFileCheckInput): {
  readonly flagged: boolean;
  readonly hardBlocked: boolean;
  readonly reasons: readonly string[];
} {
  const maxPages = input.maxPages ?? DEFAULT_PDF_MAX_PAGES;
  const reasons: string[] = [];
  if (input.pageCount <= 0) reasons.push('PDF_ZERO_PAGES');
  if (input.pageCount > maxPages) reasons.push('PDF_EXCEEDS_MAX_PAGES');
  const checkReasons = input.fileCheckReasons ?? [];
  const hasMismatchSignal =
    input.fileCheckStatus === 'INVALID' ||
    checkReasons.includes('TITLE_MISMATCH') ||
    checkReasons.includes('TOC_DETECTED') ||
    checkReasons.includes('WRONG_FILE');
  if (hasMismatchSignal && !input.hasManualConfirm) {
    reasons.push('PDF_CHECK_FLAGGED_MISMATCH');
  }
  const hardBlocked = input.pageCount <= 0 || input.pageCount > maxPages;
  const flagged = hardBlocked || (reasons.length > 0 && !input.allowWrongFileOverride);
  return { flagged, hardBlocked, reasons };
}

export function classifyPdfImageObject(params: {
  readonly width: number;
  readonly height: number;
  readonly bitsPerComponent: number;
  readonly isImageMask: boolean;
  readonly isIndexedColorSpace: boolean;
  readonly sampledUniqueColors: number;
  readonly highContrastTransitionRatio: number;
}): PdfImageClass {
  if (params.isImageMask || params.width <= MIN_RESAMPLE_DIMENSION_PX || params.height <= MIN_RESAMPLE_DIMENSION_PX) {
    return 'SKIP';
  }
  if (params.bitsPerComponent === 1 || params.isIndexedColorSpace || params.sampledUniqueColors <= 64) {
    return 'LINE_ART';
  }
  if (params.highContrastTransitionRatio > 0.12) {
    return 'TEXT_OR_TABLE_RASTER';
  }
  return 'PHOTO';
}

export function resolveRungTargetDpi(
  imageClass: PdfImageClass,
  rung: DownsampleLadderRung
): number | null {
  if (imageClass === 'SKIP' || imageClass === 'LINE_ART') return null;
  if (imageClass === 'TEXT_OR_TABLE_RASTER') {
    return Math.max(rung.targetDpi, rung.textRasterMinDpi);
  }
  return rung.targetDpi;
}

export function computeResampledDimensions(params: {
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  readonly effectiveDpi: number;
  readonly targetDpi: number;
}): { readonly width: number; readonly height: number; readonly targetEffectiveDpi: number; readonly resized: boolean } {
  if (params.effectiveDpi <= params.targetDpi || params.effectiveDpi <= 0) {
    return {
      width: params.pixelWidth,
      height: params.pixelHeight,
      targetEffectiveDpi: params.effectiveDpi,
      resized: false,
    };
  }
  const scale = params.targetDpi / params.effectiveDpi;
  const width = Math.max(1, Math.round(params.pixelWidth * scale));
  const height = Math.max(1, Math.round(params.pixelHeight * scale));
  return {
    width,
    height,
    targetEffectiveDpi: Math.round(params.effectiveDpi * (width / params.pixelWidth)),
    resized: width < params.pixelWidth || height < params.pixelHeight,
  };
}
