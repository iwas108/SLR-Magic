import fs from 'node:fs';
import path from 'node:path';
import type { FulltextRepositoryPort } from '@/application/ports/fulltext-ports';
import type {
  QuoteVerificationRecord,
  QuoteVerificationRepositoryPort,
  RawStageResultForReverify,
} from '@/application/ports/quote-verification-ports';
import {
  assertIsolatedPdfRootConfigured,
  getResolvedPdfRoot,
} from '@/application/use-cases/pdf-storage-config';
import { normalizeTextForQuoteMatch } from '@/domain/screening/quote-verifier';
import type { QuoteCheckResult } from '@/domain/screening/types';
import {
  CURRENT_EXTRACTOR_VERSION,
  type ReverifyFailureItem,
} from './quote-reverification-types';

export function resolveDiskPdfPath(relativePath: string): string | null {
  if (path.isAbsolute(relativePath)) return null;
  if (assertIsolatedPdfRootConfigured()) return null;
  const abs = path.resolve(getResolvedPdfRoot(), relativePath.replace(/\\/g, '/'));
  return fs.existsSync(abs) ? abs : null;
}

export function buildMonotonicCreatedAt(previousCreatedAt: string): string {
  const prevMs = Date.parse(previousCreatedAt);
  const nextMs = Number.isFinite(prevMs) ? prevMs + 1 : Date.now();
  return new Date(nextMs).toISOString();
}

export function buildUpdatedDerivedJson(
  previousDerivedJson: string,
  needsHuman: boolean,
  needsHumanReasons: readonly string[],
  quoteChecks: readonly QuoteCheckResult[]
): string {
  try {
    const parsed = JSON.parse(previousDerivedJson) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return JSON.stringify({ ...parsed, needsHuman, needsHumanReasons, quoteChecks });
    }
  } catch {
    // Fall back to minimal derived object when prior JSON is malformed
  }
  return JSON.stringify({ needsHuman, needsHumanReasons, quoteChecks });
}

export async function ensurePagesForReverify(params: {
  readonly projectId: string;
  readonly storedFile: { readonly id: string; readonly fileName: string; readonly relativePath: string };
  readonly recordId: string;
  readonly isDryRun: boolean;
  readonly fulltexts: FulltextRepositoryPort;
  readonly processedFiles: Set<string>;
  readonly dryRunMemoryV2Cache: Map<string, ReadonlyArray<{ readonly pageNumber: number; readonly textRaw: string }>>;
  readonly failures: ReverifyFailureItem[];
  readonly extractPdfPages?: (
    absPath: string
  ) => Promise<{ pages: ReadonlyArray<{ pageNumber: number; textRaw: string }> }>;
}): Promise<{
  readonly pages: ReadonlyArray<{ readonly pageNumber: number; readonly text: string }>;
  readonly usedExtractorVersion: number;
  readonly isFallback: boolean;
  readonly hasV2Text: boolean;
}> {
  const { projectId, storedFile, recordId, isDryRun, fulltexts, processedFiles, dryRunMemoryV2Cache, failures, extractPdfPages } = params;

  if (!processedFiles.has(storedFile.id)) {
    processedFiles.add(storedFile.id);
    const existingV2 = fulltexts.listFileTextsByFile(projectId, storedFile.id, CURRENT_EXTRACTOR_VERSION);
    if (existingV2.length === 0 && extractPdfPages) {
      const diskPath = resolveDiskPdfPath(storedFile.relativePath);
      if (!diskPath) {
        failures.push({ fileId: storedFile.id, recordId, filename: storedFile.fileName, reason: 'missing on disk' });
      } else {
        try {
          const extracted = await extractPdfPages(diskPath);
          if (extracted.pages.length > 0) {
            if (isDryRun) {
              dryRunMemoryV2Cache.set(storedFile.id, extracted.pages);
            } else {
              const now = new Date().toISOString();
              fulltexts.insertFileTexts(
                projectId,
                extracted.pages.map((p) => ({
                  id: `${storedFile.id}-p${p.pageNumber}-v2`,
                  projectId,
                  fileId: storedFile.id,
                  pageNumber: p.pageNumber,
                  textRaw: p.textRaw,
                  textNorm: normalizeTextForQuoteMatch(p.textRaw),
                  extractorVersion: CURRENT_EXTRACTOR_VERSION,
                  createdAt: now,
                }))
              );
            }
          } else {
            failures.push({ fileId: storedFile.id, recordId, filename: storedFile.fileName, reason: 'no text layer' });
          }
        } catch {
          failures.push({ fileId: storedFile.id, recordId, filename: storedFile.fileName, reason: 'extraction error' });
        }
      }
    }
  }

  const dbV2 = fulltexts.listFileTextsByFile(projectId, storedFile.id, CURRENT_EXTRACTOR_VERSION);
  const memV2 = isDryRun ? dryRunMemoryV2Cache.get(storedFile.id) : undefined;
  const hasV2Text = dbV2.length > 0 || Boolean(memV2 && memV2.length > 0);

  if (dbV2.length > 0) {
    return {
      pages: dbV2.map((p) => ({ pageNumber: p.pageNumber, text: p.textRaw })),
      usedExtractorVersion: CURRENT_EXTRACTOR_VERSION,
      isFallback: false,
      hasV2Text,
    };
  }
  if (memV2 && memV2.length > 0) {
    return {
      pages: memV2.map((p) => ({ pageNumber: p.pageNumber, text: p.textRaw })),
      usedExtractorVersion: CURRENT_EXTRACTOR_VERSION,
      isFallback: false,
      hasV2Text,
    };
  }

  const v1Texts = fulltexts.listFileTextsByFile(projectId, storedFile.id, 1);
  if (v1Texts.length > 0) {
    return {
      pages: v1Texts.map((p) => ({ pageNumber: p.pageNumber, text: p.textRaw })),
      usedExtractorVersion: 1,
      isFallback: true,
      hasV2Text: false,
    };
  }
  return { pages: [], usedExtractorVersion: 1, isFallback: false, hasV2Text: false };
}

export function backfillV1VerificationsIfMissing(
  quoteRepo: QuoteVerificationRepositoryPort,
  projectId: string,
  sr: RawStageResultForReverify,
  oldQuoteChecks: readonly QuoteCheckResult[]
): void {
  const existingV1 = quoteRepo.findVerificationsForStageResult(projectId, sr.id, 1);
  if (existingV1.length > 0 || oldQuoteChecks.length === 0) return;

  const v1RowsToSave: Array<Omit<QuoteVerificationRecord, 'id' | 'createdAt'>> = [];
  const quoteIndexByCriterion = new Map<string, number>();
  for (const chk of oldQuoteChecks) {
    if (!chk.quote) continue;
    const prevIdx = quoteIndexByCriterion.get(chk.criterionCode);
    const idx = typeof prevIdx === 'number' ? prevIdx : 0;
    quoteIndexByCriterion.set(chk.criterionCode, idx + 1);
    v1RowsToSave.push({
      projectId,
      stageResultId: sr.id,
      criterionCode: chk.criterionCode,
      quoteIndex: idx,
      verifierVersion: 1,
      extractorVersion: 1,
      matchType: chk.matchType,
      quoteVerified: chk.quoteVerified,
      similarityScore: chk.similarityScore,
      page: chk.page ?? null,
      matchStart: chk.matchStart ?? null,
      matchEnd: chk.matchEnd ?? null,
    });
  }
  if (v1RowsToSave.length > 0) {
    quoteRepo.saveVerifications(projectId, v1RowsToSave);
  }
}

export function hasStageResultChanged(
  sr: RawStageResultForReverify,
  needsHuman: boolean,
  existingReasons: readonly string[],
  updatedReasons: readonly string[],
  oldQuoteChecks: readonly QuoteCheckResult[],
  newQuoteChecks: readonly QuoteCheckResult[]
): boolean {
  if ((sr.needsHuman === 1) !== needsHuman) return true;
  if (existingReasons.length !== updatedReasons.length) return true;
  for (let i = 0; i < existingReasons.length; i += 1) {
    if (existingReasons[i] !== updatedReasons[i]) return true;
  }
  return JSON.stringify(oldQuoteChecks) !== JSON.stringify(newQuoteChecks);
}
