import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import db, { getConfig, PROJECT_ROOT } from '@/lib/db';
import { hasPdfMagicHeader } from '@/lib/services/pipeline/repo-stager';
import {
  computeEffectivePdfLimits,
  evaluateOversizedWrongFileFlag,
  type DerivativeMethod,
  type DerivativeStatus,
  type DerivativeValidationResult,
  type DownsampleLadderRungId,
  type EffectivePdfLimits,
} from '@/lib/pdf-optimization/pdf-optimization';
import { optimizeOversizedPdfFile } from '@/lib/pdf-optimization/pdf-lossless-and-image-optimizer';

interface DbDerivativeRow {
  readonly id: string;
  readonly project_id: string;
  readonly paper_id: string;
  readonly original_rel_path: string;
  readonly original_sha256: string;
  readonly derived_sha256: string | null;
  readonly derived_rel_path: string | null;
  readonly original_size_bytes: number;
  readonly derived_size_bytes: number | null;
  readonly page_count: number;
  readonly method: DerivativeMethod;
  readonly ladder_rung: DownsampleLadderRungId | null;
  readonly target_max_bytes: number;
  readonly params_json: string;
  readonly tool_versions_json: string;
  readonly validation_json: string;
  readonly status: DerivativeStatus;
  readonly confirmed_by: string | null;
  readonly confirmed_at: string | null;
  readonly rejection_reason: string | null;
  readonly created_at: string;
}

export interface SerializedDerivativeRecord {
  readonly id: string;
  readonly projectId: string;
  readonly paperId: string;
  readonly originalRelPath: string;
  readonly originalSha256: string;
  readonly derivedSha256: string | null;
  readonly derivedRelPath: string | null;
  readonly originalSizeBytes: number;
  readonly derivedSizeBytes: number | null;
  readonly pageCount: number;
  readonly method: DerivativeMethod;
  readonly ladderRung: DownsampleLadderRungId | null;
  readonly targetMaxBytes: number;
  readonly params: Record<string, unknown>;
  readonly toolVersions: Record<string, string>;
  readonly validation: DerivativeValidationResult | Record<string, unknown>;
  readonly status: DerivativeStatus;
  readonly confirmedBy: string | null;
  readonly confirmedAt: string | null;
  readonly rejectionReason: string | null;
  readonly createdAt: string;
}

export interface OversizedPaperListItem {
  readonly paperId: string;
  readonly title: string;
  readonly doi: string | null;
  readonly localPdfStatus: string | null;
  readonly originalRelPath: string;
  readonly originalSizeBytes: number;
  readonly originalSha256: string;
  readonly pageCount: number;
  readonly exceedsSize: boolean;
  readonly exceedsPages: boolean;
  readonly isConfirmedAndValid: boolean;
  readonly staleReason: string | null;
  readonly latestDerivative: SerializedDerivativeRecord | null;
}

function isSafeSingleSegment(val: string): boolean {
  const trimmed = val.trim();
  return Boolean(trimmed) && !trimmed.includes('/') && !trimmed.includes('\\') && !trimmed.includes('..') && !trimmed.includes('\0');
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function serializeDerivativeRow(row: DbDerivativeRow): SerializedDerivativeRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    paperId: row.paper_id,
    originalRelPath: row.original_rel_path,
    originalSha256: row.original_sha256,
    derivedSha256: row.derived_sha256,
    derivedRelPath: row.derived_rel_path,
    originalSizeBytes: row.original_size_bytes,
    derivedSizeBytes: row.derived_size_bytes,
    pageCount: row.page_count,
    method: row.method,
    ladderRung: row.ladder_rung,
    targetMaxBytes: row.target_max_bytes,
    params: safeJsonParse<Record<string, unknown>>(row.params_json, {}),
    toolVersions: safeJsonParse<Record<string, string>>(row.tool_versions_json, {}),
    validation: safeJsonParse<DerivativeValidationResult | Record<string, unknown>>(row.validation_json, {}),
    status: row.status,
    confirmedBy: row.confirmed_by,
    confirmedAt: row.confirmed_at,
    rejectionReason: row.rejection_reason,
    createdAt: row.created_at,
  };
}

export function getEffectivePdfLimits(projectId?: string | null): EffectivePdfLimits {
  const globalMaxSizeMb = getConfig('PDF_MAX_SIZE_MB', '50');
  const globalMaxPages = getConfig('PDF_MAX_PAGES', '1000');

  let projectMaxSizeMb: number | null = null;
  let projectMaxPages: number | null = null;

  const trimmedId = (projectId ?? '').trim();
  if (trimmedId) {
    const row = db
      .prepare(
        'SELECT pdf_max_size_mb, pdf_max_pages FROM projects WHERE (id = ? OR CAST(id AS TEXT) = CAST(? AS TEXT))'
      )
      .get(trimmedId, trimmedId) as { pdf_max_size_mb: number | null; pdf_max_pages: number | null } | undefined;
    if (row) {
      projectMaxSizeMb = row.pdf_max_size_mb;
      projectMaxPages = row.pdf_max_pages;
    }
  }

  return computeEffectivePdfLimits({
    globalMaxSizeMb,
    globalMaxPages,
    projectMaxSizeMb,
    projectMaxPages,
  });
}

export function resolveSafeDerivedDir(projectId: string): {
  readonly absDir: string;
  readonly relDirPosix: string;
  readonly safeProjectId: string;
} {
  const safeProjectId = projectId.trim();
  if (!isSafeSingleSegment(safeProjectId)) {
    throw new Error(`Invalid projectId for derived PDF directory: '${projectId}'`);
  }
  const derivedRoot = path.resolve(PROJECT_ROOT, 'pdf_library', 'derived');
  const absDir = path.resolve(derivedRoot, safeProjectId);
  if (!absDir.startsWith(derivedRoot + path.sep)) {
    throw new Error(`Resolved derived directory escapes pdf_library/derived: ${absDir}`);
  }
  return {
    absDir,
    relDirPosix: path.posix.join('pdf_library', 'derived', safeProjectId),
    safeProjectId,
  };
}

function resolveConfinedDerivedFilePath(
  relPath: string | null | undefined,
  projectId?: string | null
): string | null {
  if (!relPath) return null;
  let derivedBoundary: string;
  if (projectId && projectId.trim()) {
    try {
      derivedBoundary = resolveSafeDerivedDir(projectId).absDir;
    } catch {
      return null;
    }
  } else {
    derivedBoundary = path.resolve(PROJECT_ROOT, 'pdf_library', 'derived');
  }
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const abs = path.resolve(PROJECT_ROOT, normalized);
  if (!abs.startsWith(derivedBoundary + path.sep)) {
    return null;
  }
  return abs;
}

export function computeFileSha256(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024);
    while (true) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      hash.update(n === buf.length ? buf : buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

export async function readPdfPageCountQuick(filePath: string): Promise<number | null> {
  try {
    const bytes = fs.readFileSync(filePath);
    const doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
    return doc.getPageCount();
  } catch {
    return null;
  }
}

function resolvePaperOriginalPdf(paperId: string, localPdfPath: string | null): {
  readonly absPath: string;
  readonly relPathPosix: string;
} | null {
  if (localPdfPath) {
    const normalized = localPdfPath.replace(/\\/g, '/');
    const abs = path.isAbsolute(normalized)
      ? path.resolve(normalized)
      : path.resolve(PROJECT_ROOT, normalized);
    if (fs.existsSync(abs)) {
      const rel = path.relative(PROJECT_ROOT, abs).replace(/\\/g, '/');
      return { absPath: abs, relPathPosix: rel };
    }
  }
  if (isSafeSingleSegment(paperId)) {
    const rawRel = path.posix.join('pdf_library', 'raw', `${paperId.trim()}.pdf`);
    const rawAbs = path.resolve(PROJECT_ROOT, rawRel);
    if (fs.existsSync(rawAbs)) {
      return { absPath: rawAbs, relPathPosix: rawRel };
    }
  }
  return null;
}

export async function listOversizedProjectPapers(projectId: string): Promise<{
  readonly limits: EffectivePdfLimits;
  readonly papers: ReadonlyArray<OversizedPaperListItem>;
  readonly pendingCount: number;
}> {
  const limits = getEffectivePdfLimits(projectId);
  const paperRows = db
    .prepare(
      `SELECT Paper_ID, Title, DOI, Local_PDF_Status, Local_PDF_Path
       FROM papers
       WHERE (Project_ID = ? OR CAST(Project_ID AS TEXT) = CAST(? AS TEXT))
         AND (is_duplicate IS NULL OR is_duplicate = 0)
         AND Local_PDF_Path IS NOT NULL
         AND TRIM(Local_PDF_Path) != ''`
    )
    .all(projectId, projectId) as Array<{
    Paper_ID: string;
    Title: string | null;
    DOI: string | null;
    Local_PDF_Status: string | null;
    Local_PDF_Path: string | null;
  }>;

  const derivRows = db
    .prepare(
      `SELECT * FROM pdf_file_derivatives
       WHERE (project_id = ? OR CAST(project_id AS TEXT) = CAST(? AS TEXT))
       ORDER BY created_at DESC`
    )
    .all(projectId, projectId) as DbDerivativeRow[];

  const latestByPaperId = new Map<string, DbDerivativeRow>();
  const latestConfirmedByPaperId = new Map<string, DbDerivativeRow>();
  for (const d of derivRows) {
    if (!latestByPaperId.has(d.paper_id)) {
      latestByPaperId.set(d.paper_id, d);
    }
    if (d.status === 'CONFIRMED' && !latestConfirmedByPaperId.has(d.paper_id)) {
      latestConfirmedByPaperId.set(d.paper_id, d);
    }
  }

  const items: OversizedPaperListItem[] = [];
  let pendingCount = 0;

  for (const row of paperRows) {
    const resolved = resolvePaperOriginalPdf(row.Paper_ID, row.Local_PDF_Path);
    if (!resolved) continue;

    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolved.absPath);
    } catch {
      continue;
    }

    const latest = latestByPaperId.get(row.Paper_ID) ?? null;
    const activeConfirmed = latest?.status === 'CONFIRMED' ? latest : (latestConfirmedByPaperId.get(row.Paper_ID) ?? null);
    const exceedsSize = stat.size > limits.maxBytes;

    // Only inspect SHA-256 and page count when oversized or already tracked as derivative
    if (!exceedsSize && !latest) {
      continue;
    }

    const originalSha256 = computeFileSha256(resolved.absPath);
    const detectedPageCount =
      latest && latest.original_sha256 === originalSha256 && latest.page_count > 0
        ? latest.page_count
        : await readPdfPageCountQuick(resolved.absPath);
    const pageCount = detectedPageCount ?? 0;
    const exceedsPages = detectedPageCount === null || pageCount > limits.maxPages || pageCount <= 0;

    let isConfirmedAndValid = false;
    let staleReason: string | null = null;

    if (activeConfirmed) {
      const absDerived = resolveConfinedDerivedFilePath(activeConfirmed.derived_rel_path, projectId);
      if (activeConfirmed.original_sha256 !== originalSha256) {
        staleReason = 'Source PDF changed after approval (SHA-256 mismatch). Re-prepare required.';
      } else if (!absDerived || !fs.existsSync(absDerived)) {
        staleReason = 'Approved derivative file is missing on disk. Re-prepare required.';
      } else if (
        activeConfirmed.derived_size_bytes === null ||
        activeConfirmed.derived_size_bytes > limits.maxBytes
      ) {
        staleReason = `Approved derivative (${((activeConfirmed.derived_size_bytes ?? 0) / (1024 * 1024)).toFixed(2)} MB) exceeds current ${limits.maxSizeMb} MB limit. Re-prepare required.`;
      } else if (detectedPageCount === null || pageCount <= 0) {
        staleReason = 'Unable to read PDF page count. Inspect or re-prepare file.';
      } else if (pageCount > limits.maxPages) {
        staleReason = `PDF has ${pageCount} pages, exceeding current ${limits.maxPages} page limit.`;
      } else {
        isConfirmedAndValid = true;
      }
    }

    if ((exceedsSize || exceedsPages) && !isConfirmedAndValid) {
      pendingCount += 1;
    }

    items.push({
      paperId: row.Paper_ID,
      title: row.Title ?? '',
      doi: row.DOI,
      localPdfStatus: row.Local_PDF_Status,
      originalRelPath: resolved.relPathPosix,
      originalSizeBytes: stat.size,
      originalSha256,
      pageCount,
      exceedsSize,
      exceedsPages,
      isConfirmedAndValid,
      staleReason,
      latestDerivative: latest ? serializeDerivativeRow(latest) : null,
    });
  }

  items.sort((a, b) => b.originalSizeBytes - a.originalSizeBytes);

  return {
    limits,
    papers: items,
    pendingCount,
  };
}

export async function prepareOversizedPdfDerivative(params: {
  readonly projectId: string;
  readonly paperId: string;
  readonly allowWrongFileOverride?: boolean;
}): Promise<
  | { readonly ok: true; readonly derivative: SerializedDerivativeRecord; readonly limits: EffectivePdfLimits }
  | { readonly ok: false; readonly error: string; readonly status: number }
> {
  const projectId = params.projectId.trim();
  const paperId = params.paperId.trim();
  if (!isSafeSingleSegment(paperId)) {
    return { ok: false, error: `Invalid paperId '${params.paperId}'`, status: 400 };
  }

  const paper = db
    .prepare(
      `SELECT Paper_ID, Local_PDF_Status, Local_PDF_Path
       FROM papers
       WHERE Paper_ID = ? AND (Project_ID = ? OR CAST(Project_ID AS TEXT) = CAST(? AS TEXT))`
    )
    .get(paperId, projectId, projectId) as
    | { Paper_ID: string; Local_PDF_Status: string | null; Local_PDF_Path: string | null }
    | undefined;

  if (!paper) {
    return { ok: false, error: `Paper '${paperId}' not found in project '${projectId}'`, status: 404 };
  }

  const resolved = resolvePaperOriginalPdf(paper.Paper_ID, paper.Local_PDF_Path);
  if (!resolved) {
    return { ok: false, error: `Local PDF file not found on disk for '${paperId}'`, status: 404 };
  }
  if (!hasPdfMagicHeader(resolved.absPath)) {
    return { ok: false, error: `Source file for '${paperId}' is not a valid PDF (missing %PDF- header)`, status: 400 };
  }

  const limits = getEffectivePdfLimits(projectId);
  const { absDir, relDirPosix } = resolveSafeDerivedDir(projectId);
  fs.mkdirSync(absDir, { recursive: true });

  const originalSizeBytes = fs.statSync(resolved.absPath).size;
  const originalSha256 = computeFileSha256(resolved.absPath);
  const pageCount = (await readPdfPageCountQuick(resolved.absPath)) ?? 0;
  const nowIso = new Date().toISOString();

  const wrongCheck = evaluateOversizedWrongFileFlag({
    pageCount,
    maxPages: limits.maxPages,
    fileCheckStatus: paper.Local_PDF_Status === 'NEEDS_REVIEW' ? 'INVALID' : 'OK',
    allowWrongFileOverride: params.allowWrongFileOverride,
  });

  if (wrongCheck.flagged) {
    const id = crypto.randomUUID();
    const validationObj = {
      passed: false,
      hardBlocked: wrongCheck.hardBlocked,
      reasons: wrongCheck.reasons,
      failureReason: `Pre-check flagged PDF: ${wrongCheck.reasons.join(', ')}`,
    };
    db.prepare(
      `INSERT INTO pdf_file_derivatives (
        id, project_id, paper_id, original_rel_path, original_sha256,
        derived_sha256, derived_rel_path, original_size_bytes, derived_size_bytes,
        page_count, method, ladder_rung, target_max_bytes,
        params_json, tool_versions_json, validation_json, status, created_at
      ) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, NULL, ?, 'WRONG_FILE_CHECK', NULL, ?, ?, '{}', ?, 'WRONG_FILE', ?)`
    ).run(
      id,
      projectId,
      paperId,
      resolved.relPathPosix,
      originalSha256,
      originalSizeBytes,
      pageCount,
      limits.maxBytes,
      JSON.stringify({ allowWrongFileOverride: Boolean(params.allowWrongFileOverride), reasons: wrongCheck.reasons }),
      JSON.stringify(validationObj),
      nowIso
    );

    const inserted = db
      .prepare('SELECT * FROM pdf_file_derivatives WHERE id = ? AND (project_id = ? OR CAST(project_id AS TEXT) = CAST(? AS TEXT))')
      .get(id, projectId, projectId) as DbDerivativeRow;
    return { ok: true, derivative: serializeDerivativeRow(inserted), limits };
  }

  const opt = await optimizeOversizedPdfFile({
    originalPath: resolved.absPath,
    derivedDir: absDir,
    originalFileId: paperId,
    targetBytes: limits.targetBytes,
    maxPages: limits.maxPages,
  });

  const derivedRelPath = opt.derivedPath
    ? path.posix.join(relDirPosix, path.basename(opt.derivedPath))
    : null;
  const id = crypto.randomUUID();

  db.prepare(
    `INSERT INTO pdf_file_derivatives (
      id, project_id, paper_id, original_rel_path, original_sha256,
      derived_sha256, derived_rel_path, original_size_bytes, derived_size_bytes,
      page_count, method, ladder_rung, target_max_bytes,
      params_json, tool_versions_json, validation_json, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    projectId,
    paperId,
    resolved.relPathPosix,
    originalSha256,
    opt.derivedSha256,
    derivedRelPath,
    originalSizeBytes,
    opt.derivedSizeBytes,
    pageCount,
    opt.method,
    opt.ladderRung,
    limits.maxBytes,
    JSON.stringify({ targetBytes: limits.targetBytes, maxPages: limits.maxPages, imageStats: opt.imageStats }),
    JSON.stringify(opt.toolVersions),
    JSON.stringify(opt.validation),
    opt.status,
    nowIso
  );

  const inserted = db
    .prepare('SELECT * FROM pdf_file_derivatives WHERE id = ? AND (project_id = ? OR CAST(project_id AS TEXT) = CAST(? AS TEXT))')
    .get(id, projectId, projectId) as DbDerivativeRow;
  return { ok: true, derivative: serializeDerivativeRow(inserted), limits };
}

export function decideOversizedPdfDerivative(params: {
  readonly projectId: string;
  readonly derivativeId: string;
  readonly action: 'CONFIRM' | 'REJECT';
  readonly confirmedBy?: string | null;
  readonly rejectionReason?: string | null;
}):
  | { readonly ok: true; readonly derivative: SerializedDerivativeRecord }
  | { readonly ok: false; readonly error: string; readonly status: number } {
  const projectId = params.projectId.trim();
  const row = db
    .prepare(
      `SELECT * FROM pdf_file_derivatives
       WHERE id = ? AND (project_id = ? OR CAST(project_id AS TEXT) = CAST(? AS TEXT))`
    )
    .get(params.derivativeId, projectId, projectId) as DbDerivativeRow | undefined;

  if (!row) {
    return { ok: false, error: 'Derivative record not found in project.', status: 404 };
  }

  const nowIso = new Date().toISOString();

  if (params.action === 'CONFIRM') {
    if (row.status !== 'PENDING_CONFIRMATION') {
      return {
        ok: false,
        error: `Only PENDING_CONFIRMATION derivatives can be approved (current: ${row.status}).`,
        status: 409,
      };
    }
    const absDerived = resolveConfinedDerivedFilePath(row.derived_rel_path, projectId);
    if (!absDerived || !fs.existsSync(absDerived) || !hasPdfMagicHeader(absDerived)) {
      return { ok: false, error: 'Derived PDF file is missing or invalid on disk.', status: 409 };
    }
    const limits = getEffectivePdfLimits(projectId);
    const derivedSize = fs.statSync(absDerived).size;
    if (derivedSize > limits.maxBytes) {
      return {
        ok: false,
        error: `Derived PDF (${(derivedSize / (1024 * 1024)).toFixed(2)} MB) exceeds current ${limits.maxSizeMb} MB limit. Re-prepare first.`,
        status: 409,
      };
    }

    db.prepare(
      `UPDATE pdf_file_derivatives
       SET status = 'REJECTED', rejection_reason = 'Superseded by newer confirmed derivative'
       WHERE id != ? AND paper_id = ? AND status = 'CONFIRMED'
         AND (project_id = ? OR CAST(project_id AS TEXT) = CAST(? AS TEXT))`
    ).run(row.id, row.paper_id, projectId, projectId);

    db.prepare(
      `UPDATE pdf_file_derivatives
       SET status = 'CONFIRMED', confirmed_by = ?, confirmed_at = ?, rejection_reason = NULL
       WHERE id = ? AND (project_id = ? OR CAST(project_id AS TEXT) = CAST(? AS TEXT))`
    ).run((params.confirmedBy ?? 'user').trim() || 'user', nowIso, row.id, projectId, projectId);
  } else {
    const absDerived = resolveConfinedDerivedFilePath(row.derived_rel_path, projectId);
    const otherRefsRow = row.derived_rel_path
      ? (db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM pdf_file_derivatives
             WHERE id != ? AND derived_rel_path = ? AND status IN ('PENDING_CONFIRMATION', 'CONFIRMED')
               AND (project_id = ? OR CAST(project_id AS TEXT) = CAST(? AS TEXT))`
          )
          .get(row.id, row.derived_rel_path, projectId, projectId) as { cnt: number } | undefined)
      : undefined;
    const hasOtherRefs = (otherRefsRow?.cnt ?? 0) > 0;
    if (absDerived && !hasOtherRefs && fs.existsSync(absDerived)) {
      try {
        fs.rmSync(absDerived, { force: true });
      } catch {
        // Ignore cleanup failure
      }
    }
    db.prepare(
      `UPDATE pdf_file_derivatives
       SET status = 'REJECTED', rejection_reason = ?, derived_rel_path = NULL
       WHERE id = ? AND (project_id = ? OR CAST(project_id AS TEXT) = CAST(? AS TEXT))`
    ).run((params.rejectionReason ?? 'Rejected by reviewer').trim() || 'Rejected by reviewer', row.id, projectId, projectId);
  }

  const updated = db
    .prepare('SELECT * FROM pdf_file_derivatives WHERE id = ? AND (project_id = ? OR CAST(project_id AS TEXT) = CAST(? AS TEXT))')
    .get(row.id, projectId, projectId) as DbDerivativeRow;
  return { ok: true, derivative: serializeDerivativeRow(updated) };
}

export type ResolvePdfForLlmResult =
  | {
      readonly ok: true;
      readonly filePath: string;
      readonly usedDerivative: boolean;
      readonly derivativeId?: string;
      readonly sizeBytes: number;
      readonly pageCount: number;
      readonly limits: EffectivePdfLimits;
    }
  | {
      readonly ok: false;
      readonly reason: 'MISSING_FILE' | 'INVALID_PDF' | 'PDF_EXCEEDS_MAX_PAGES' | 'OVERSIZED_NEEDS_PREP';
      readonly message: string;
      readonly sizeBytes?: number;
      readonly maxBytes: number;
      readonly limits: EffectivePdfLimits;
    };

/**
 * Enforces configured size and page limits before sending a PDF to an LLM endpoint.
 * If oversized, checks for a confirmed, SHA-256-matched, within-limit derivative.
 */
export async function resolvePdfForLlmSend(params: {
  readonly projectId?: string | null;
  readonly paperId?: string | null;
  readonly originalPath: string;
  readonly transportCapBytes?: number;
}): Promise<ResolvePdfForLlmResult> {
  const limits = getEffectivePdfLimits(params.projectId);
  const effectiveMaxBytes =
    typeof params.transportCapBytes === 'number' && params.transportCapBytes > 0
      ? Math.min(limits.maxBytes, params.transportCapBytes)
      : limits.maxBytes;

  if (!params.originalPath || !fs.existsSync(params.originalPath)) {
    return {
      ok: false,
      reason: 'MISSING_FILE',
      message: `PDF file not found: ${params.originalPath}`,
      maxBytes: effectiveMaxBytes,
      limits,
    };
  }

  if (!hasPdfMagicHeader(params.originalPath)) {
    return {
      ok: false,
      reason: 'INVALID_PDF',
      message: `File is not a valid PDF (missing %PDF- header): ${params.originalPath}`,
      maxBytes: effectiveMaxBytes,
      limits,
    };
  }

  const origSize = fs.statSync(params.originalPath).size;
  const pageCount = await readPdfPageCountQuick(params.originalPath);
  if (pageCount === null || pageCount <= 0) {
    return {
      ok: false,
      reason: 'INVALID_PDF',
      message: 'Unable to determine PDF page count (file may be malformed or unreadable).',
      sizeBytes: origSize,
      maxBytes: effectiveMaxBytes,
      limits,
    };
  }
  if (pageCount > limits.maxPages) {
    return {
      ok: false,
      reason: 'PDF_EXCEEDS_MAX_PAGES',
      message: `PDF has ${pageCount} pages, exceeding the configured limit of ${limits.maxPages} pages.`,
      sizeBytes: origSize,
      maxBytes: effectiveMaxBytes,
      limits,
    };
  }

  if (origSize <= effectiveMaxBytes) {
    return {
      ok: true,
      filePath: params.originalPath,
      usedDerivative: false,
      sizeBytes: origSize,
      pageCount,
      limits,
    };
  }

  const projectId = (params.projectId ?? '').trim();
  const paperId = (params.paperId ?? '').trim();
  if (projectId && paperId) {
    const origSha = computeFileSha256(params.originalPath);
    const row = db
      .prepare(
        `SELECT * FROM pdf_file_derivatives
         WHERE (project_id = ? OR CAST(project_id AS TEXT) = CAST(? AS TEXT))
           AND paper_id = ?
           AND status = 'CONFIRMED'
           AND original_sha256 = ?
         ORDER BY created_at DESC
         LIMIT 1`
      )
      .get(projectId, projectId, paperId, origSha) as DbDerivativeRow | undefined;

    if (row) {
      const absDerived = resolveConfinedDerivedFilePath(row.derived_rel_path, projectId);
      if (absDerived && fs.existsSync(absDerived) && hasPdfMagicHeader(absDerived)) {
        const derivedSize = fs.statSync(absDerived).size;
        if (derivedSize <= effectiveMaxBytes && row.page_count <= limits.maxPages) {
          return {
            ok: true,
            filePath: absDerived,
            usedDerivative: true,
            derivativeId: row.id,
            sizeBytes: derivedSize,
            pageCount: row.page_count,
            limits,
          };
        }
      }
    }
  }

  const origMb = (origSize / (1024 * 1024)).toFixed(2);
  const limitMb = (effectiveMaxBytes / (1024 * 1024)).toFixed(2);
  const isStrictInlineCap =
    typeof params.transportCapBytes === 'number' &&
    params.transportCapBytes > 0 &&
    params.transportCapBytes < limits.maxBytes;
  const message = isStrictInlineCap
    ? `PDF (${origMb} MB) exceeds the ${limitMb} MB inline upload cap (project limit is ${limits.maxSizeMb} MB). Temporarily lower the PDF size limit to <= ${limitMb} MB before running Oversized PDF Prep or use the Files API pipeline.`
    : `PDF (${origMb} MB) exceeds the ${limitMb} MB limit and has no approved derivative within limit. Open Oversized PDF Prep to create and confirm a validated derivative.`;
  return {
    ok: false,
    reason: 'OVERSIZED_NEEDS_PREP',
    message,
    sizeBytes: origSize,
    maxBytes: effectiveMaxBytes,
    limits,
  };
}
