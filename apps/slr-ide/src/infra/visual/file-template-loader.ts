import fs from 'node:fs';
import path from 'node:path';
import type { FileTemplateLoaderPort, TemplateFileRecord } from '@/application/ports/visual-ports';
import { sha256Hex } from '@/domain/shared/sha256';
import { getIdeRoot, getWorkspaceRoot } from '../paths/workspace-paths';

const SAFE_TEMPLATE_BASENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.ya?ml$/i;

export function isSafeTemplateBasename(fileName: string): boolean {
  if (!fileName || fileName.includes('/') || fileName.includes('\\') || fileName.includes('..') || fileName.includes('\0')) {
    return false;
  }
  return SAFE_TEMPLATE_BASENAME_RE.test(fileName);
}

function resolveTemplatesDir(customDir?: string): string {
  if (customDir) return path.resolve(customDir);
  const ideTemplates = path.resolve(getIdeRoot(), 'templates');
  if (fs.existsSync(ideTemplates)) return ideTemplates;
  return path.resolve(getWorkspaceRoot(), 'templates');
}

const globalForTemplates = globalThis as unknown as {
  __slrTemplateFileCache?: Map<string, { readonly sig: string; readonly record: TemplateFileRecord }>;
};

function getTemplateFileCache(): Map<string, { readonly sig: string; readonly record: TemplateFileRecord }> {
  globalForTemplates.__slrTemplateFileCache ??= new Map();
  return globalForTemplates.__slrTemplateFileCache;
}

function readNormalizedTemplate(fullPath: string, fileName: string, stat?: fs.Stats): TemplateFileRecord {
  const st = stat ?? fs.statSync(fullPath);
  const sig = `${st.mtimeMs}:${st.size}`;
  const cache = getTemplateFileCache();
  const cached = cache.get(fullPath);
  if (cached && cached.sig === sig) return cached.record;
  const yamlText = fs.readFileSync(fullPath, 'utf8').replace(/\r\n/g, '\n');
  const record: TemplateFileRecord = {
    fileName,
    yamlText,
    sha256: sha256Hex(yamlText),
  };
  cache.set(fullPath, { sig, record });
  return record;
}

export class FileTemplateLoader implements FileTemplateLoaderPort {
  private readonly templatesDir: string;

  constructor(customTemplatesDir?: string) {
    this.templatesDir = resolveTemplatesDir(customTemplatesDir);
  }

  listTemplateFiles(): readonly TemplateFileRecord[] {
    if (!fs.existsSync(this.templatesDir)) return [];
    const entries = fs.readdirSync(this.templatesDir, { withFileTypes: true });
    const records: TemplateFileRecord[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !isSafeTemplateBasename(entry.name)) continue;
      const fullPath = path.resolve(this.templatesDir, entry.name);
      if (path.dirname(fullPath) !== this.templatesDir) continue;
      records.push(readNormalizedTemplate(fullPath, entry.name));
    }
    return records.sort((a, b) => a.fileName.localeCompare(b.fileName));
  }

  readTemplateFileByName(fileName: string): TemplateFileRecord | null {
    if (!isSafeTemplateBasename(fileName)) return null;
    const fullPath = path.resolve(this.templatesDir, fileName);
    if (path.dirname(fullPath) !== this.templatesDir) return null;
    if (!fs.existsSync(fullPath)) return null;
    const stat = fs.statSync(fullPath);
    if (!stat.isFile()) return null;
    return readNormalizedTemplate(fullPath, fileName);
  }
}
