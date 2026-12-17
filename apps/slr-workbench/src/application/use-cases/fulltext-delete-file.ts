import fs from 'node:fs';
import path from 'node:path';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import { getResolvedPdfRoot } from './pdf-storage-config';
import type { FulltextUseCaseDeps } from './fulltext-dto';

export interface DeleteFullTextFileOutput {
  readonly recordId: string;
  readonly fileId: string;
}

export function deleteFullTextFile(
  deps: FulltextUseCaseDeps,
  projectId: string,
  fileId: string
): Result<DeleteFullTextFileOutput> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }

  const file = deps.fulltexts.findFileById(projectId, fileId);
  if (!file || file.deletedAt) {
    return err('NOT_FOUND', `File not found (id: ${fileId}).`);
  }

  const recordId = file.recordId;
  const nowIso = deps.clock.nowIso();

  const eventId = generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
  const detailPayload: Record<string, unknown> = {
    action: 'DELETE_FILE',
    deletedFileId: fileId,
    fileName: file.fileName,
    fileSha256: file.fileSha256,
  };

  const deleteEvent = {
    id: eventId,
    projectId,
    recordId,
    status: 'SOUGHT' as const,
    source: 'MANUAL' as const,
    notRetrievedReason: null,
    fileId: null,
    detailJson: JSON.stringify(detailPayload),
    createdAt: nowIso,
  };

  // 1. Soft-delete file (conditional file_texts removal) and insert audit event in ONE transaction
  deps.fulltexts.softDeleteFileWithEvent(projectId, fileId, deleteEvent, nowIso);

  const removedDerivatives = deps.fileDerivatives?.deleteByOriginalFileId?.(projectId, fileId) ?? [];
  for (const deriv of removedDerivatives) {
    if (!deriv.derivedRelPath) continue;
    const normDeriv = deriv.derivedRelPath.replace(/\\/g, '/');
    if (normDeriv.startsWith(`pdfs/${projectId}/`)) {
      const absDeriv = path.resolve(getResolvedPdfRoot(), normDeriv);
      const relDeriv = path.relative(getResolvedPdfRoot(), absDeriv);
      if (!relDeriv.startsWith('..') && !path.isAbsolute(relDeriv)) {
        try {
          if (fs.existsSync(absDeriv)) fs.unlinkSync(absDeriv);
        } catch {
          // best-effort derived cleanup
        }
      }
    }
  }

  // 2. Unlink file from disk if stored in project's managed pdfs folder (pdfs/<projectId>/...)
  // Strictly prevent path traversal and never unlink from researcher folders like pdf_library/
  const normalizedRel = file.relativePath.replace(/\\/g, '/');
  if (normalizedRel.startsWith(`pdfs/${projectId}/`)) {
    const pdfRoot = getResolvedPdfRoot();
    const absTarget = path.resolve(pdfRoot, normalizedRel);
    const relFromRoot = path.relative(pdfRoot, absTarget);
    if (!relFromRoot.startsWith('..') && !path.isAbsolute(relFromRoot)) {
      try {
        if (fs.existsSync(absTarget)) {
          fs.unlinkSync(absTarget);
        }
      } catch (e) {
        console.warn(`[deleteFullTextFile] Failed unlinking file ${absTarget}:`, e);
        detailPayload.unlinkFailed = true;
        detailPayload.unlinkPath = absTarget;
        deps.fulltexts.updateRetrievalEventDetail(projectId, eventId, JSON.stringify(detailPayload));
      }
    }
  }

  return ok({ recordId, fileId });
}
