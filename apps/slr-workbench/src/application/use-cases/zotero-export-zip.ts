import fs from 'node:fs';
import path from 'node:path';
import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import type { ZoteroExportRecordRow } from '@/application/ports/reporting-ports';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import {
  assertNoLocalPathsInBibtex,
  extractSupplementaryBibMetadata,
  renderZoteroBibtex,
  type ZoteroBibEntryInput,
  type ZoteroExportScope,
} from '@/domain/reporting/zotero-bibtex';
import {
  generateZoteroExportReadme,
  type ZoteroMissingDoiItem,
  type ZoteroMissingPdfItem,
} from '@/domain/reporting/zotero-export-readme';
import { err, ok, type Result } from '@/domain/shared/result';
import { assertIsolatedPdfRootConfigured, isAllowedPdfSubpath } from './pdf-storage-config';
import type { ReportingUseCaseDeps } from './reporting-use-cases';
import { resolveEligiblePdfPathOnDisk } from './run-pdf-loader';

export const MAX_ZOTERO_ZIP32_BYTES = 3_800_000_000;
const PDF_STREAM_CHUNK_BYTES = 262_144;

export interface ZoteroZipExportResult {
  readonly stream: ReadableStream<Uint8Array>;
  readonly fileName: string;
  readonly reportCount: number;
  readonly pdfCount: number;
  readonly missingPdfCount: number;
  readonly missingDoiCount: number;
  readonly estimatedSizeBytes: number;
}

interface PlannedPdfCopy {
  readonly entryPath: string;
  readonly absPath: string;
  readonly sizeBytes: number;
}

function resolveDiskPdfForRow(row: ZoteroExportRecordRow):
  | { readonly ok: true; readonly absPath: string; readonly sizeBytes: number }
  | { readonly ok: false; readonly reason: string } {
  if (!row.activeFile) {
    return {
      ok: false,
      reason:
        row.fileResolutionReason === 'NO_ELIGIBLE_FILE'
          ? 'no eligible PDF (rejected or replaced)'
          : 'no PDF attached',
    };
  }
  const rel = row.activeFile.relativePath;
  if (!rel || path.isAbsolute(rel) || !isAllowedPdfSubpath(rel.replace(/\\/g, '/'))) {
    return { ok: false, reason: 'PDF path outside allowed storage root' };
  }
  const absPath = resolveEligiblePdfPathOnDisk(rel);
  if (!absPath) {
    return { ok: false, reason: 'PDF file missing or unreadable on disk' };
  }
  try {
    const stat = fs.statSync(absPath);
    return { ok: true, absPath, sizeBytes: stat.size };
  } catch {
    return { ok: false, reason: 'PDF file missing or unreadable on disk' };
  }
}

async function buildZoteroZipStream(params: {
  readonly bibFileName: string;
  readonly bibText: string;
  readonly readmeText: string;
  readonly pdfs: ReadonlyArray<PlannedPdfCopy>;
}): Promise<ReadableStream<Uint8Array>> {
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const zip = new Zip((zipErr, data, final) => {
        if (zipErr) {
          controller.error(zipErr);
          return;
        }
        if (data.byteLength > 0) controller.enqueue(data);
        if (final) controller.close();
      });

      try {
        const bibEntry = new ZipDeflate(params.bibFileName, { level: 6 });
        zip.add(bibEntry);
        bibEntry.push(encoder.encode(params.bibText), true);

        const readmeEntry = new ZipDeflate('README.txt', { level: 6 });
        zip.add(readmeEntry);
        readmeEntry.push(encoder.encode(params.readmeText), true);

        for (const pdf of params.pdfs) {
          const pdfEntry = new ZipPassThrough(pdf.entryPath);
          zip.add(pdfEntry);
          for await (const chunk of fs.createReadStream(pdf.absPath, {
            highWaterMark: PDF_STREAM_CHUNK_BYTES,
          })) {
            const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk as Buffer);
            if (bytes.byteLength > 0) {
              pdfEntry.push(bytes, false);
            }
          }
          pdfEntry.push(new Uint8Array(0), true);
        }

        zip.end();
      } catch (e) {
        controller.error(e);
      }
    },
  });
}

export async function createZoteroExportZipStream(
  deps: ReportingUseCaseDeps,
  projectId: string,
  options?: { readonly scope?: ZoteroExportScope; readonly protocolVersionId?: string }
): Promise<Result<ZoteroZipExportResult>> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const scope: ZoteroExportScope = options?.scope === 'assessed' ? 'assessed' : 'included';
  const includePdfs = scope === 'included';

  if (includePdfs) {
    const isolationError = assertIsolatedPdfRootConfigured();
    if (isolationError) {
      return err('VALIDATION_ERROR', isolationError);
    }
  }

  const allProtocols = deps.protocols.listByProject(projectId);
  const activeProtocol = selectActiveProtocolVersion(allProtocols, options?.protocolVersionId);
  const rows =
    deps.reporting.getZoteroExportRecords?.(projectId, {
      scope,
      protocolVersionId: activeProtocol?.id,
    }) ?? [];

  const plannedPdfs: PlannedPdfCopy[] = [];
  const missingPdfs: ZoteroMissingPdfItem[] = [];
  const missingDois: ZoteroMissingDoiItem[] = [];
  const bibEntries: ZoteroBibEntryInput[] = [];
  const usedPdfPaths = new Set<string>();

  let primaryCount = 0;
  let companionCount = 0;
  let includedCount = 0;
  let excludedAssessedCount = 0;

  for (const row of rows) {
    if (row.isIncluded) {
      includedCount += 1;
      if (row.reportRole === 'COMPANION') companionCount += 1;
      else primaryCount += 1;
    } else {
      excludedAssessedCount += 1;
    }

    if (!row.doi) {
      missingDois.push({
        shortId: row.shortId,
        recordId: row.recordId,
        year: row.year,
        title: row.title,
      });
    }

    let bundledPdfRelPath: string | null = null;
    if (includePdfs) {
      const resolved = resolveDiskPdfForRow(row);
      if (resolved.ok) {
        let entryPath = `pdfs/${row.shortId}.pdf`;
        if (usedPdfPaths.has(entryPath)) {
          entryPath = `pdfs/${row.recordId}.pdf`;
        }
        usedPdfPaths.add(entryPath);
        bundledPdfRelPath = entryPath;
        plannedPdfs.push({
          entryPath,
          absPath: resolved.absPath,
          sizeBytes: resolved.sizeBytes,
        });
      } else {
        missingPdfs.push({
          shortId: row.shortId,
          recordId: row.recordId,
          year: row.year,
          title: row.title,
          reason: resolved.reason,
        });
      }
    }

    bibEntries.push({
      recordId: row.recordId,
      shortId: row.shortId,
      scope,
      isIncluded: row.isIncluded,
      reportRole: row.reportRole,
      primaryStudyRecordId: row.primaryStudyRecordId,
      primaryExclusionCode: row.primaryExclusionCode,
      title: row.title,
      authors: row.authors,
      year: row.year,
      venue: row.venue,
      documentType: row.documentType,
      doi: row.doi,
      abstract: row.abstract,
      supplementary: extractSupplementaryBibMetadata(row.rawRows),
      bundledPdfRelPath,
    });
  }

  const bibFileName = scope === 'included' ? 'included.bib' : 'fulltext_assessed.bib';
  const bibText = renderZoteroBibtex(bibEntries);
  const exportTimestamp = deps.clock.nowIso();
  const readmeText = generateZoteroExportReadme({
    projectName: project.name,
    exportTimestamp,
    protocolSemver: activeProtocol?.semver ?? '1.0.0',
    scope,
    bibFileName,
    totalReports: bibEntries.length,
    primaryCount,
    companionCount,
    includedCount,
    excludedAssessedCount,
    pdfsBundledCount: plannedPdfs.length,
    missingPdfs,
    missingDois,
  });

  try {
    assertNoLocalPathsInBibtex(bibText);
    assertNoLocalPathsInBibtex(readmeText);
  } catch (e) {
    return err('VALIDATION_ERROR', e instanceof Error ? e.message : 'Local path detected in Zotero export.');
  }

  const pdfBytesSum = plannedPdfs.reduce((acc, p) => acc + p.sizeBytes, 0);
  const estimatedSizeBytes =
    Buffer.byteLength(bibText, 'utf8') +
    Buffer.byteLength(readmeText, 'utf8') +
    pdfBytesSum +
    (plannedPdfs.length + 2) * 512;

  if (estimatedSizeBytes > MAX_ZOTERO_ZIP32_BYTES) {
    return err(
      'CONFLICT',
      `Zotero ZIP archive exceeds the 3.8 GiB ZIP32 safety ceiling (${estimatedSizeBytes} bytes). Use the metadata-only scope instead.`
    );
  }

  const stream = await buildZoteroZipStream({
    bibFileName,
    bibText,
    readmeText,
    pdfs: plannedPdfs,
  });

  const datePart = exportTimestamp.slice(0, 10);
  const fileName =
    scope === 'included'
      ? `slr_zotero_included_${datePart}.zip`
      : `slr_zotero_fulltext_assessed_${datePart}.zip`;

  return ok({
    stream,
    fileName,
    reportCount: bibEntries.length,
    pdfCount: plannedPdfs.length,
    missingPdfCount: missingPdfs.length,
    missingDoiCount: missingDois.length,
    estimatedSizeBytes,
  });
}
