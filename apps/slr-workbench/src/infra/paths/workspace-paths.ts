import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function getCurrentModuleDir(): string {
  if (typeof __dirname !== 'undefined') {
    return __dirname;
  }
  return path.dirname(fileURLToPath(import.meta.url));
}

function hasWorkspacePackageJson(dir: string): boolean {
  const pkgPath = path.join(/*turbopackIgnore: true*/ dir, 'package.json');
  if (!fs.existsSync(/*turbopackIgnore: true*/ pkgPath)) {
    return false;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ pkgPath, 'utf8')) as {
      workspaces?: unknown;
    };
    return Array.isArray(parsed.workspaces);
  } catch {
    return false;
  }
}

function walkUpToWorkspaceRoot(startDir: string): string | null {
  let current = path.resolve(/*turbopackIgnore: true*/ startDir);
  while (true) {
    if (hasWorkspacePackageJson(current)) {
      return current;
    }
    const pkgPath = path.join(/*turbopackIgnore: true*/ current, 'package.json');
    const gitPath = path.join(/*turbopackIgnore: true*/ current, '.git');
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

export function getWorkspaceRoot(startDir: string = getCurrentModuleDir()): string {
  const explicit = process.env.SLR_REPO_ROOT?.trim();
  if (explicit) {
    return path.resolve(/*turbopackIgnore: true*/ explicit);
  }
  return (
    walkUpToWorkspaceRoot(startDir) ??
    walkUpToWorkspaceRoot(process.cwd()) ??
    path.resolve(/*turbopackIgnore: true*/ process.cwd())
  );
}

export function getIdeRoot(): string {
  const explicit = process.env.SLR_IDE_ROOT?.trim();
  if (explicit) {
    return path.resolve(/*turbopackIgnore: true*/ explicit);
  }
  const cwd = path.resolve(/*turbopackIgnore: true*/ process.cwd());
  if (fs.existsSync(path.join(/*turbopackIgnore: true*/ cwd, 'src', 'infra', 'db', 'schema.ts'))) {
    return cwd;
  }
  return path.join(getWorkspaceRoot(), 'apps', 'slr-workbench');
}

export function getDataRoot(): string {
  const explicit = process.env.SLR_DATA_DIR?.trim();
  if (explicit) {
    return path.resolve(getWorkspaceRoot(), explicit);
  }
  return path.join(getWorkspaceRoot(), 'data');
}

export function getBackupRoot(): string {
  const explicit = process.env.SLR_BACKUP_DIR?.trim();
  if (explicit) {
    return path.resolve(getWorkspaceRoot(), explicit);
  }
  return path.join(getWorkspaceRoot(), 'backups');
}

export function resolveNodeModuleFile(subpath: string): string {
  const cleanSubpath = subpath.replace(/^\/+/, '');
  const candidates = [
    path.join(getIdeRoot(), 'node_modules', cleanSubpath),
    path.join(getWorkspaceRoot(), 'node_modules', cleanSubpath),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(/*turbopackIgnore: true*/ candidate)) {
      return candidate;
    }
  }
  return candidates[1]!;
}
