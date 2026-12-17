import fs from 'node:fs';
import path from 'node:path';
import { assembleFullTextForPrompt } from '@/domain/fulltext/fulltext-rules';
import type { CanonicalRecord } from '@/domain/identification/types';
import {
  OPTIMIZATION_TARGET_BYTES,
  PRE_SEND_MAX_BYTES,
  PRE_SEND_MAX_PAGES,
} from '@/domain/fulltext/pdf-optimization';
import type { TechnicalErrorCode } from '@/domain/screening/types';
import type { InteractionsPdfInput } from '@/domain/screening/interactions-request-builder';
import { getResolvedPdfRoot, isAllowedPdfSubpath } from './pdf-storage-config';
import type { ScreeningUseCaseDeps } from './screening-dto';
import { buildLatestEligibleFileMap, findLatestEligibleFileByRecord } from './run-stage-helper';

export function resolveEligiblePdfPathOnDisk(relativePath: string): string | null {
  if (!relativePath || path.isAbsolute(relativePath)) {
    return null;
  }
  const normalizedRel = relativePath.replace(/\\/g, '/');
  if (!isAllowedPdfSubpath(normalizedRel)) {
    return null;
  }
  const pdfRoot = getResolvedPdfRoot();
  const absTarget = path.resolve(pdfRoot, normalizedRel);
  const relFromRoot = path.relative(pdfRoot, absTarget);
  if (relFromRoot.startsWith('..') || path.isAbsolute(relFromRoot)) {
    return null;
  }
  if (!fs.existsSync(absTarget)) {
    return null;
  }
  try {
    const realPdfRoot = fs.realpathSync(pdfRoot);
    const realTarget = fs.realpathSync(absTarget);
    const relFromRealRoot = path.relative(realPdfRoot, realTarget);
    if (relFromRealRoot.startsWith('..') || path.isAbsolute(relFromRealRoot)) {
      return null;
    }
    const stat = fs.statSync(absTarget);
    if (!stat.isFile()) {
      return null;
    }
    fs.accessSync(absTarget, fs.constants.R_OK);
    return absTarget;
  } catch {
    return null;
  }
}

export function filterRecordsByPdfOnDisk(
  deps: Pick<ScreeningUseCaseDeps, 'fulltexts'>,
  projectId: string,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4',
  records: CanonicalRecord[]
): {
  readonly presentRecords: CanonicalRecord[];
  readonly missingPdfSkippedCount: number;
} {
  if (stage === 'STAGE_1' || records.length === 0) {
    return { presentRecords: records, missingPdfSkippedCount: 0 };
  }
  const eligibleFiles = buildLatestEligibleFileMap(deps, projectId);
  const presentRecords: CanonicalRecord[] = [];
  let missingPdfSkippedCount = 0;
  for (const r of records) {
    const f = eligibleFiles.get(r.id);
    if (f && resolveEligiblePdfPathOnDisk(f.relativePath) !== null) {
      presentRecords.push(r);
    } else {
      missingPdfSkippedCount += 1;
    }
  }
  return { presentRecords, missingPdfSkippedCount };
}

export function loadRecordPdfDocument(
  deps: Pick<ScreeningUseCaseDeps, 'fulltexts' | 'fileDerivatives'>,
  projectId: string,
  recordId: string,
  options?: { readonly textOnlyProvider?: boolean }
): {
  readonly pdfDocument: InteractionsPdfInput | null;
  readonly isEligible: boolean;
  readonly reason?: 'MISSING_ON_DISK';
  readonly exceedsLimits: boolean;
  readonly limitReason?: string;
  readonly limitErrorCode?: TechnicalErrorCode;
  readonly pageCount: number;
} {
  const latestFile = findLatestEligibleFileByRecord(deps, projectId, recordId);
  if (!latestFile) {
    return {
      pdfDocument: null,
      isEligible: false,
      exceedsLimits: false,
      pageCount: 0,
    };
  }

  const pages = deps.fulltexts.listFileTextsByFile(projectId, latestFile.id);
  const rawPageCount = pages.length > 0 ? pages.length : latestFile.pageCount;
  const pageCount = rawPageCount === null ? 0 : rawPageCount;
  const textOnly = Boolean(options?.textOnlyProvider);

  if (!textOnly && rawPageCount !== null && (pageCount > PRE_SEND_MAX_PAGES || (pageCount === 0 && latestFile.sizeBytes > PRE_SEND_MAX_BYTES))) {
    return {
      pdfDocument: null,
      isEligible: true,
      exceedsLimits: true,
      limitErrorCode: pageCount > PRE_SEND_MAX_PAGES ? 'PDF_WRONG_FILE' : 'PDF_EXTRACTION_FAILED',
      limitReason: `PDF page count invalid for model submission (${pageCount} pages; allowed 1–${PRE_SEND_MAX_PAGES}).`,
      pageCount,
    };
  }

  let selectedRelPath = latestFile.relativePath;
  let selectedSizeBytes = latestFile.sizeBytes;
  let selectedSha256 = latestFile.fileSha256;
  let derivativeId: string | null = null;

  if (!textOnly && latestFile.sizeBytes > PRE_SEND_MAX_BYTES) {
    const confirmed = deps.fileDerivatives?.findConfirmedDerivativeForFile(
      projectId,
      latestFile.id,
      latestFile.fileSha256
    );
    if (
      confirmed &&
      confirmed.derivedRelPath &&
      confirmed.derivedSha256 &&
      typeof confirmed.derivedSizeBytes === 'number' &&
      confirmed.derivedSizeBytes <= OPTIMIZATION_TARGET_BYTES &&
      resolveEligiblePdfPathOnDisk(confirmed.derivedRelPath) !== null
    ) {
      selectedRelPath = confirmed.derivedRelPath;
      selectedSizeBytes = confirmed.derivedSizeBytes;
      selectedSha256 = confirmed.derivedSha256;
      derivativeId = confirmed.id;
    } else {
      const latestDeriv = deps.fileDerivatives?.findLatestDerivativeForFile(projectId, latestFile.id);
      const isFloor = latestDeriv?.status === 'FLOOR_EXHAUSTED';
      return {
        pdfDocument: null,
        isEligible: true,
        exceedsLimits: true,
        limitErrorCode: isFloor ? 'PDF_LIMIT_EXCEEDED_AFTER_OPTIMIZATION' : 'PDF_LIMIT_EXCEEDED',
        limitReason: isFloor
          ? `PDF remains above ${OPTIMIZATION_TARGET_BYTES} B after floor optimization (${latestFile.sizeBytes} bytes, ${pageCount} pages).`
          : `PDF exceeds limit (${latestFile.sizeBytes} bytes, ${pageCount} pages; max 50 MiB, 1,000 pages).`,
        pageCount,
      };
    }
  }

  const absPath = resolveEligiblePdfPathOnDisk(selectedRelPath);
  if (!absPath && (!textOnly || pages.length === 0)) {
    return {
      pdfDocument: null,
      isEligible: false,
      reason: 'MISSING_ON_DISK',
      exceedsLimits: false,
      pageCount,
    };
  }

  const INLINE_THRESHOLD_BYTES = 20 * 1024 * 1024; // 20 MB
  const mode = !textOnly && selectedSizeBytes <= INLINE_THRESHOLD_BYTES ? 'inline' : 'files';

  let base64Data: string | undefined;
  if (mode === 'inline' && absPath) {
    try {
      base64Data = fs.readFileSync(absPath).toString('base64');
    } catch {
      return {
        pdfDocument: null,
        isEligible: false,
        reason: 'MISSING_ON_DISK',
        exceedsLimits: false,
        pageCount,
      };
    }
  }

  const pdfDocument: InteractionsPdfInput = {
    mode,
    mimeType: 'application/pdf',
    base64Data,
    filePath: mode === 'files' ? (absPath ?? selectedRelPath) : selectedRelPath,
    sha256Hex: selectedSha256,
    sizeBytes: selectedSizeBytes,
    extractedText: assembleFullTextForPrompt(pages),
    derivativeId,
    originalFileSha256: latestFile.fileSha256,
    uploadedFileSha256: selectedSha256,
  };

  return { pdfDocument, isEligible: true, exceedsLimits: false, pageCount };
}
