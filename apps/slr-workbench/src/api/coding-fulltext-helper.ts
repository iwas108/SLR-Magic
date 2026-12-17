import { listCurrentCodingRecords } from '@/application/use-cases/coding-use-cases';
import { selectLatestCodingByRecordId } from '@/domain/coding/queue-filters';
import { selectActiveFileForRecord } from '@/domain/fulltext/active-file-selection';
import type { StoredFile } from '@/domain/fulltext/fulltext-rules';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import type { AppContainer } from '@/infra/container';

export interface CodingFulltextPageDto {
  readonly pageNumber: number;
  readonly text: string;
}

export function derivePdfRemovedAfterCodingMap(
  container: AppContainer,
  projectId: string,
  codingByRecordId: Map<string, { createdAt: string }>
): Map<string, boolean> {
  const map = new Map<string, boolean>();
  const events = container.fulltexts.listRetrievalEvents(projectId);
  const latestDelete = new Map<string, string>();
  for (const e of events) {
    if (!e.detailJson) continue;
    try {
      const d = JSON.parse(e.detailJson);
      if (d?.action === 'DELETE_FILE') {
        const prev = latestDelete.get(e.recordId);
        if (!prev || e.createdAt > prev) latestDelete.set(e.recordId, e.createdAt);
      }
    } catch {
      continue;
    }
  }
  for (const [recordId, deleteAt] of latestDelete) {
    const codingAt = codingByRecordId.get(recordId)?.createdAt ?? '';
    if (codingAt && deleteAt > codingAt) map.set(recordId, true);
  }
  return map;
}

export function loadCodingRecordPages(
  container: AppContainer,
  projectId: string,
  targetFile: StoredFile | null
): {
  readonly pages: CodingFulltextPageDto[];
  readonly fullTextSnippet: string;
} {
  if (!targetFile) {
    return { pages: [], fullTextSnippet: '' };
  }
  const rawPages = container.fulltexts.listFileTextsByFile(projectId, targetFile.id);
  const pages = rawPages.map((p) => ({ pageNumber: p.pageNumber, text: p.textRaw }));
  const fullTextSnippet = pages.map((p) => p.text).join('\n\n').slice(0, 5000);
  return { pages, fullTextSnippet };
}

export function handleGetCodingRecordFulltext(
  container: AppContainer,
  projectId: string,
  recordId: string
): Response {
  const record = container.identification.findRecordById(projectId, recordId);
  if (!record) {
    return Response.json({ error: `Record ${recordId} not found.` }, { status: 404 });
  }
  const protocols = container.protocols.listByProject(projectId);
  const activeProtocol = selectActiveProtocolVersion(protocols);
  const codingRecords = listCurrentCodingRecords(container, projectId).filter(
    (c) => c.recordId === recordId
  );
  const codingByRecordId = selectLatestCodingByRecordId(
    codingRecords,
    activeProtocol?.id ?? null
  );
  const pdfRemovedMap = derivePdfRemovedAfterCodingMap(container, projectId, codingByRecordId);
  const files = container.fulltexts.listFiles(projectId).filter((f) => f.recordId === recordId);
  const activeFile = selectActiveFileForRecord({
    recordId,
    files,
    getFileDecision: (fileId) => container.fulltexts.findLatestDecisionByFile(projectId, fileId),
  });
  const pdfRemovedAfterScreening = Boolean(pdfRemovedMap.get(recordId));
  const targetFile =
    activeFile ??
    (pdfRemovedAfterScreening ? container.fulltexts.findLatestAnyFileByRecord(projectId, recordId) : null);
  const { pages, fullTextSnippet } = loadCodingRecordPages(container, projectId, targetFile);
  return Response.json({
    recordId,
    hasFullText: Boolean(activeFile),
    activeFileId: activeFile?.id ?? null,
    pdfRemovedAfterScreening,
    fullTextSnippet,
    pages,
  });
}
