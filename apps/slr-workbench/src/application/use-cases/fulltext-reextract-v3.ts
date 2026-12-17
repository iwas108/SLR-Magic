import type {
  AuditEventRepositoryPort,
  ClockPort,
  FulltextRepositoryPort,
  ProjectRepositoryPort,
} from '@/application/ports';
import type { PdfTextItemLike } from '@/domain/fulltext/pdf-geometry-join';
import {
  formatPageTaggedDocumentV3,
  joinPdfTextItemsV3,
  V3_EXTRACTOR_VERSION,
  type ExtractedTableBlock,
} from '@/domain/fulltext/pdf-layout-v3';
import { normalizeTextForQuoteMatch } from '@/domain/screening/quote-text-normalizer';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';

export interface ReextractV3PageItemsInput {
  readonly pageNumber: number;
  readonly pageWidth?: number;
  readonly items: readonly PdfTextItemLike[];
}

export interface ReextractV3ResultDto {
  readonly fileId: string;
  readonly extractorVersion: number;
  readonly pageCount: number;
  readonly twoColumnPages: number;
  readonly tableCount: number;
  readonly totalChars: number;
  readonly taggedDocument: string;
  readonly pages: ReadonlyArray<{
    readonly pageNumber: number;
    readonly text: string;
    readonly columns: 1 | 2;
    readonly tables: readonly ExtractedTableBlock[];
  }>;
}

export interface ReextractV3Deps {
  readonly projects: ProjectRepositoryPort;
  readonly fulltexts: FulltextRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly clock: ClockPort;
  readonly extractPdfPageItems?: (
    relativePath: string
  ) => Promise<readonly ReextractV3PageItemsInput[]>;
}

/**
 * Performs 2-column and table-aware `[Page N]` v3 extraction into `slr_texts.db`
 * (`extractor_version = 3`) idempotently per `(projectId, fileId)`.
 */
export async function reextractFileToV3(
  deps: ReextractV3Deps,
  input: {
    readonly projectId: string;
    readonly fileId: string;
    readonly pageItems?: readonly ReextractV3PageItemsInput[];
  }
): Promise<Result<ReextractV3ResultDto>> {
  const project = deps.projects.findById(input.projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (${input.projectId}).`);
  }
  const file = deps.fulltexts.findFileById(input.projectId, input.fileId);
  if (!file) {
    return err('NOT_FOUND', `File not found (${input.fileId}).`);
  }

  let rawPages = input.pageItems;
  if (!rawPages) {
    if (!deps.extractPdfPageItems) {
      return err(
        'VALIDATION_ERROR',
        'No pageItems or PDF layout extractor provided for v3 extraction.'
      );
    }
    rawPages = await deps.extractPdfPageItems(file.relativePath);
  }

  const nowIso = deps.clock.nowIso();
  const extractedPages = [...rawPages]
    .sort((a, b) => a.pageNumber - b.pageNumber)
    .map((p) => {
      const res = joinPdfTextItemsV3(p.items, { pageWidth: p.pageWidth });
      return {
        pageNumber: p.pageNumber,
        text: res.text,
        columns: res.columns,
        tables: res.tables,
        charCount: res.charCount,
      };
    });

  const rows = extractedPages.map((p) => ({
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    projectId: input.projectId,
    fileId: input.fileId,
    pageNumber: p.pageNumber,
    textRaw: p.text,
    textNorm: normalizeTextForQuoteMatch(p.text),
    extractorVersion: V3_EXTRACTOR_VERSION,
    createdAt: nowIso,
  }));

  deps.fulltexts.deleteFileTextsByVersion(
    input.projectId,
    input.fileId,
    V3_EXTRACTOR_VERSION
  );
  deps.fulltexts.insertFileTexts(input.projectId, rows);
  if (extractedPages.length > 0 && extractedPages.length !== file.pageCount) {
    deps.fulltexts.updateFilePageCount?.(input.projectId, input.fileId, extractedPages.length);
  }

  const twoColumnPages = extractedPages.filter((p) => p.columns === 2).length;
  const tableCount = extractedPages.reduce((sum, p) => sum + p.tables.length, 0);
  const totalChars = extractedPages.reduce((sum, p) => sum + p.charCount, 0);
  const taggedDocument = formatPageTaggedDocumentV3(extractedPages);

  deps.auditEvents.insertProjectScoped(input.projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'FULLTEXT_REEXTRACTED_V3',
    entityType: 'file',
    entityId: input.fileId,
    payloadJson: JSON.stringify({
      extractorVersion: V3_EXTRACTOR_VERSION,
      pageCount: extractedPages.length,
      twoColumnPages,
      tableCount,
      totalChars,
    }),
    createdAt: nowIso,
  });

  return ok({
    fileId: input.fileId,
    extractorVersion: V3_EXTRACTOR_VERSION,
    pageCount: extractedPages.length,
    twoColumnPages,
    tableCount,
    totalChars,
    taggedDocument,
    pages: extractedPages.map((p) => ({
      pageNumber: p.pageNumber,
      text: p.text,
      columns: p.columns,
      tables: p.tables,
    })),
  });
}
