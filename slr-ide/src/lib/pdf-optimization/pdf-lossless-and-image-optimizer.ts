import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  DEFAULT_PDF_MAX_BYTES,
  DEFAULT_PDF_MAX_PAGES,
  DOWNSAMPLE_LADDER,
  computeOptimizationTargetBytes,
  type DerivativeMethod,
  type DerivativeStatus,
  type DerivativeValidationResult,
  type DownsampleLadderRungId,
} from './pdf-optimization';
import { validateDerivedPdf } from './pdf-derivative-validator';
import {
  runImageDownsampleRung,
  runLosslessPdfPass,
  type ImageOptimizationStats,
} from './pdf-image-optimizer';

export interface OptimizeOversizedPdfResult {
  readonly status: Extract<DerivativeStatus, 'PENDING_CONFIRMATION' | 'FAILED_VALIDATION' | 'FLOOR_EXHAUSTED'>;
  readonly method: Exclude<DerivativeMethod, 'WRONG_FILE_CHECK'>;
  readonly ladderRung: DownsampleLadderRungId;
  readonly derivedPath: string | null;
  readonly derivedSha256: string | null;
  readonly derivedSizeBytes: number | null;
  readonly validation: DerivativeValidationResult;
  readonly imageStats: ImageOptimizationStats;
  readonly toolVersions: Record<string, string>;
}

function collectToolVersions(): Record<string, string> {
  return {
    node: process.versions.node,
    zlib: process.versions.zlib,
    vips: sharp.versions.vips,
    pdfLib: '1.17.1',
    sharp: '0.35.6',
    pdfjsDist: '6.5.438',
  };
}

function writeTempAndHash(tempPath: string, bytes: Uint8Array): { readonly sha256: string; readonly sizeBytes: number } {
  fs.mkdirSync(path.dirname(tempPath), { recursive: true });
  fs.writeFileSync(tempPath, bytes);
  return {
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    sizeBytes: bytes.byteLength,
  };
}

export async function optimizeOversizedPdfFile(params: {
  readonly originalPath: string;
  readonly derivedDir: string;
  readonly originalFileId: string;
  readonly targetBytes?: number;
  readonly maxPages?: number;
  readonly originalTextPages?: ReadonlyArray<{ readonly pageNumber: number; readonly textRaw: string }>;
  readonly extractPagesFn?: (filePath: string) => Promise<{
    readonly extractionFailed?: boolean;
    readonly pages: ReadonlyArray<{ readonly pageNumber: number; readonly textRaw: string }>;
  }>;
}): Promise<OptimizeOversizedPdfResult> {
  const targetBytes =
    typeof params.targetBytes === 'number' && params.targetBytes > 0
      ? params.targetBytes
      : computeOptimizationTargetBytes(DEFAULT_PDF_MAX_BYTES);
  const maxPages =
    typeof params.maxPages === 'number' && params.maxPages > 0
      ? params.maxPages
      : DEFAULT_PDF_MAX_PAGES;

  const originalBytes = fs.readFileSync(params.originalPath);
  const toolVersions = collectToolVersions();
  const tempPath = path.join(params.derivedDir, `${params.originalFileId}.${process.pid}.${Date.now()}.tmp.pdf`);
  const emptyStats: ImageOptimizationStats = {
    totalImages: 0,
    downsampledImages: 0,
    lineArtKeptLossless: 0,
    textTableFloored150Dpi: 0,
    skippedImages: 0,
    replacedImages: [],
  };

  try {
    const losslessBytes = await runLosslessPdfPass(originalBytes);
    const losslessMeta = writeTempAndHash(tempPath, losslessBytes);
    const losslessVal = await validateDerivedPdf({
      originalPath: params.originalPath,
      derivedPath: tempPath,
      targetBytes,
      maxPages,
      originalTextPages: params.originalTextPages,
      extractPagesFn: params.extractPagesFn,
    });

    const coreGatesPass = (v: DerivativeValidationResult) =>
      v.pageCountEqual && v.fontsEqual && v.contentStreamsEqual && v.extractedTextEqual;

    if (!coreGatesPass(losslessVal)) {
      fs.rmSync(tempPath, { force: true });
      return {
        status: 'FAILED_VALIDATION',
        method: 'NODE_LOSSLESS',
        ladderRung: 'LOSSLESS',
        derivedPath: null,
        derivedSha256: null,
        derivedSizeBytes: losslessMeta.sizeBytes,
        validation: losslessVal,
        imageStats: emptyStats,
        toolVersions,
      };
    }

    if (losslessVal.passed && losslessMeta.sizeBytes <= targetBytes) {
      const finalPath = path.join(
        params.derivedDir,
        `${params.originalFileId}_${losslessMeta.sha256.slice(0, 12)}.pdf`
      );
      fs.renameSync(tempPath, finalPath);
      return {
        status: 'PENDING_CONFIRMATION',
        method: 'NODE_LOSSLESS',
        ladderRung: 'LOSSLESS',
        derivedPath: finalPath,
        derivedSha256: losslessMeta.sha256,
        derivedSizeBytes: losslessMeta.sizeBytes,
        validation: losslessVal,
        imageStats: emptyStats,
        toolVersions,
      };
    }

    let lastVal = losslessVal;
    let lastSize = losslessMeta.sizeBytes;
    let lastStats = emptyStats;
    let lastRung: DownsampleLadderRungId = 'LOSSLESS';

    for (const rung of DOWNSAMPLE_LADDER) {
      lastRung = rung.id;
      const { pdfBytes, stats } = await runImageDownsampleRung(losslessBytes, rung);
      lastStats = stats;
      const meta = writeTempAndHash(tempPath, pdfBytes);
      lastSize = meta.sizeBytes;
      const val = await validateDerivedPdf({
        originalPath: params.originalPath,
        derivedPath: tempPath,
        targetBytes,
        maxPages,
        originalTextPages: params.originalTextPages,
        extractPagesFn: params.extractPagesFn,
      });
      lastVal = val;

      if (!coreGatesPass(val)) {
        fs.rmSync(tempPath, { force: true });
        return {
          status: 'FAILED_VALIDATION',
          method: 'NODE_IMAGE_DOWNSAMPLE',
          ladderRung: rung.id,
          derivedPath: null,
          derivedSha256: null,
          derivedSizeBytes: meta.sizeBytes,
          validation: val,
          imageStats: stats,
          toolVersions,
        };
      }

      if (val.passed && meta.sizeBytes <= targetBytes) {
        const finalPath = path.join(
          params.derivedDir,
          `${params.originalFileId}_${meta.sha256.slice(0, 12)}.pdf`
        );
        fs.renameSync(tempPath, finalPath);
        return {
          status: 'PENDING_CONFIRMATION',
          method: 'NODE_IMAGE_DOWNSAMPLE',
          ladderRung: rung.id,
          derivedPath: finalPath,
          derivedSha256: meta.sha256,
          derivedSizeBytes: meta.sizeBytes,
          validation: val,
          imageStats: stats,
          toolVersions,
        };
      }
    }

    fs.rmSync(tempPath, { force: true });
    return {
      status: 'FLOOR_EXHAUSTED',
      method: 'NODE_IMAGE_DOWNSAMPLE',
      ladderRung: lastRung,
      derivedPath: null,
      derivedSha256: null,
      derivedSizeBytes: lastSize,
      validation: lastVal,
      imageStats: lastStats,
      toolVersions,
    };
  } finally {
    if (fs.existsSync(tempPath)) {
      try {
        fs.rmSync(tempPath, { force: true });
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}
