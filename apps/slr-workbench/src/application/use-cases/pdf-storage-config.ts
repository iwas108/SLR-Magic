import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { err, ok, type Result } from '@/domain/shared/result';

/**
 * Returns the directory of the current module, supporting both CommonJS and ESM environments.
 */
export function getModuleDir(): string {
  if (typeof __dirname !== 'undefined') {
    return __dirname;
  }
  return path.dirname(fileURLToPath(import.meta.url));
}

function walkUpToRepoRoot(dir: string): string | null {
  let current = path.resolve(/*turbopackIgnore: true*/ dir);
  while (true) {
    const pkgPath = path.join(current, 'package.json');
    const gitPath = path.join(current, '.git');
    if (
      fs.existsSync(/*turbopackIgnore: true*/ pkgPath) &&
      fs.existsSync(/*turbopackIgnore: true*/ gitPath)
    ) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

/**
 * Resolves the repository root by checking SLR_REPO_ROOT, or walking up from the start
 * directory (and falling back to process.cwd() when bundled under Turbopack virtual paths
 * such as /ROOT/...) until a directory containing both package.json and .git is found.
 */
export function findRepoRoot(startDir: string = getModuleDir()): string {
  const custom = process.env.SLR_REPO_ROOT;
  if (custom && custom.trim().length > 0) {
    return path.resolve(custom.trim());
  }

  const fromStart = walkUpToRepoRoot(startDir);
  if (fromStart) {
    return fromStart;
  }

  const fromCwd = walkUpToRepoRoot(process.cwd());
  if (fromCwd) {
    return fromCwd;
  }

  return path.resolve(/*turbopackIgnore: true*/ process.cwd());
}

/**
 * Repository root resolved once at module load time.
 * Resolved by walking up from the module (or process.cwd() under Turbopack) to package.json + .git, or via SLR_REPO_ROOT.
 */
export const REPO_ROOT = findRepoRoot();

/**
 * Tracks contexts that have already logged the resolved PDF root to prevent log spam.
 */
const loggedRootContexts = new Set<string>();

/**
 * Checks the active Node.js runtime version and returns a diagnostic summary.
 */
export function checkNodeRuntimeVersion(versionStr: string = process.versions.node): {
  readonly version: string;
  readonly major: number;
  readonly minor: number;
  readonly isSupported: boolean;
} {
  const parts = versionStr.split('.').map((p) => Number.parseInt(p, 10));
  const major = Number.isFinite(parts[0]) ? (parts[0] as number) : 0; // invariant-ok: version parse fallback
  const minor = Number.isFinite(parts[1]) ? (parts[1] as number) : 0; // invariant-ok: version parse fallback
  return {
    version: versionStr,
    major,
    minor,
    isSupported: major >= 20,
  };
}

/**
 * Logs the Node.js runtime version and resolved PDF root directory once per context ('Web' or 'Worker').
 */
export function logResolvedPdfRootOnce(context: 'Web' | 'Worker'): void {
  if (loggedRootContexts.has(context)) {
    return;
  }
  loggedRootContexts.add(context);
  const root = getResolvedPdfRoot();
  const nodeCheck = checkNodeRuntimeVersion();
  console.log(
    `[${context}] Resolved PDF root: ${root} (Node v${nodeCheck.version}, supported=${nodeCheck.isSupported})`
  );
}

/**
 * Returns the effective PDF root directory.
 * When SLR_PDF_ROOT is configured in environment, resolves against it;
 * otherwise defaults to the repository root.
 */
export function getResolvedPdfRoot(): string {
  const custom = process.env.SLR_PDF_ROOT;
  if (custom && custom.trim().length > 0) {
    return path.resolve(custom.trim());
  }
  return REPO_ROOT;
}

/**
 * Guards that relative paths must reside under allowed PDF storage subpaths
 * ('pdfs/' or 'pdf_library/'). Refuses anything else (e.g. 'data/', '.env').
 */
export function isAllowedPdfSubpath(normalizedRelPath: string): boolean {
  const norm = normalizedRelPath.replace(/\\/g, '/');
  if (norm.startsWith('/') || norm.split('/').includes('..')) return false;
  return norm.startsWith('pdfs/') || norm.startsWith('pdf_library/');
}

/**
 * Detects whether execution is running inside an automated test runner (Vitest or Playwright).
 */
export function isTestRunnerActive(): boolean {
  return Boolean(process.env.VITEST) || process.env.PLAYWRIGHT === '1';
}

/**
 * Validates that test execution has an isolated PDF root configured.
 * When running under Vitest or Playwright, SLR_PDF_ROOT must be explicitly set.
 * Returns an error message if violated, or null if valid.
 */
export function assertIsolatedPdfRootConfigured(): string | null {
  if (isTestRunnerActive()) {
    const root = process.env.SLR_PDF_ROOT;
    if (!root || root.trim().length === 0) {
      return 'PDF operations forbidden under test without SLR_PDF_ROOT';
    }
  }
  return null;
}

/**
 * Persists raw PDF content to storage with security and integrity checks:
 * 1. Under test (Vitest or Playwright), SLR_PDF_ROOT must be explicitly set to isolate test files.
 * 2. Path traversal (..) or outside allowed prefixes is refused.
 * 3. If target file exists with matching SHA-256, it is reused.
 * 4. If target file exists with different SHA-256, returns CONFLICT error.
 * 5. Write failure returns error visibly without creating rows.
 */
export function persistRawContent(relPath: string, buf: Buffer): Result<void> {
  const isolationError = assertIsolatedPdfRootConfigured();
  if (isolationError) {
    return err('VALIDATION_ERROR', isolationError);
  }

  const normRel = relPath.replace(/\\/g, '/');
  if (!isAllowedPdfSubpath(normRel)) {
    return err('VALIDATION_ERROR', `Relative path must start with allowed prefix: ${normRel}`);
  }

  const root = getResolvedPdfRoot();
  const abs = path.resolve(root, normRel);
  const rel = path.relative(root, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return err('VALIDATION_ERROR', `Path traversal forbidden: ${relPath}`);
  }

  // Check existing file
  if (fs.existsSync(/*turbopackIgnore: true*/ abs)) {
    try {
      const existingBuf = fs.readFileSync(/*turbopackIgnore: true*/ abs);
      const existingSha = crypto.createHash('sha256').update(existingBuf).digest('hex');
      const incomingSha = crypto.createHash('sha256').update(buf).digest('hex');
      if (existingSha === incomingSha) {
        return ok(undefined);
      }
      return err('CONFLICT', `Target file already exists with different content hash (${abs}).`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return err('VALIDATION_ERROR', `Failed reading existing file at ${abs}: ${msg}`);
    }
  }

  // Write new file
  try {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, buf);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return err('VALIDATION_ERROR', `Failed writing file to ${abs}: ${msg}`);
  }

  return ok(undefined);
}
