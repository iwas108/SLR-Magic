import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertIsolatedPdfRootConfigured,
  getResolvedPdfRoot,
} from './pdf-storage-config';
import type { FulltextRepositoryPort } from '../ports/fulltext-ports';
import type { AuditEventRepositoryPort } from '@/application/ports';
import type { StoredFile } from '@/domain/fulltext/fulltext-rules';
import { selectActiveFileForRecord } from '@/domain/fulltext/active-file-selection';
import { normalizeTextForQuoteMatch } from '@/domain/screening/quote-verifier';
import { ok, type Result } from '@/domain/shared/result';
import { CURRENT_EXTRACTOR_VERSION } from './quote-reverification-types';

export interface FulltextReextractDeps {
  readonly fulltexts: FulltextRepositoryPort;
  readonly auditEvents?: AuditEventRepositoryPort;
  readonly extractPdfPages?: (
    absPath: string
  ) => Promise<{ pages: ReadonlyArray<{ pageNumber: number; textRaw: string }> }>;
}

import {
  type ReextractV2PreviewDto,
  type ReextractV2FileTokenReport,
  type ReextractV2FailureReason,
  type ReextractV2FailureItem,
  type ReextractV2ResultDto,
  computeTextTokenStats,
  buildFileTokenReport,
} from './fulltext-reextract-types';

export type {
  ReextractV2PreviewDto,
  ReextractV2FileTokenReport,
  ReextractV2FailureReason,
  ReextractV2FailureItem,
  ReextractV2ResultDto,
};
export { computeTextTokenStats };

function resolveDiskPdfPath(relativePath: string): string | null {
  if (path.isAbsolute(relativePath)) return null;
  const isolationError = assertIsolatedPdfRootConfigured();
  if (isolationError) return null;
  const pdfRoot = getResolvedPdfRoot();
  const abs = path.resolve(pdfRoot, relativePath.replace(/\\/g, '/'));
  if (!fs.existsSync(abs)) return null;
  return abs;
}

function findRecordsWithActiveV2(
  deps: FulltextReextractDeps,
  projectId: string,
  files: readonly StoredFile[],
  v2FileIds: Set<string>
): Set<string> {
  const decisions = deps.fulltexts.listFileCheckDecisions
    ? deps.fulltexts.listFileCheckDecisions(projectId)
    : [];
  const decisionByFileId = new Map(decisions.map((d) => [d.fileId, d]));

  const filesByRecordId = new Map<string, StoredFile[]>();
  for (const f of files) {
    const arr = filesByRecordId.get(f.recordId);
    if (arr) arr.push(f);
    else filesByRecordId.set(f.recordId, [f]);
  }

  const recordsWithActiveV2 = new Set<string>();
  for (const [recId, recFiles] of filesByRecordId) {
    const active = selectActiveFileForRecord({
      recordId: recId,
      files: recFiles,
      getFileDecision: (id) => decisionByFileId.get(id),
    });
    if (active) {
      const hasV2 =
        deps.fulltexts.listFileIdsWithV2Text !== undefined
          ? v2FileIds.has(active.id)
          : deps.fulltexts.listFileTextsByFile(projectId, active.id, CURRENT_EXTRACTOR_VERSION).length > 0;
      if (hasV2) {
        recordsWithActiveV2.add(recId);
      }
    }
  }
  return recordsWithActiveV2;
}

export async function previewReextractFullTextsV2(
  deps: FulltextReextractDeps,
  projectId: string
): Promise<Result<ReextractV2PreviewDto>> {
  const files = deps.fulltexts.listFiles(projectId);
  let filesAlreadyV2 = 0;
  let filesNeedingV2 = 0;
  const needingV2Files: Array<{
    fileId: string;
    recordId: string;
    fileName: string;
  }> = [];

  const v2FileIds = deps.fulltexts.listFileIdsWithV2Text
    ? deps.fulltexts.listFileIdsWithV2Text(projectId)
    : new Set<string>();

  const recordsWithActiveV2 = findRecordsWithActiveV2(deps, projectId, files, v2FileIds);

  for (const f of files) {
    const hasV2 =
      deps.fulltexts.listFileIdsWithV2Text !== undefined
        ? v2FileIds.has(f.id)
        : deps.fulltexts.listFileTextsByFile(projectId, f.id, CURRENT_EXTRACTOR_VERSION).length > 0;
    if (hasV2 || recordsWithActiveV2.has(f.recordId)) {
      filesAlreadyV2 += 1;
    } else {
      filesNeedingV2 += 1;
      needingV2Files.push({
        fileId: f.id,
        recordId: f.recordId,
        fileName: f.fileName,
      });
    }
  }

  return ok({
    totalAttachedFiles: files.length,
    filesNeedingV2,
    filesAlreadyV2,
    needingV2Files,
  });
}

export async function reextractFullTextsV2(
  deps: FulltextReextractDeps,
  projectId: string,
  options?: {
    readonly offset?: number;
    readonly limit?: number;
    readonly shouldCancel?: () => boolean;
    readonly onProgress?: (done: number, total: number) => void;
  }
): Promise<Result<ReextractV2ResultDto>> {
  const allFiles = deps.fulltexts.listFiles(projectId);
  const start = typeof options?.offset === 'number' && options.offset > 0 ? options.offset : 0;
  const files =
    typeof options?.limit === 'number' && options.limit > 0
      ? allFiles.slice(start, start + options.limit)
      : allFiles.slice(start);

  let reextractedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const failures: ReextractV2FailureItem[] = [];
  const fileReports: ReextractV2FileTokenReport[] = [];
  const total = files.length;

  const v2FileIds = deps.fulltexts.listFileIdsWithV2Text
    ? deps.fulltexts.listFileIdsWithV2Text(projectId)
    : new Set<string>();
  const recordsWithActiveV2 = findRecordsWithActiveV2(deps, projectId, allFiles, v2FileIds);

  for (let i = 0; i < files.length; i++) {
    if (options?.shouldCancel?.()) break;
    const file = files[i]!;
    const v1Pages = deps.fulltexts.listFileTextsByFile(projectId, file.id, 1);
    const existingV2 = deps.fulltexts.listFileTextsByFile(
      projectId,
      file.id,
      CURRENT_EXTRACTOR_VERSION
    );
    if (existingV2.length > 0) {
      skippedCount += 1;
      fileReports.push(buildFileTokenReport(file.id, file.fileName, v1Pages, existingV2));
      options?.onProgress?.(i + 1, total);
      continue;
    }

    if (recordsWithActiveV2.has(file.recordId)) {
      skippedCount += 1;
      options?.onProgress?.(i + 1, total);
      continue;
    }

    if (!deps.extractPdfPages) {
      failedCount += 1;
      failures.push({ fileId: file.id, recordId: file.recordId, fileName: file.fileName, reason: 'extraction error' });
      options?.onProgress?.(i + 1, total);
      continue;
    }

    const diskPath = resolveDiskPdfPath(file.relativePath);
    if (!diskPath) {
      failedCount += 1;
      failures.push({ fileId: file.id, recordId: file.recordId, fileName: file.fileName, reason: 'missing on disk' });
      options?.onProgress?.(i + 1, total);
      continue;
    }

    try {
      const extracted = await deps.extractPdfPages(diskPath);
      if (extracted.pages.length === 0) {
        failedCount += 1;
        failures.push({ fileId: file.id, recordId: file.recordId, fileName: file.fileName, reason: 'no text layer' });
        options?.onProgress?.(i + 1, total);
        continue;
      }

      const now = new Date().toISOString();
      const pageTexts = extracted.pages.map((p) => ({
        id: `${file.id}-p${p.pageNumber}-v2`,
        projectId,
        fileId: file.id,
        pageNumber: p.pageNumber,
        textRaw: p.textRaw,
        textNorm: normalizeTextForQuoteMatch(p.textRaw),
        extractorVersion: CURRENT_EXTRACTOR_VERSION,
        createdAt: now,
      }));

      deps.fulltexts.insertFileTexts(projectId, pageTexts);
      if (extracted.pages.length > 0 && extracted.pages.length !== file.pageCount) {
        deps.fulltexts.updateFilePageCount?.(projectId, file.id, extracted.pages.length);
      }
      reextractedCount += 1;
      fileReports.push(buildFileTokenReport(file.id, file.fileName, v1Pages, pageTexts));
    } catch {
      failedCount += 1;
      failures.push({ fileId: file.id, recordId: file.recordId, fileName: file.fileName, reason: 'extraction error' });
    }
    options?.onProgress?.(i + 1, total);
  }

  const outliers = fileReports.filter((r) => r.isOutlier);

  if (deps.auditEvents) {
    deps.auditEvents.insertProjectScoped(projectId, {
      id: randomUUID(),
      eventType: 'FULLTEXT_REEXTRACTED_V2',
      entityType: 'project',
      entityId: projectId,
      payloadJson: JSON.stringify({
        totalFiles: allFiles.length,
        processedCount: files.length,
        reextractedCount,
        skippedCount,
        failedCount,
        failures,
        outlierCount: outliers.length,
        extractorVersion: CURRENT_EXTRACTOR_VERSION,
      }),
      createdAt: new Date().toISOString(),
    });
  }

  return ok({
    totalFiles: allFiles.length,
    processedCount: files.length,
    reextractedCount,
    skippedCount,
    failedCount,
    failures,
    fileReports,
    outliers,
  });
}

