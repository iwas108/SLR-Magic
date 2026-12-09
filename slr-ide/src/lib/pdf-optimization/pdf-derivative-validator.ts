import fs from 'node:fs';
import {
  DEFAULT_PDF_MAX_BYTES,
  DEFAULT_PDF_MAX_PAGES,
  computeOptimizationTargetBytes,
  type DerivativeValidationResult,
} from './pdf-optimization';
import { inspectPdfStructure } from './pdf-structure-inspector';
import { extractPdfPagesNode } from './pdf-text-extractor';

export interface ValidateDerivedPdfInput {
  readonly originalPath: string;
  readonly derivedPath: string;
  readonly targetBytes?: number;
  readonly maxPages?: number;
  readonly originalTextPages?: ReadonlyArray<{ readonly pageNumber: number; readonly textRaw: string }>;
  readonly extractPagesFn?: (filePath: string) => Promise<{
    readonly extractionFailed?: boolean;
    readonly pages: ReadonlyArray<{ readonly pageNumber: number; readonly textRaw: string }>;
  }>;
}

export async function validateDerivedPdf(
  input: ValidateDerivedPdfInput
): Promise<DerivativeValidationResult> {
  const targetBytes =
    typeof input.targetBytes === 'number' && input.targetBytes > 0
      ? input.targetBytes
      : computeOptimizationTargetBytes(DEFAULT_PDF_MAX_BYTES);
  const maxPages =
    typeof input.maxPages === 'number' && input.maxPages > 0
      ? input.maxPages
      : DEFAULT_PDF_MAX_PAGES;
  const extract = input.extractPagesFn ?? extractPdfPagesNode;

  const origBytes = fs.readFileSync(input.originalPath);
  const derivedBytes = fs.readFileSync(input.derivedPath);

  const origStruct = await inspectPdfStructure(origBytes);
  const derivedStruct = await inspectPdfStructure(derivedBytes);

  const pageCountEqual =
    origStruct.pageCount === derivedStruct.pageCount &&
    origStruct.pageCount >= 1 &&
    origStruct.pageCount <= maxPages;
  const fontsEqual =
    JSON.stringify(origStruct.fonts) === JSON.stringify(derivedStruct.fonts);
  const contentStreamsEqual =
    origStruct.contentSha256 === derivedStruct.contentSha256;

  const origExtracted =
    input.originalTextPages && input.originalTextPages.length === origStruct.pageCount
      ? { extractionFailed: false, pages: input.originalTextPages }
      : await extract(input.originalPath);
  const origPages = origExtracted.pages;
  const derivedExtracted = await extract(input.derivedPath);
  const derivedPages = derivedExtracted.pages;

  const extractedTextEqual =
    !origExtracted.extractionFailed &&
    !derivedExtracted.extractionFailed &&
    derivedPages.length === origPages.length &&
    derivedPages.length === origStruct.pageCount &&
    origPages.every((origP, idx) => derivedPages[idx]?.textRaw === origP.textRaw);

  const underTargetBytes = derivedBytes.byteLength <= targetBytes;

  const failures: string[] = [];
  if (!pageCountEqual) {
    if (origStruct.pageCount !== derivedStruct.pageCount) {
      failures.push(`Page count mismatch (${origStruct.pageCount} vs ${derivedStruct.pageCount})`);
    } else if (origStruct.pageCount < 1) {
      failures.push(`PDF page count is invalid (${origStruct.pageCount})`);
    } else {
      failures.push(`PDF has ${origStruct.pageCount} pages, exceeding limit ${maxPages}`);
    }
  }
  if (!fontsEqual) failures.push('Font descriptors or embedded font streams differ');
  if (!contentStreamsEqual) failures.push('Decoded content streams differ');
  if (!extractedTextEqual) failures.push('Per-page extracted text differs');
  if (!underTargetBytes) failures.push(`Derived size ${derivedBytes.byteLength} exceeds ${targetBytes} B`);

  return {
    passed: pageCountEqual && fontsEqual && contentStreamsEqual && extractedTextEqual && underTargetBytes,
    pageCountEqual,
    fontsEqual,
    contentStreamsEqual,
    extractedTextEqual,
    underTargetBytes,
    originalPageCount: origStruct.pageCount,
    derivedPageCount: derivedStruct.pageCount,
    originalFontCount: origStruct.fonts.length,
    derivedFontCount: derivedStruct.fonts.length,
    originalContentSha256: origStruct.contentSha256,
    derivedContentSha256: derivedStruct.contentSha256,
    failureReason: failures.length > 0 ? failures.join('; ') : null,
  };
}
