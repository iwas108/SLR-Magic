import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ExplorerBundleAssets, ExplorerBundleLoaderPort } from '@/application/ports/visual-ports';
import { getIdeRoot } from '../paths/workspace-paths';

interface CachedFileEntry {
  readonly sig: string;
  readonly content: string;
  readonly byteLength: number;
}

const globalForBundle = globalThis as unknown as {
  __slrExplorerBundleCache?: {
    bundleJs: CachedFileEntry | null;
    bundleCss: CachedFileEntry | null;
    shellHtml: CachedFileEntry | null;
    commitHash: string | null;
  };
};

function getBundleCache() {
  globalForBundle.__slrExplorerBundleCache ??= {
    bundleJs: null,
    bundleCss: null,
    shellHtml: null,
    commitHash: null,
  };
  return globalForBundle.__slrExplorerBundleCache;
}

function readCachedFile(
  filePath: string,
  cache: CachedFileEntry | null
): CachedFileEntry {
  const st = fs.statSync(filePath);
  const sig = `${filePath}:${st.mtimeMs}:${st.size}`;
  if (cache && cache.sig === sig) return cache;
  const content = fs.readFileSync(filePath, 'utf8');
  return { sig, content, byteLength: Buffer.byteLength(content, 'utf8') };
}

function resolveAppRoot(): string {
  return getIdeRoot();
}

function getAppCommitHash(rootDir: string): string {
  const cache = getBundleCache();
  if (cache.commitHash) return cache.commitHash;
  try {
    cache.commitHash = execSync('git rev-parse --short HEAD', { cwd: rootDir, encoding: 'utf8' }).trim() || 'unknown';
  } catch {
    cache.commitHash = 'unknown';
  }
  return cache.commitHash;
}

function loadOrBuildAssets(rootDir: string): { readonly js: CachedFileEntry; readonly css: CachedFileEntry } {
  const cache = getBundleCache();
  const generatedJsPath = path.resolve(rootDir, 'src/infra/visual/explorer-bundle.generated.txt');
  const generatedCssPath = path.resolve(rootDir, 'src/infra/visual/explorer-styles.generated.txt');
  if (!fs.existsSync(generatedJsPath) || !fs.existsSync(generatedCssPath)) {
    const scriptPath = path.resolve(rootDir, 'scripts/build-explorer-bundle.mjs');
    execFileSync(process.execPath, [scriptPath], { cwd: rootDir, stdio: 'pipe' });
  }
  cache.bundleJs = readCachedFile(generatedJsPath, cache.bundleJs);
  cache.bundleCss = readCachedFile(generatedCssPath, cache.bundleCss);
  return { js: cache.bundleJs, css: cache.bundleCss };
}

export class ExplorerBundleLoader implements ExplorerBundleLoaderPort {
  loadBundleAssets(): ExplorerBundleAssets {
    const cache = getBundleCache();
    const rootDir = resolveAppRoot();
    const shellPath = path.resolve(rootDir, 'src/explorer/explorer-shell.html');
    cache.shellHtml = readCachedFile(shellPath, cache.shellHtml);
    const { js, css } = loadOrBuildAssets(rootDir);
    return {
      shellHtml: cache.shellHtml.content,
      inlineCss: css.content,
      inlineJs: js.content,
      appCommitHash: getAppCommitHash(rootDir),
      baseAssetBytes: cache.shellHtml.byteLength + css.byteLength + js.byteLength,
    };
  }
}
