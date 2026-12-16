import fs from 'node:fs';
import {
  OPTIMIZATION_TARGET_BYTES,
  PRE_SEND_MAX_PAGES,
  type DerivativeValidationResult,
} from '@/domain/fulltext/pdf-optimization';
import { extractPdfWithWorker } from './pdf-text-extractor';
import { inspectPdfStructure } from './pdf-structure-inspector';

export interface ValidateDerivedPdfInput {
  readonly originalPath: string;
  readonly derivedPath: string;
  readonly originalTextPages?: ReadonlyArray<{ readonly pageNumber: number; readonly textRaw: string }>;
  readonly extractPagesFn?: (filePath: string) => Promise<{
    readonly extractionFailed?: boolean;
    readonly pages: ReadonlyArray<{ readonly pageNumber: number; readonly textRaw: string }>;
  }>;
}

export async function validateDerivedPdf(
  input: ValidateDerivedPdfInput
): Promise<DerivativeValidationResult> {
  const extract = input.extractPagesFn ?? extractPdfWithWorker;
  const origBytes = fs.readFileSync(input.originalPath);
  const derivedBytes = fs.readFileSync(input.derivedPath);

  const origStruct = await inspectPdfStructure(origBytes);
  const derivedStruct = await inspectPdfStructure(derivedBytes);

  const pageCountEqual =
    origStruct.pageCount === derivedStruct.pageCount &&
    origStruct.pageCount >= 1 &&
    origStruct.pageCount <= PRE_SEND_MAX_PAGES;
  const fontsEqual =
    JSON.stringify(origStruct.fonts) === JSON.stringify(derivedStruct.fonts);
  const contentStreamsEqual =
    origStruct.contentSha256 === derivedStruct.contentSha256;

  const origPages = input.originalTextPages && input.originalTextPages.length === origStruct.pageCount
    ? input.originalTextPages
    : (await extract(input.originalPath)).pages;
  const derivedExtracted = await extract(input.derivedPath);
  const derivedPages = derivedExtracted.pages;

  const extractedTextEqual =
    !derivedExtracted.extractionFailed &&
    derivedPages.length === origPages.length &&
    derivedPages.length === origStruct.pageCount &&
    origPages.every((origP, idx) => derivedPages[idx]?.textRaw === origP.textRaw);

  const underTargetBytes = derivedBytes.byteLength <= OPTIMIZATION_TARGET_BYTES;

  const failures: string[] = [];
  if (!pageCountEqual) failures.push(`Page count mismatch (${origStruct.pageCount} vs ${derivedStruct.pageCount})`);
  if (!fontsEqual) failures.push('Font descriptors or embedded font streams differ');
  if (!contentStreamsEqual) failures.push('Decoded content streams differ');
  if (!extractedTextEqual) failures.push('Per-page extracted text differs');
  if (!underTargetBytes) failures.push(`Derived size ${derivedBytes.byteLength} exceeds ${OPTIMIZATION_TARGET_BYTES} B`);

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
