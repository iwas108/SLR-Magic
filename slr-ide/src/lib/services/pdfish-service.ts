import fs from 'node:fs';
import path from 'node:path';
import db, { getConfig, setConfig, PROJECT_ROOT } from '@/lib/db';
import {
  buildPdfishQueueCsv,
  deriveDefaultPdfishFolderId,
  validatePdfishFolderId,
  type PdfishQueueCandidate,
} from '@/lib/pdfish/pdfish-csv';
import {
  classifyPdfishQueryResults,
  validatePdfishBaseUrl,
  type PdfishClassificationResult,
  type PdfishQueuePushOutcome,
  type PdfishQueueSyncMode,
  type PdfishRecordSummary,
  type PdfishScope,
} from '@/lib/pdfish/pdfish-grouping';
import { DEFAULT_MAX_PDF_DOWNLOAD_BYTES, pdfishClient } from '@/lib/services/pdfish-client';
import { getEffectivePdfLimits } from '@/lib/services/oversized-pdf-service';

const STAGE1_INCLUDE_CLAUSE = `
  (IFNULL(manual_stage, 0) > 0 OR IFNULL(ai_stage, 0) > 0)
  AND (
    CASE
      WHEN IFNULL(manual_stage, 0) > IFNULL(ai_stage, 0) THEN manual_decision
      WHEN IFNULL(ai_stage, 0) > IFNULL(manual_stage, 0) THEN ai_decision
      ELSE COALESCE(manual_decision, ai_decision)
    END
  ) LIKE 'INCLUDE%'
`;

const VERIFIED_LOCAL_STATUSES = new Set(['MATCHED', 'DOWNLOADED', 'SYNCED']);

export interface PdfishSettings {
  readonly enabled: boolean;
  readonly baseUrl: string;
  readonly batchId: string;
  readonly defaultFolderId: string;
}

interface ProjectMetaRow {
  readonly id: string;
  readonly name: string;
  readonly folder_name: string;
}

interface ScopedPaperRow {
  readonly Paper_ID: string;
  readonly DOI: string | null;
  readonly Title: string | null;
  readonly Authors: string | null;
  readonly Year: string | number | null;
  readonly Source: string | null;
  readonly Local_PDF_Status: string | null;
  readonly Local_PDF_Path: string | null;
  readonly manual_stage: number | null;
  readonly ai_stage: number | null;
  readonly manual_decision: string | null;
  readonly ai_decision: string | null;
}

export function resolveProjectId(explicitProjectId?: string | null): string {
  const trimmed = (explicitProjectId ?? '').trim();
  if (trimmed) return trimmed;
  return getConfig('ACTIVE_PROJECT_ID', '').trim();
}

export function getProjectMeta(projectId: string): ProjectMetaRow | undefined {
  if (!projectId) return undefined;
  return db
    .prepare('SELECT id, name, folder_name FROM projects WHERE (id = ? OR CAST(id AS TEXT) = CAST(? AS TEXT))')
    .get(projectId, projectId) as ProjectMetaRow | undefined;
}

export function getPdfishSettings(projectId?: string | null): PdfishSettings {
  const resolvedProjectId = resolveProjectId(projectId);
  const enabled = getConfig('PDFISH_ENABLED', 'true') !== 'false';
  const baseUrl = getConfig('PDFISH_BASE_URL', 'http://localhost:5000').trim() || 'http://localhost:5000';
  const batchId = resolvedProjectId
    ? getConfig(`PDFISH_BATCH_ID_${resolvedProjectId}`, '').trim()
    : '';
  const project = resolvedProjectId ? getProjectMeta(resolvedProjectId) : undefined;
  const defaultFolderId = resolvedProjectId
    ? deriveDefaultPdfishFolderId({
        configuredBatchId: batchId || null,
        projectName: project?.name ?? null,
        projectId: resolvedProjectId,
      })
    : 'slr_queue';

  return {
    enabled,
    baseUrl,
    batchId,
    defaultFolderId,
  };
}

export function savePdfishSettings(params: {
  readonly enabled?: boolean;
  readonly baseUrl?: string;
  readonly projectId?: string | null;
  readonly batchId?: string | null;
}): { ok: true; settings: PdfishSettings } | { ok: false; error: string } {
  if (typeof params.baseUrl === 'string' && params.baseUrl.trim()) {
    const validated = validatePdfishBaseUrl(params.baseUrl);
    if (!validated.ok) return { ok: false, error: validated.error };
    setConfig('PDFISH_BASE_URL', validated.url);
  }
  if (typeof params.enabled === 'boolean') {
    setConfig('PDFISH_ENABLED', String(params.enabled));
  }
  const resolvedProjectId = resolveProjectId(params.projectId);
  if (resolvedProjectId && typeof params.batchId === 'string') {
    setConfig(`PDFISH_BATCH_ID_${resolvedProjectId}`, params.batchId.trim());
  }
  return { ok: true, settings: getPdfishSettings(resolvedProjectId) };
}

export function computeMaxPdfishDownloadBytes(projectId?: string | null): number {
  const limits = getEffectivePdfLimits(projectId);
  return Math.max(DEFAULT_MAX_PDF_DOWNLOAD_BYTES, limits.maxBytes * 2);
}

export function hasVerifiedLocalPdf(row: {
  readonly Local_PDF_Status: string | null;
  readonly Local_PDF_Path: string | null;
}): boolean {
  const status = (row.Local_PDF_Status ?? '').trim().toUpperCase();
  if (!VERIFIED_LOCAL_STATUSES.has(status)) return false;
  const relPath = (row.Local_PDF_Path ?? '').trim();
  if (!relPath) return false;
  const resolved = path.isAbsolute(relPath) ? path.resolve(relPath) : path.resolve(PROJECT_ROOT, relPath);
  return fs.existsSync(resolved);
}

export function resolveSafeRawPdfPath(paperId: string): string {
  const cleanId = paperId.trim();
  if (!cleanId || cleanId.includes('/') || cleanId.includes('\\') || cleanId.includes('..') || cleanId.includes('\0')) {
    throw new Error(`Invalid Paper_ID for raw PDF path: '${paperId}'`);
  }
  const rawDir = path.resolve(PROJECT_ROOT, 'pdf_library', 'raw');
  const destPath = path.resolve(rawDir, `${cleanId}.pdf`);
  if (!destPath.startsWith(rawDir + path.sep)) {
    throw new Error(`Resolved PDF path escapes raw directory: ${destPath}`);
  }
  return destPath;
}

function queryScopedPapers(projectId: string, scope: PdfishScope, paperIds?: readonly string[]): ScopedPaperRow[] {
  if (paperIds && paperIds.length > 0) {
    const cleanIds = Array.from(new Set(paperIds.map((id) => id.trim()).filter(Boolean)));
    if (cleanIds.length === 0) return [];
    const placeholders = cleanIds.map(() => '?').join(', ');
    return db
      .prepare(
        `SELECT Paper_ID, DOI, Title, Authors, Year, Source, Local_PDF_Status, Local_PDF_Path,
                manual_stage, ai_stage, manual_decision, ai_decision
         FROM papers
         WHERE (Project_ID = ? OR CAST(Project_ID AS TEXT) = CAST(? AS TEXT))
           AND Paper_ID IN (${placeholders})`
      )
      .all(projectId, projectId, ...cleanIds) as ScopedPaperRow[];
  }

  const scopeSql = scope === 'stage1_included' ? `AND ${STAGE1_INCLUDE_CLAUSE}` : '';
  return db
    .prepare(
      `SELECT Paper_ID, DOI, Title, Authors, Year, Source, Local_PDF_Status, Local_PDF_Path,
              manual_stage, ai_stage, manual_decision, ai_decision
       FROM papers
       WHERE (Project_ID = ? OR CAST(Project_ID AS TEXT) = CAST(? AS TEXT))
         AND IFNULL(is_duplicate, 0) = 0
         ${scopeSql}`
    )
    .all(projectId, projectId) as ScopedPaperRow[];
}

export function buildProjectQueueCsv(
  projectId: string,
  scope: PdfishScope = 'stage1_included'
): {
  readonly csv: string;
  readonly exportableCount: number;
  readonly missingDoiPendingCount: number;
  readonly totalScopedCount: number;
  readonly alreadyLocalCount: number;
  readonly fileName: string;
} {
  const rows = queryScopedPapers(projectId, scope);
  let alreadyLocalCount = 0;

  const candidates: PdfishQueueCandidate[] = rows.map((row) => {
    const isLocal = hasVerifiedLocalPdf(row);
    if (isLocal) alreadyLocalCount += 1;

    const yearNum =
      typeof row.Year === 'number'
        ? row.Year
        : typeof row.Year === 'string' && row.Year.trim()
          ? Number.parseInt(row.Year.trim(), 10)
          : null;

    return {
      recordId: row.Paper_ID,
      retrievalStatus: isLocal ? 'RETRIEVED' : 'SOUGHT',
      doiNorm: null,
      doi: row.DOI,
      title: row.Title ?? '',
      authors: row.Authors,
      year: Number.isFinite(yearNum) ? yearNum : null,
      venue: row.Source,
      stage1DecisionDate: null,
    };
  });

  const built = buildPdfishQueueCsv(candidates);
  const project = getProjectMeta(projectId);
  const slug = deriveDefaultPdfishFolderId({
    projectName: project?.name ?? null,
    projectId,
  });

  return {
    csv: built.csv,
    exportableCount: built.exportableCount,
    missingDoiPendingCount: built.missingDoiPendingCount,
    totalScopedCount: rows.length,
    alreadyLocalCount,
    fileName: `pdfish_queue_${slug}.csv`,
  };
}

export async function pushProjectQueueToPdfish(params: {
  readonly projectId: string;
  readonly uniqueFolderId: string;
  readonly syncMode: PdfishQueueSyncMode;
  readonly scope: PdfishScope;
  readonly baseUrl?: string;
}): Promise<{
  readonly outcome: PdfishQueuePushOutcome;
  readonly exportableCount: number;
  readonly missingDoiPendingCount: number;
}> {
  const folderCheck = validatePdfishFolderId(params.uniqueFolderId);
  if (!folderCheck.ok) {
    return {
      outcome: { status: 'ERROR', httpStatus: 400, reason: folderCheck.error },
      exportableCount: 0,
      missingDoiPendingCount: 0,
    };
  }

  const settings = getPdfishSettings(params.projectId);
  const urlCheck = validatePdfishBaseUrl(params.baseUrl?.trim() || settings.baseUrl);
  if (!urlCheck.ok) {
    return {
      outcome: { status: 'ERROR', httpStatus: 400, reason: urlCheck.error },
      exportableCount: 0,
      missingDoiPendingCount: 0,
    };
  }

  const built = buildProjectQueueCsv(params.projectId, params.scope);
  if (built.exportableCount === 0) {
    return {
      outcome: {
        status: 'ERROR',
        httpStatus: 400,
        reason:
          built.missingDoiPendingCount > 0
            ? `No exportable papers with valid DOIs found (${built.missingDoiPendingCount} pending record(s) lack a valid DOI).`
            : 'No missing PDFs with valid DOIs match the selected queue scope.',
      },
      exportableCount: 0,
      missingDoiPendingCount: built.missingDoiPendingCount,
    };
  }

  const outcome = await pdfishClient.pushQueueCsv({
    baseUrl: urlCheck.url,
    csvContent: built.csv,
    fileName: built.fileName,
    uniqueFolderId: folderCheck.folderId,
    syncMode: params.syncMode,
  });

  if (outcome.status === 'SUCCESS' && outcome.batchId) {
    setConfig(`PDFISH_BATCH_ID_${params.projectId}`, outcome.batchId);
  }

  return {
    outcome,
    exportableCount: built.exportableCount,
    missingDoiPendingCount: built.missingDoiPendingCount,
  };
}

export async function queryProjectPdfishCandidates(params: {
  readonly projectId: string;
  readonly batchId?: string | null;
  readonly baseUrl?: string;
  readonly paperIds?: readonly string[];
  readonly scope?: PdfishScope;
}): Promise<
  | {
      readonly ok: true;
      readonly baseUrl: string;
      readonly batchId: string;
      readonly scope: PdfishScope;
      readonly totalScoped: number;
      readonly summary: PdfishClassificationResult;
      readonly recordsMeta: Readonly<Record<string, PdfishRecordSummary>>;
    }
  | { readonly ok: false; readonly error: string; readonly httpStatus?: number }
> {
  const settings = getPdfishSettings(params.projectId);
  const urlCheck = validatePdfishBaseUrl(params.baseUrl?.trim() || settings.baseUrl);
  if (!urlCheck.ok) {
    return { ok: false, error: urlCheck.error, httpStatus: 400 };
  }

  let effectiveScope: PdfishScope = params.scope ?? 'stage1_included';
  let rows = queryScopedPapers(params.projectId, effectiveScope, params.paperIds);
  if (!params.scope && !params.paperIds && rows.length === 0) {
    effectiveScope = 'missing';
    rows = queryScopedPapers(params.projectId, effectiveScope);
  }

  const effectiveBatchId = (params.batchId ?? settings.batchId).trim();
  if (rows.length === 0) {
    return {
      ok: true,
      baseUrl: urlCheck.url,
      batchId: effectiveBatchId,
      scope: effectiveScope,
      totalScoped: 0,
      summary: { readyToImport: [], alreadyLocal: [], unavailableInPdfish: [] },
      recordsMeta: {},
    };
  }

  const queryOutcome = await pdfishClient.queryRecords({
    baseUrl: urlCheck.url,
    recordIds: rows.map((r) => r.Paper_ID),
    batchId: effectiveBatchId || null,
  });

  if (queryOutcome.status === 'ERROR') {
    return {
      ok: false,
      error: queryOutcome.reason || 'PDFish query failed.',
      httpStatus: queryOutcome.httpStatus ?? 502,
    };
  }

  const summary = classifyPdfishQueryResults({
    papers: rows.map((r) => ({
      paperId: r.Paper_ID,
      title: r.Title ?? '',
      doi: r.DOI,
      hasLocalPdf: hasVerifiedLocalPdf(r),
    })),
    pdfishRecords: queryOutcome.records,
  });

  return {
    ok: true,
    baseUrl: urlCheck.url,
    batchId: effectiveBatchId,
    scope: effectiveScope,
    totalScoped: rows.length,
    summary,
    recordsMeta: queryOutcome.records,
  };
}

export async function importSinglePaperFromPdfish(params: {
  readonly projectId: string;
  readonly paperId: string;
  readonly batchId?: string | null;
  readonly baseUrl?: string;
  readonly overwrite?: boolean;
  readonly expectedSha256?: string | null;
  readonly retrievalStatus?: string | null;
}): Promise<{
  readonly status: 'imported' | 'skipped' | 'error';
  readonly paperId: string;
  readonly localStatus?: 'DOWNLOADED' | 'NEEDS_REVIEW';
  readonly localPath?: string;
  readonly error?: string;
}> {
  const row = db
    .prepare(
      `SELECT Paper_ID, Local_PDF_Status, Local_PDF_Path
       FROM papers
       WHERE Paper_ID = ? AND (Project_ID = ? OR CAST(Project_ID AS TEXT) = CAST(? AS TEXT))`
    )
    .get(params.paperId, params.projectId, params.projectId) as
    | { Paper_ID: string; Local_PDF_Status: string | null; Local_PDF_Path: string | null }
    | undefined;

  if (!row) {
    return { status: 'error', paperId: params.paperId, error: 'Paper not found in active project.' };
  }

  if (!params.overwrite && hasVerifiedLocalPdf(row)) {
    return { status: 'skipped', paperId: params.paperId };
  }

  const settings = getPdfishSettings(params.projectId);
  const urlCheck = validatePdfishBaseUrl(params.baseUrl?.trim() || settings.baseUrl);
  if (!urlCheck.ok) {
    return { status: 'error', paperId: params.paperId, error: urlCheck.error };
  }

  const effectiveBatchId = (params.batchId ?? settings.batchId).trim() || null;
  let expectedSha = params.expectedSha256 ?? null;
  let retrievalStatus = params.retrievalStatus ?? null;

  if (!expectedSha || !retrievalStatus) {
    const lookup = await pdfishClient.getRecord({
      baseUrl: urlCheck.url,
      recordId: params.paperId,
      batchId: effectiveBatchId,
    });
    if (lookup.status !== 'FOUND' || !lookup.record) {
      return { status: 'error', paperId: params.paperId, error: lookup.reason };
    }
    if (!lookup.record.isValid) {
      return {
        status: 'error',
        paperId: params.paperId,
        error: lookup.record.validityReason || 'Record is not eligible for PDF download in PDFish.',
      };
    }
    expectedSha = lookup.record.sha256 ?? null;
    retrievalStatus = lookup.record.retrievalStatus ?? null;
  }

  let destPath: string;
  let tmpPath = '';
  try {
    destPath = resolveSafeRawPdfPath(params.paperId);
    const pdfBytes = await pdfishClient.downloadPdf({
      baseUrl: urlCheck.url,
      recordId: params.paperId,
      batchId: effectiveBatchId,
      expectedSha256: expectedSha,
      maxDownloadBytes: computeMaxPdfishDownloadBytes(params.projectId),
    });

    const rawDir = path.dirname(destPath);
    if (!fs.existsSync(rawDir)) {
      fs.mkdirSync(rawDir, { recursive: true });
    }

    tmpPath = `${destPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, pdfBytes);
    fs.renameSync(tmpPath, destPath);
    tmpPath = '';

    const localStatus: 'DOWNLOADED' | 'NEEDS_REVIEW' =
      (retrievalStatus ?? '').toUpperCase() === 'NEEDS_REVIEW' ? 'NEEDS_REVIEW' : 'DOWNLOADED';
    const localPath = `pdf_library/raw/${params.paperId.trim()}.pdf`;

    db.prepare(
      `UPDATE papers
       SET Local_PDF_Status = ?, Local_PDF_Path = ?
       WHERE Paper_ID = ? AND (Project_ID = ? OR CAST(Project_ID AS TEXT) = CAST(? AS TEXT))`
    ).run(localStatus, localPath, params.paperId, params.projectId, params.projectId);

    return {
      status: 'imported',
      paperId: params.paperId,
      localStatus,
      localPath,
    };
  } catch (err) {
    if (tmpPath && fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup failure
      }
    }
    return {
      status: 'error',
      paperId: params.paperId,
      error: err instanceof Error ? err.message : 'PDFish download failed.',
    };
  }
}
