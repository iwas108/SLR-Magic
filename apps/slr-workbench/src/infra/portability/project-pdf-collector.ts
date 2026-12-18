import fs from 'node:fs';
import path from 'node:path';
import type { AppContainer } from '@/infra/container';
import { getResolvedPdfRoot } from '@/application/use-cases/pdf-storage-config';
import { resolveEligiblePdfPathOnDisk } from '@/application/use-cases/run-pdf-loader';
import { generateUlid } from '@/domain/shared/ulid';
import {
  BROWSER_PDF_HARD_CAP_BYTES,
  BROWSER_PDF_WARN_BYTES,
  type PdfInputEntry,
  type UnpackedPdfEntry,
} from './slr-bundle-container';

export interface PdfBundleEstimate {
  readonly recordCount: number;
  readonly pdfCount: number;
  readonly missingPdfCount: number;
  readonly totalPdfBytes: number;
  readonly exceedsWarnBytes: boolean;
  readonly exceedsHardCap: boolean;
}

export function estimateProjectPdfsForPaperIds(
  container: AppContainer,
  projectId: string,
  paperIds: readonly string[],
): PdfBundleEstimate {
  const filesByRecord = new Map<string, ReturnType<AppContainer['fulltexts']['listFiles']>[number]>();
  for (const f of container.fulltexts.listFiles(projectId)) {
    filesByRecord.set(f.recordId, f);
  }
  const uniqueIds = [...new Set(paperIds)];
  let pdfCount = 0;
  let missingPdfCount = 0;
  let totalPdfBytes = 0;

  for (const id of uniqueIds) {
    const file = filesByRecord.get(id);
    if (!file || !resolveEligiblePdfPathOnDisk(file.relativePath)) {
      missingPdfCount += 1;
      continue;
    }
    pdfCount += 1;
    totalPdfBytes += file.sizeBytes;
  }

  return {
    recordCount: uniqueIds.length,
    pdfCount,
    missingPdfCount,
    totalPdfBytes,
    exceedsWarnBytes: totalPdfBytes > BROWSER_PDF_WARN_BYTES,
    exceedsHardCap: totalPdfBytes > BROWSER_PDF_HARD_CAP_BYTES,
  };
}

export function collectProjectPdfsForPaperIds(
  container: AppContainer,
  projectId: string,
  paperIds: readonly string[],
): { readonly pdfFiles: PdfInputEntry[]; readonly missingPdfCount: number } {
  const filesByRecord = new Map<string, ReturnType<AppContainer['fulltexts']['listFiles']>[number]>();
  for (const f of container.fulltexts.listFiles(projectId)) {
    filesByRecord.set(f.recordId, f);
  }
  const uniqueIds = [...new Set(paperIds)];
  const pdfFiles: PdfInputEntry[] = [];
  let missingPdfCount = 0;

  for (const id of uniqueIds) {
    const file = filesByRecord.get(id);
    const absPath = file ? resolveEligiblePdfPathOnDisk(file.relativePath) : null;
    if (!file || !absPath) {
      missingPdfCount += 1;
      continue;
    }
    const bytes = new Uint8Array(fs.readFileSync(absPath));
    pdfFiles.push({
      paperId: id,
      fileName: file.fileName,
      bytes,
    });
  }

  return { pdfFiles, missingPdfCount };
}

export function resolveIncludedPaperIdsForProject(
  container: AppContainer,
  projectId: string,
  protocolVersionId?: string | null,
): string[] {
  const includedRows = container.reporting?.getIncludedStudiesData?.(projectId, protocolVersionId ?? undefined);
  if (includedRows && includedRows.length > 0) {
    return [...new Set(includedRows.map((r) => r.recordId))];
  }

  const protocols = container.protocols.listByProject(projectId);
  const candidateProtoIds = [
    ...(protocolVersionId ? [protocolVersionId] : []),
    ...protocols.filter((p) => p.status === 'FROZEN' && p.id !== protocolVersionId).map((p) => p.id),
    ...protocols.filter((p) => p.status !== 'FROZEN' && p.id !== protocolVersionId).map((p) => p.id),
  ];
  if (candidateProtoIds.length === 0) return [];

  const excludedByHuman = new Set<string>();
  const hitlUnion = new Set<string>();
  for (const protoId of candidateProtoIds) {
    for (const d of container.hitlDecisions.listByProtocolStage(projectId, protoId, 2)) {
      const dec = d.decision.trim().toUpperCase();
      if (dec === 'INCLUDE') hitlUnion.add(d.paperId);
      else if (dec === 'EXCLUDE') excludedByHuman.add(d.paperId);
    }
  }
  if (hitlUnion.size > 0) return [...hitlUnion].filter((id) => !excludedByHuman.has(id));

  const srUnion = new Set<string>();
  for (const protoId of candidateProtoIds) {
    for (const r of container.screening.listStageResults(projectId, 'STAGE_2', protoId)) {
      if (r.decision === 'INCLUDE' && !excludedByHuman.has(r.recordId)) srUnion.add(r.recordId);
    }
  }
  return [...srUnion];
}

export function restoreEmbeddedPdfsToProject(
  container: AppContainer,
  projectId: string,
  recordIdMap: ReadonlyMap<string, string>,
  pdfs: ReadonlyMap<string, UnpackedPdfEntry>,
): number {
  if (pdfs.size === 0) return 0;
  const pdfRoot = getResolvedPdfRoot();
  const projectDir = path.join(pdfRoot, 'pdfs', projectId);
  fs.mkdirSync(projectDir, { recursive: true });
  const nowIso = container.clock.nowIso();
  let restored = 0;

  for (const [oldPaperId, entry] of pdfs.entries()) {
    const newRecordId = recordIdMap.get(oldPaperId) ?? oldPaperId;
    if (!container.identification.findRecordById(projectId, newRecordId)) continue;
    const safeName = entry.fileName.replace(/[^A-Za-z0-9._-]+/g, '_');
    const relPath = `pdfs/${projectId}/${newRecordId}_${safeName}`.slice(0, 220);
    const absPath = path.join(pdfRoot, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, entry.bytes);

    const fileId = generateUlid(container.clock.nowMs(), container.clock.randomBytes(10));
    const eventId = generateUlid(container.clock.nowMs(), container.clock.randomBytes(10));
    container.fulltexts.insertFileWithTextsAndEvent(
      projectId,
      {
        id: fileId,
        projectId,
        recordId: newRecordId,
        relativePath: relPath,
        fileName: entry.fileName,
        fileSha256: entry.sha256,
        sizeBytes: entry.bytes.byteLength,
        pageCount: null,
        matchedBy: 'MANUAL',
        createdAt: nowIso,
        deletedAt: null,
      },
      [],
      {
        id: eventId,
        projectId,
        recordId: newRecordId,
        source: 'MANUAL',
        status: 'RETRIEVED',
        notRetrievedReason: null,
        fileId,
        detailJson: JSON.stringify({ restoredFromArchiveV2: true, fileName: entry.fileName }),
        createdAt: nowIso,
      }
    );
    restored += 1;
  }

  return restored;
}
