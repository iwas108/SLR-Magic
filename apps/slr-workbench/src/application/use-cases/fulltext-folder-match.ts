import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { matchCandidatePdfToRecord, type FileMatchMethod } from '@/domain/fulltext/fulltext-rules';
import { matchRecordIdFromFilename } from '@/domain/fulltext/retrieval-progress';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  AcceptFolderMatchProposalsInput,
  BulkFolderMatchItemDto,
  BulkFolderMatchSummaryDto,
  FolderMatchProposalItemDto,
  FulltextUseCaseDeps,
  SecondFileDto,
} from './fulltext-dto';
import { storeFullTextFile } from './fulltext-ingest';
import { getResolvedPdfRoot } from './pdf-storage-config';
import { listStage1IncludedCanonicalRecords } from './fulltext-use-cases';

function nextId(deps: FulltextUseCaseDeps): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export function validatePdfLibraryFolderPath(
  deps: FulltextUseCaseDeps,
  folderPath?: string | null
): Result<string> {
  const repoRoot = getResolvedPdfRoot();
  const allowedBases = [
    path.resolve(deps.pdfLibraryDir ?? path.resolve(repoRoot, 'pdf_library')),
    path.resolve(repoRoot, 'pdfs'),
  ];
  const target = folderPath?.trim() ? path.resolve(repoRoot, folderPath.trim()) : allowedBases[0]!;
  const normTarget = path.normalize(target).toLowerCase();
  const isInside = allowedBases.some((b) => {
    const normB = path.normalize(b).toLowerCase();
    return normTarget === normB || normTarget.startsWith(normB + path.sep);
  });
  if (!isInside) {
    return err(
      'VALIDATION_ERROR',
      'Folder matching is restricted to pdf_library/ or pdfs/ within the project folder. External folders (such as Zotero) are refused.'
    );
  }
  return ok(target);
}

export async function bulkMatchFullTextFolder(
  deps: FulltextUseCaseDeps,
  projectId: string,
  folderPath?: string,
  options?: { readonly previewOnly?: boolean }
): Promise<Result<BulkFolderMatchSummaryDto>> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const pathRes = validatePdfLibraryFolderPath(deps, folderPath);
  if (!pathRes.ok) return pathRes;
  const targetPath = pathRes.value;
  const repoRoot = getResolvedPdfRoot();

  let scannedFiles;
  try {
    scannedFiles = await deps.pdfTextExtractor.scanLocalPdfFolder(targetPath);
  } catch (error) {
    return err('VALIDATION_ERROR', error instanceof Error ? error.message : 'Failed to scan folder.');
  }

  const soughtRecords = listStage1IncludedCanonicalRecords(deps, projectId);
  const candidatePool = soughtRecords.length > 0
    ? soughtRecords
    : deps.identification.listRecords(projectId).filter((r) => r.canonicalIntoId === null);
  const candidatePoolMap = new Map(candidatePool.map((r) => [r.id, r]));
  const knownRecordIdSet = new Set(candidatePoolMap.keys());
  const existingFiles = deps.fulltexts.listFiles(projectId);

  const proposals: FolderMatchProposalItemDto[] = [];
  const matches: BulkFolderMatchItemDto[] = [];
  const unmatchedFiles: string[] = [];
  const secondFiles: SecondFileDto[] = [];
  const failedChecks: Array<{ fileName: string; recordId?: string; reason: string }> = [];
  let directDuplicateCount = 0;

  for (const cand of scannedFiles) {
    if (cand.pageCount === 0) {
      failedChecks.push({
        fileName: cand.fileName,
        reason: 'Failed extraction / 0 pages',
      });
    }

    const idMatch = matchRecordIdFromFilename(cand.fileName, knownRecordIdSet);
    if (idMatch.kind === 'UNKNOWN_RECORD_ID') {
      unmatchedFiles.push(cand.fileName);
      continue;
    }
    if (idMatch.kind === 'MATCHED') {
      const matchedRecord = candidatePoolMap.get(idMatch.recordId)!;
      const recFiles = existingFiles.filter((f) => f.recordId === matchedRecord.id);
      const existingFile = recFiles[recFiles.length - 1];
      if (existingFile) {
        if (existingFile.fileSha256 === cand.fileSha256) {
          directDuplicateCount++;
          continue;
        }
        if (fs.existsSync(path.resolve(repoRoot, existingFile.relativePath))) {
          secondFiles.push({
            fileName: cand.fileName,
            recordId: matchedRecord.id,
            recordTitle: matchedRecord.title,
            existingFileId: existingFile.id,
            existingFileName: existingFile.fileName,
          });
          continue;
        }
      }
      if (!options?.previewOnly) {
        const storeRes = await storeFullTextFile(deps, {
          projectId, recordId: matchedRecord.id, fileName: cand.fileName,
          relativePath: path.posix.join('pdfs', projectId, cand.fileName),
          matchedBy: 'RECORD_ID_FILENAME', source: 'FOLDER_MATCH',
          filePath: path.resolve(targetPath, cand.fileName),
        });
        if (storeRes.ok) existingFiles.push(storeRes.value.file);
      }
      matches.push({
        fileName: cand.fileName, recordId: matchedRecord.id,
        recordTitle: matchedRecord.title, matchedBy: 'RECORD_ID_FILENAME', pageCount: cand.pageCount,
      });
      continue;
    }

    const page1Text = cand.pages[0]?.textRaw ?? '';
    const page2Text = cand.pages[1]?.textRaw ?? null;
    const match = matchCandidatePdfToRecord(
      { fileName: cand.fileName, metadataDoi: cand.metadataDoi, page1Text, page2Text },
      candidatePool
    );
    if (!match) {
      unmatchedFiles.push(cand.fileName);
      continue;
    }

    const matchedRecord = candidatePoolMap.get(match.recordId)!;
    const isDuplicate =
      existingFiles.some((f) => f.recordId === match.recordId && f.fileSha256 === cand.fileSha256) ||
      proposals.some((p) => p.recordId === match.recordId && p.fileSha256 === cand.fileSha256);

    proposals.push({
      proposalId: `prop_${cand.fileSha256.slice(0, 10)}_${match.recordId}`,
      fileName: cand.fileName,
      relativePath: cand.relativePath,
      fileSha256: cand.fileSha256,
      sizeBytes: cand.sizeBytes,
      pageCount: cand.pageCount,
      recordId: match.recordId,
      recordTitle: matchedRecord.title,
      matchedBy: match.matchedBy as FileMatchMethod,
      score: match.score,
      confidence: isDuplicate ? 'DUPLICATE' : (match.confidence ?? 'HIGH'),
      isDuplicate,
      isAmbiguous: match.isAmbiguous ?? false,
      candidates: (match.candidates ?? [{ recordId: match.recordId, matchedBy: match.matchedBy, score: match.score }]).map((c) => ({
        recordId: c.recordId,
        matchedBy: c.matchedBy as FileMatchMethod,
        score: c.score,
      })),
    });
    matches.push({
      fileName: cand.fileName,
      recordId: matchedRecord.id,
      recordTitle: matchedRecord.title,
      matchedBy: match.matchedBy as FileMatchMethod,
      pageCount: cand.pageCount,
    });
  }

  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps),
    eventType: 'FULLTEXT_FOLDER_PROPOSALS_SCANNED',
    entityType: 'project',
    entityId: projectId,
    payloadJson: JSON.stringify({
      folderPath: targetPath,
      totalScanned: scannedFiles.length,
      proposalsCount: proposals.length,
      unmatchedCount: unmatchedFiles.length,
      secondFilesCount: secondFiles.length,
    }),
    createdAt: deps.clock.nowIso(),
  });

  return ok({
    folderPath: targetPath,
    totalScanned: scannedFiles.length,
    matchedCount: matches.length,
    duplicateCount: directDuplicateCount + proposals.filter((p) => p.isDuplicate).length,
    ambiguousCount: proposals.filter((p) => p.isAmbiguous).length,
    secondFiles,
    unmatchedFiles,
    failedChecks,
    matches,
    proposals,
  });
}

export { rescanFolderForRecord } from './fulltext-rescan';

export async function acceptFolderMatchProposals(
  deps: FulltextUseCaseDeps,
  projectId: string,
  input: AcceptFolderMatchProposalsInput,
  options?: {
    readonly shouldCancel?: () => boolean;
    readonly onProgress?: (done: number, total: number) => void;
  }
): Promise<Result<{
  readonly acceptedCount: number;
  readonly duplicateCount: number;
  readonly failedChecksCount: number;
  readonly failedChecks: ReadonlyArray<{ readonly fileName: string; readonly recordId: string; readonly reason: string }>;
}>> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (${projectId}).`);
  const pathRes = validatePdfLibraryFolderPath(deps, input.folderPath);
  if (!pathRes.ok) return pathRes;
  const targetPath = pathRes.value;

  const existingFiles = deps.fulltexts.listFiles(projectId);
  let acceptedCount = 0;
  let duplicateCount = 0;
  const failedChecks: Array<{ fileName: string; recordId: string; reason: string }> = [];
  const proposals = input.proposals ?? [];
  const total = proposals.length;

  for (let i = 0; i < proposals.length; i++) {
    if (options?.shouldCancel?.()) break;
    const item = proposals[i]!;
    const isAmbiguousOrLow = Boolean(item.isAmbiguous || item.confidence === 'AMBIGUOUS' || item.confidence === 'LOW_CONFIDENCE');
    const skipFilter = Boolean(
      (input.methodFilter && isAmbiguousOrLow) ||
      (input.methodFilter === 'DOI' && item.matchedBy === 'TITLE_SIMILARITY') ||
      (input.methodFilter === 'TITLE_SIMILARITY' && item.matchedBy !== 'TITLE_SIMILARITY')
    );
    if (skipFilter) {
      options?.onProgress?.(i + 1, total);
      continue;
    }

    const filePath = path.resolve(targetPath, item.fileName);
    if (!fs.existsSync(filePath)) {
      options?.onProgress?.(i + 1, total);
      continue;
    }
    const buf = fs.readFileSync(filePath);
    const fileSha256 = crypto.createHash('sha256').update(buf).digest('hex');

    if (existingFiles.some((f) => f.recordId === item.recordId && f.fileSha256 === fileSha256)) {
      duplicateCount += 1;
      options?.onProgress?.(i + 1, total);
      continue;
    }

    const storeRes = await storeFullTextFile(deps, {
      projectId, recordId: item.recordId, fileName: item.fileName,
      relativePath: path.posix.join('pdfs', projectId, item.fileName),
      matchedBy: item.matchedBy ?? 'FILENAME_DOI', source: 'FOLDER_MATCH', filePath,
    });
    if (storeRes.ok) {
      acceptedCount += 1;
      if (storeRes.value.fileCheck && storeRes.value.fileCheck.status !== 'OK') {
        failedChecks.push({
          fileName: item.fileName,
          recordId: item.recordId,
          reason: storeRes.value.fileCheck.reasonsJson || storeRes.value.fileCheck.status,
        });
      }
    } else {
      failedChecks.push({
        fileName: item.fileName,
        recordId: item.recordId,
        reason: storeRes.error,
      });
      deps.fulltexts.insertRetrievalEvent(projectId, {
        id: nextId(deps), projectId, recordId: item.recordId, status: 'SOUGHT', source: 'FOLDER_MATCH',
        notRetrievedReason: null, fileId: null, detailJson: JSON.stringify({ outcome: 'ERROR', reason: storeRes.error }), createdAt: deps.clock.nowIso(),
      });
    }

    options?.onProgress?.(i + 1, total);
  }

  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps), eventType: 'FULLTEXT_FOLDER_PROPOSALS_ACCEPTED', entityType: 'project',
    entityId: projectId, payloadJson: JSON.stringify({ acceptedCount, duplicateCount, failedChecksCount: failedChecks.length }), createdAt: deps.clock.nowIso(),
  });

  return ok({ acceptedCount, duplicateCount, failedChecksCount: failedChecks.length, failedChecks });
}
