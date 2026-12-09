import fs from 'node:fs';
import path from 'node:path';
import db, { PROJECT_ROOT } from '@/lib/db';

const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');

/**
 * Verifies that a file exists, is readable, and begins with the `%PDF-` magic header.
 */
export function hasPdfMagicHeader(filePath: string): boolean {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(5);
    const bytesRead = fs.readSync(fd, buf, 0, 5, 0);
    return bytesRead === 5 && buf.equals(PDF_MAGIC);
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close error
      }
    }
  }
}

function isSafeSingleSegment(val: string): boolean {
  const trimmed = val.trim();
  return Boolean(trimmed) && !trimmed.includes('/') && !trimmed.includes('\\') && !trimmed.includes('..') && !trimmed.includes('\0');
}

export interface StageRepoResult {
  readonly total: number;
  readonly copied: number;
  readonly skipped: number;
  readonly invalid: number;
}

/**
 * Copies verified project PDFs verbatim from `pdf_library/raw/` (or `Local_PDF_Path`)
 * into `pdf_library/repo/<folderName>/` without modifying PDF bytes.
 */
export function stageProjectRepoPdfs(params: {
  readonly projectId: string;
  readonly folderName: string;
  readonly forceUpdate?: boolean;
  readonly shouldCancel?: () => boolean;
  readonly onEvent?: (evt: Record<string, unknown>) => void;
}): StageRepoResult {
  const repoRoot = path.resolve(PROJECT_ROOT, 'pdf_library', 'repo');
  const safeFolder = (params.folderName || '').trim();
  if (!safeFolder || !isSafeSingleSegment(safeFolder)) {
    throw new Error(`Invalid project folder_name for repository staging: '${params.folderName}'`);
  }
  const projectRepoDir = path.resolve(repoRoot, safeFolder);
  if (!projectRepoDir.startsWith(repoRoot + path.sep)) {
    throw new Error(`Resolved repository folder escapes pdf_library/repo: ${projectRepoDir}`);
  }
  if (!fs.existsSync(projectRepoDir)) {
    fs.mkdirSync(projectRepoDir, { recursive: true });
  }

  const statuses = params.forceUpdate ? "('MATCHED', 'DOWNLOADED', 'SYNCED')" : "('MATCHED', 'DOWNLOADED')";
  const rows = db
    .prepare(
      `SELECT Paper_ID, Local_PDF_Path
       FROM papers
       WHERE (Project_ID = ? OR CAST(Project_ID AS TEXT) = CAST(? AS TEXT))
         AND (is_duplicate IS NULL OR is_duplicate = 0)
         AND Local_PDF_Status IN ${statuses}`
    )
    .all(params.projectId, params.projectId) as Array<{ Paper_ID: string; Local_PDF_Path: string | null }>;

  params.onEvent?.({
    event: 'log',
    step: 'sync',
    message: `Staging ${rows.length} verified PDF(s) verbatim to repository folder '${safeFolder}'...`,
  });

  let copied = 0;
  let skipped = 0;
  let invalid = 0;

  for (const row of rows) {
    if (params.shouldCancel?.()) break;
    const paperId = (row.Paper_ID || '').trim();
    if (!isSafeSingleSegment(paperId)) {
      invalid += 1;
      params.onEvent?.({
        event: 'log',
        step: 'sync',
        message: `[WARNING]: Skipping unsafe Paper_ID '${row.Paper_ID}' during repository staging.`,
      });
      continue;
    }

    let srcPath: string | null = null;
    if (row.Local_PDF_Path) {
      const normalizedRel = row.Local_PDF_Path.replace(/\\/g, '/');
      const resolvedLocal = path.isAbsolute(normalizedRel)
        ? path.resolve(normalizedRel)
        : path.resolve(PROJECT_ROOT, normalizedRel);
      if (fs.existsSync(resolvedLocal)) {
        srcPath = resolvedLocal;
      }
    }
    if (!srcPath) {
      const rawCandidate = path.resolve(PROJECT_ROOT, 'pdf_library', 'raw', `${paperId}.pdf`);
      if (fs.existsSync(rawCandidate)) {
        srcPath = rawCandidate;
      }
    }

    if (!srcPath) {
      skipped += 1;
      continue;
    }

    const destPath = path.resolve(projectRepoDir, `${paperId}.pdf`);
    if (!destPath.startsWith(projectRepoDir + path.sep)) {
      invalid += 1;
      continue;
    }

    if (path.resolve(srcPath) === destPath) {
      skipped += 1;
      continue;
    }

    let srcStat: fs.Stats;
    try {
      srcStat = fs.statSync(srcPath);
    } catch {
      skipped += 1;
      continue;
    }

    if (!params.forceUpdate && fs.existsSync(destPath)) {
      try {
        const destStat = fs.statSync(destPath);
        if (
          destStat.size === srcStat.size &&
          Math.abs(destStat.mtimeMs - srcStat.mtimeMs) < 50 &&
          hasPdfMagicHeader(destPath)
        ) {
          skipped += 1;
          continue;
        }
      } catch {
        // Re-copy if destination stat fails
      }
    }

    if (!hasPdfMagicHeader(srcPath)) {
      invalid += 1;
      params.onEvent?.({
        event: 'log',
        step: 'sync',
        message: `[WARNING]: Skipping corrupt/non-PDF file for ${paperId} (missing %PDF- header).`,
      });
      continue;
    }

    const tmpPath = `${destPath}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.copyFileSync(srcPath, tmpPath);
      fs.renameSync(tmpPath, destPath);
      fs.utimesSync(destPath, srcStat.atime, srcStat.mtime);
      copied += 1;
    } catch (err) {
      if (fs.existsSync(tmpPath)) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          // Ignore cleanup error
        }
      }
      invalid += 1;
      params.onEvent?.({
        event: 'log',
        step: 'sync',
        message: `[ERROR]: Failed to stage ${paperId}.pdf: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  params.onEvent?.({
    event: 'log',
    step: 'sync',
    message: `Repository staging complete: ${copied} copied, ${skipped} up-to-date/skipped, ${invalid} skipped/invalid.`,
  });

  return {
    total: rows.length,
    copied,
    skipped,
    invalid,
  };
}
