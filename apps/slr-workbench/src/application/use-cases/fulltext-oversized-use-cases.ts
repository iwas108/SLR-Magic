import fs from 'node:fs';
import path from 'node:path';
import type {
  AuditEventRepositoryPort,
  ClockPort,
  FulltextRepositoryPort,
  IdentificationRepositoryPort,
  ProjectRepositoryPort,
} from '@/application/ports';
import type {
  FileDerivativesRepositoryPort,
  OptimizeOversizedPdfOutput,
  OversizedPdfOptimizerFn,
} from '@/application/ports/file-derivatives-ports';
import {
  evaluateOversizedWrongFileFlag,
  PRE_SEND_MAX_BYTES,
  PRE_SEND_MAX_PAGES,
  type FileDerivativeRecord,
} from '@/domain/fulltext/pdf-optimization';
import { resolveOversizedPdfMaxBytes } from '@/domain/fulltext/acquisition-hierarchy';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import { getResolvedPdfRoot } from './pdf-storage-config';
import { resolveEligiblePdfPathOnDisk } from './run-pdf-loader';

export interface OversizedFulltextDeps {
  readonly clock: ClockPort;
  readonly projects: ProjectRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly fulltexts: FulltextRepositoryPort;
  readonly fileDerivatives: FileDerivativesRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly optimizeOversizedPdf?: OversizedPdfOptimizerFn;
}

export interface OversizedWrongFileFlagDto {
  readonly flagged: boolean;
  readonly hardBlocked: boolean;
  readonly reasons: readonly string[];
}

export interface OversizedPdfListItem {
  readonly fileId: string;
  readonly recordId: string;
  readonly title: string;
  readonly fileName: string;
  readonly relativePath: string;
  readonly sizeBytes: number;
  readonly pageCount: number;
  readonly fileSha256: string;
  readonly wrongFileFlag: OversizedWrongFileFlagDto;
  readonly latestDerivative: FileDerivativeRecord | null;
}

function nextId(deps: { readonly clock: ClockPort }): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

function parseCheckReasons(reasonsJson: string | null | undefined): string[] {
  if (!reasonsJson) return [];
  try { return JSON.parse(reasonsJson) as string[]; } catch { return []; }
}

export function listOversizedFullTexts(
  deps: OversizedFulltextDeps,
  projectId: string,
  options?: { readonly maxPdfSizeMb?: number }
): Result<OversizedPdfListItem[]> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const maxBytes =
    options?.maxPdfSizeMb !== undefined
      ? resolveOversizedPdfMaxBytes(options.maxPdfSizeMb)
      : PRE_SEND_MAX_BYTES;
  const files = deps.fulltexts.listFiles(projectId);
  const recordsById = new Map(deps.identification.listRecords(projectId).map((r) => [r.id, r]));
  const items: OversizedPdfListItem[] = [];

  for (const f of files) {
    const latestDeriv = deps.fileDerivatives.findLatestDerivativeForFile(projectId, f.id);
    const pages = f.pageCount ?? deps.fulltexts.listFileTextsByFile(projectId, f.id).length;
    const needsPrep = f.sizeBytes > maxBytes || pages <= 0 || pages > PRE_SEND_MAX_PAGES;
    if (!needsPrep && !latestDeriv) continue;
    const fileCheck = deps.fulltexts.findLatestCheckByFile(projectId, f.id);
    const fileDecision = deps.fulltexts.findLatestDecisionByFile(projectId, f.id);
    const wrongFileFlag = evaluateOversizedWrongFileFlag({
      pageCount: pages,
      fileCheckStatus: fileCheck?.status ?? null,
      fileCheckReasons: parseCheckReasons(fileCheck?.reasonsJson),
      hasManualConfirm: fileDecision?.action === 'CONFIRM',
    });
    items.push({
      fileId: f.id, recordId: f.recordId,
      title: recordsById.get(f.recordId)?.title ?? f.fileName,
      fileName: f.fileName, relativePath: f.relativePath,
      sizeBytes: f.sizeBytes, pageCount: pages, fileSha256: f.fileSha256,
      wrongFileFlag, latestDerivative: latestDeriv,
    });
  }
  return ok(items);
}

export async function prepareOversizedPdf(
  deps: OversizedFulltextDeps,
  projectId: string,
  input: {
    readonly fileId: string;
    readonly allowWrongFileOverride?: boolean;
    readonly extractPagesFn?: (filePath: string) => Promise<{
      readonly extractionFailed?: boolean;
      readonly pages: ReadonlyArray<{ readonly pageNumber: number; readonly textRaw: string }>;
    }>;
    readonly optimizerFn?: OversizedPdfOptimizerFn;
  }
): Promise<Result<FileDerivativeRecord>> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const file = deps.fulltexts.findFileById(projectId, input.fileId);
  if (!file || file.deletedAt) {
    return err('NOT_FOUND', `Full-text file not found (id: ${input.fileId}).`);
  }
  const origAbsPath = resolveEligiblePdfPathOnDisk(file.relativePath);
  if (!origAbsPath) {
    return err('NOT_FOUND', `Original PDF file is missing on disk (${file.relativePath}).`);
  }

  const storedPages = deps.fulltexts.listFileTextsByFile(projectId, file.id);
  const effectivePageCount = file.pageCount ?? storedPages.length;
  const fileCheck = deps.fulltexts.findLatestCheckByFile(projectId, file.id);
  const fileDecision = deps.fulltexts.findLatestDecisionByFile(projectId, file.id);
  const wrongEval = evaluateOversizedWrongFileFlag({
    pageCount: effectivePageCount,
    fileCheckStatus: fileCheck?.status ?? null,
    fileCheckReasons: parseCheckReasons(fileCheck?.reasonsJson),
    hasManualConfirm: fileDecision?.action === 'CONFIRM',
    allowWrongFileOverride: input.allowWrongFileOverride,
  });

  const nowIso = deps.clock.nowIso();
  if (wrongEval.flagged) {
    const wrongRecord: FileDerivativeRecord = {
      id: nextId(deps), projectId, recordId: file.recordId, originalFileId: file.id,
      originalSha256: file.fileSha256, derivedSha256: null, derivedRelPath: null,
      originalSizeBytes: file.sizeBytes, derivedSizeBytes: null, pageCount: effectivePageCount,
      method: 'WRONG_FILE_CHECK', ladderRung: null,
      paramsJson: JSON.stringify({
        reasons: wrongEval.reasons, hardBlocked: wrongEval.hardBlocked, overrideAllowed: !wrongEval.hardBlocked,
      }),
      toolVersionsJson: '{}', validationJson: '{}', status: 'WRONG_FILE',
      confirmedBy: null, confirmedAt: null, rejectionReason: null, createdAt: nowIso,
    };
    deps.fileDerivatives.insertDerivative(projectId, wrongRecord);
    deps.auditEvents.insertProjectScoped(projectId, {
      id: nextId(deps), eventType: 'PDF_WRONG_FILE_FLAGGED', entityType: 'file', entityId: file.id,
      payloadJson: JSON.stringify({
        fileId: file.id, recordId: file.recordId, reasons: wrongEval.reasons, hardBlocked: wrongEval.hardBlocked,
      }),
      createdAt: nowIso,
    });
    return ok(wrongRecord);
  }

  const runOptimize = input.optimizerFn ?? deps.optimizeOversizedPdf;
  if (!runOptimize) {
    return err('CONFLICT', 'Oversized PDF optimizer is not configured.');
  }
  const derivedDir = path.join(getResolvedPdfRoot(), 'pdfs', projectId, 'derived');
  const optRes: OptimizeOversizedPdfOutput = await runOptimize({
    originalPath: origAbsPath, derivedDir, originalFileId: file.id,
    originalTextPages: storedPages.length > 0 ? storedPages : undefined,
    extractPagesFn: input.extractPagesFn,
  });

  const derivedRelPath = optRes.derivedPath
    ? path.posix.join('pdfs', projectId, 'derived', path.basename(optRes.derivedPath))
    : null;
  const record: FileDerivativeRecord = {
    id: nextId(deps), projectId, recordId: file.recordId, originalFileId: file.id,
    originalSha256: file.fileSha256, derivedSha256: optRes.derivedSha256, derivedRelPath,
    originalSizeBytes: file.sizeBytes, derivedSizeBytes: optRes.derivedSizeBytes,
    pageCount: optRes.validation.originalPageCount, method: optRes.method, ladderRung: optRes.ladderRung,
    paramsJson: JSON.stringify({
      allowWrongFileOverride: Boolean(input.allowWrongFileOverride),
      imageStats: {
        totalImages: optRes.imageStats.totalImages, downsampledImages: optRes.imageStats.downsampledImages,
        lineArtKeptLossless: optRes.imageStats.lineArtKeptLossless,
        textTableFloored150Dpi: optRes.imageStats.textTableFloored150Dpi, skippedImages: optRes.imageStats.skippedImages,
      },
      replacedImages: optRes.imageStats.replacedImages,
    }),
    toolVersionsJson: JSON.stringify(optRes.toolVersions),
    validationJson: JSON.stringify(optRes.validation),
    status: optRes.status, confirmedBy: null, confirmedAt: null, rejectionReason: null,
    createdAt: deps.clock.nowIso(),
  };

  deps.fileDerivatives.insertDerivative(projectId, record);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps),
    eventType: record.status === 'FAILED_VALIDATION'
      ? 'DERIVATIVE_VALIDATION_FAILED'
      : record.status === 'FLOOR_EXHAUSTED' ? 'PDF_OPTIMIZATION_FLOOR_EXHAUSTED' : 'PDF_DERIVATIVE_PREPARED',
    entityType: 'file_derivative', entityId: record.id,
    payloadJson: JSON.stringify({
      fileId: file.id, recordId: file.recordId, status: record.status, method: record.method,
      ladderRung: record.ladderRung, originalSizeBytes: record.originalSizeBytes,
      derivedSizeBytes: record.derivedSizeBytes, validationPassed: optRes.validation.passed,
    }),
    createdAt: record.createdAt,
  });
  return ok(record);
}

export function reviewDerivativeDecision(
  deps: Pick<OversizedFulltextDeps, 'clock' | 'projects' | 'fileDerivatives' | 'auditEvents'>,
  projectId: string,
  derivativeId: string,
  input: { readonly action: 'CONFIRM' | 'REJECT'; readonly actor?: string; readonly reason?: string }
): Result<FileDerivativeRecord> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const existing = deps.fileDerivatives.findDerivativeById(projectId, derivativeId);
  if (!existing) return err('NOT_FOUND', `Derivative not found (id: ${derivativeId}).`);

  const nowIso = deps.clock.nowIso();
  if (input.action === 'CONFIRM') {
    if (existing.status !== 'PENDING_CONFIRMATION' && existing.status !== 'CONFIRMED') {
      return err('CONFLICT', `Cannot confirm derivative with status ${existing.status}.`);
    }
    if (!existing.derivedRelPath || !resolveEligiblePdfPathOnDisk(existing.derivedRelPath)) {
      return err('NOT_FOUND', 'Derived PDF file is missing on disk.');
    }
    const actor = input.actor?.trim() || 'researcher';
    deps.fileDerivatives.updateDerivativeConfirmation(projectId, derivativeId, {
      status: 'CONFIRMED', confirmedBy: actor, confirmedAt: nowIso, rejectionReason: null,
    });
    deps.auditEvents.insertProjectScoped(projectId, {
      id: nextId(deps), eventType: 'PDF_DERIVATIVE_CONFIRMED', entityType: 'file_derivative', entityId: derivativeId,
      payloadJson: JSON.stringify({
        fileId: existing.originalFileId, recordId: existing.recordId,
        originalSha256: existing.originalSha256, derivedSha256: existing.derivedSha256, confirmedBy: actor,
      }),
      createdAt: nowIso,
    });
    return ok(deps.fileDerivatives.findDerivativeById(projectId, derivativeId)!);
  }

  const reason = input.reason?.trim() || 'Rejected by researcher';
  if (existing.derivedRelPath) {
    const abs = resolveEligiblePdfPathOnDisk(existing.derivedRelPath);
    if (abs) { try { fs.rmSync(abs, { force: true }); } catch { /* ignore delete failure */ } }
  }
  deps.fileDerivatives.updateDerivativeConfirmation(projectId, derivativeId, {
    status: 'REJECTED', confirmedBy: null, confirmedAt: null, rejectionReason: reason,
  });
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps), eventType: 'PDF_DERIVATIVE_REJECTED', entityType: 'file_derivative', entityId: derivativeId,
    payloadJson: JSON.stringify({ fileId: existing.originalFileId, recordId: existing.recordId, reason }),
    createdAt: nowIso,
  });
  return ok(deps.fileDerivatives.findDerivativeById(projectId, derivativeId)!);
}
