import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import type {
  AppSettingsRepositoryPort,
  ProtocolRepositoryPort,
  ScreeningRepositoryPort,
  UnpaywallClientPort,
} from '@/application/ports';
import type { FulltextUseCaseDeps } from '@/application/use-cases/fulltext-dto';
import { storeFullTextFile } from '@/application/use-cases/fulltext-ingest';
import { getResolvedPdfRoot } from '@/application/use-cases/pdf-storage-config';
import type { PdfCheckStatus } from '@/domain/fulltext/pdf-checks';
import { SystemClock } from '../clock/system-clock';
import * as schema from '../db/schema';
import { LocalPdfTextExtractor } from '../fulltext/pdf-text-extractor';
import { SqliteAuditEventRepository } from './audit-event-repository';
import { SqliteFulltextRepository } from './fulltext-repository';
import { SqliteIdentificationRepository } from './identification-repository';
import { SqliteProjectRepository } from './project-repository';

export interface PdfRegistrationSummary {
  readonly pdfsRegistered: number;
  readonly totalPages: number;
  readonly medianPages: number;
  readonly pagesPerPdf: readonly number[];
  readonly hygieneOk: number;
  readonly hygieneShort: number;
  readonly hygieneGarbled: number;
  readonly hygieneBoth: number;
  readonly checkStatusCounts: Record<PdfCheckStatus, number>;
  readonly checkReasonCounts: Record<string, number>;
  readonly titleSimilarities: readonly number[];
  readonly sample5: ReadonlyArray<{
    readonly fileName: string;
    readonly pageCountPdf: number;
    readonly pagesStored: number;
    readonly first200CharsPage1: string;
  }>;
}

export async function registerV1Pdfs(
  v2Db: Database.Database,
  newProjectId: string,
  overlappingCrs: ReadonlyMap<
    string,
    {
      v1CrsId: string;
      v2RecId: string;
      localPdfPath: string | null;
      recordTitle: string;
      recordDoi: string | null;
    }
  >
): Promise<PdfRegistrationSummary> {
  const pdfRoot = getResolvedPdfRoot();
  const projectPdfsDir = path.resolve(pdfRoot, 'pdfs', newProjectId);
  fs.mkdirSync(projectPdfsDir, { recursive: true });

  const drizzleDb = drizzle(v2Db, { schema });
  const clock = new SystemClock();
  const fulltexts = new SqliteFulltextRepository(drizzleDb, v2Db);
  const identification = new SqliteIdentificationRepository(drizzleDb);
  const projects = new SqliteProjectRepository(drizzleDb);
  const auditEvents = new SqliteAuditEventRepository(drizzleDb);
  const extractor = new LocalPdfTextExtractor();

  // Construct minimal FulltextUseCaseDeps for storeFullTextFile
  const deps: FulltextUseCaseDeps = {
    clock,
    projects,
    protocols: {} as unknown as ProtocolRepositoryPort,
    identification,
    screening: {} as unknown as ScreeningRepositoryPort,
    fulltexts,
    pdfTextExtractor: extractor,
    unpaywallClient: {} as unknown as UnpaywallClientPort,
    appSettings: {} as unknown as AppSettingsRepositoryPort,
    auditEvents,
  };

  let pdfsRegistered = 0;
  let hygieneOk = 0;
  let hygieneShort = 0;
  let hygieneGarbled = 0;
  let hygieneBoth = 0;

  const checkStatusCounts: Record<PdfCheckStatus, number> = {
    OK: 0,
    NEEDS_REVIEW: 0,
    INVALID: 0,
  };
  const checkReasonCounts: Record<string, number> = {};
  const titleSimilarities: number[] = [];
  const pagesPerPdf: number[] = [];
  let totalPages = 0;
  const sample5: Array<{
    fileName: string;
    pageCountPdf: number;
    pagesStored: number;
    first200CharsPage1: string;
  }> = [];

  const missingFiles: string[] = [];
  const failedFiles: Array<{ fileName: string; error: string }> = [];

  for (const matchInfo of overlappingCrs.values()) {
    if (!matchInfo.localPdfPath) continue;
    const srcPdfPath = path.resolve(matchInfo.localPdfPath);
    if (!fs.existsSync(srcPdfPath)) {
      missingFiles.push(`${matchInfo.localPdfPath} (record ${matchInfo.v2RecId})`);
      continue;
    }

    const baseName = path.basename(srcPdfPath);
    const destRelPath = path.join('pdfs', newProjectId, baseName).replace(/\\/g, '/');
    const destAbsPath = path.resolve(pdfRoot, destRelPath);

    fs.copyFileSync(srcPdfPath, destAbsPath);

    const storeRes = await storeFullTextFile(deps, {
      projectId: newProjectId,
      recordId: matchInfo.v2RecId,
      fileName: baseName,
      relativePath: destRelPath,
      matchedBy: 'V1_IMPORT',
      source: 'V1_IMPORT',
      filePath: destAbsPath,
    });

    if (!storeRes.ok) {
      failedFiles.push({ fileName: baseName, error: storeRes.error });
      continue;
    }

    const { file, pageTexts, fileCheck, hygiene } = storeRes.value;

    pdfsRegistered += 1;
    if (hygiene.isShortText && hygiene.isGarbled) hygieneBoth += 1;
    else if (hygiene.isShortText) hygieneShort += 1;
    else if (hygiene.isGarbled) hygieneGarbled += 1;
    else hygieneOk += 1;

    checkStatusCounts[fileCheck.status] = (checkStatusCounts[fileCheck.status] ?? 0) + 1;
    const parsedReasons: string[] = JSON.parse(fileCheck.reasonsJson);
    for (const r of parsedReasons) {
      checkReasonCounts[r] = (checkReasonCounts[r] ?? 0) + 1;
    }
    titleSimilarities.push(fileCheck.titleSimilarity);
    pagesPerPdf.push(pageTexts.length);
    totalPages += pageTexts.length;

    if (sample5.length < 5) {
      sample5.push({
        fileName: baseName,
        pageCountPdf: file.pageCount ?? 0,
        pagesStored: pageTexts.length,
        first200CharsPage1: (pageTexts[0]?.textRaw ?? '').slice(0, 200).trim(),
      });
    }

    if (pdfsRegistered % 100 === 0 || pdfsRegistered === 555) {
      console.log(`[I2 PDF Progress] Registered ${pdfsRegistered} / 555 PDFs...`);
    }
  }

  if (missingFiles.length > 0 || failedFiles.length > 0) {
    const errorParts: string[] = [];
    if (missingFiles.length > 0) {
      errorParts.push(
        `Missing source PDF files (${missingFiles.length}):\n${missingFiles.join('\n')}`
      );
    }
    if (failedFiles.length > 0) {
      errorParts.push(
        `Failed to ingest PDF files (${failedFiles.length}):\n${failedFiles.map((f) => `${f.fileName}: ${f.error}`).join('\n')}`
      );
    }
    throw new Error(
      `[I2 PDF ABORT] Importer encountered unrecoverable PDF errors:\n${errorParts.join('\n\n')}`
    );
  }

  const sortedPages = [...pagesPerPdf].sort((a, b) => a - b);
  const mid = Math.floor(sortedPages.length / 2);
  const medianPages =
    sortedPages.length === 0
      ? 0
      : sortedPages.length % 2 === 1
        ? (sortedPages[mid] ?? 0)
        : Math.round(((sortedPages[mid - 1] ?? 0) + (sortedPages[mid] ?? 0)) / 2);

  return {
    pdfsRegistered,
    totalPages,
    medianPages,
    pagesPerPdf,
    hygieneOk,
    hygieneShort,
    hygieneGarbled,
    hygieneBoth,
    checkStatusCounts,
    checkReasonCounts,
    titleSimilarities,
    sample5,
  };
}
