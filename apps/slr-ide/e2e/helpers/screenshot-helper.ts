import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { evaluateScreenshotRules, type ScreenshotRuleViolation } from './screenshot-rules';

export interface ScreenshotManifestEntry {
  readonly fileName: string;
  readonly captureTime: string;
  readonly gitCommitHash: string;
  readonly dirty?: boolean;
  readonly specName: string;
  readonly viewport: { readonly width: number; readonly height: number };
}

let cachedCommitHash: string | null = null;
export function getGitCommitHash(): string {
  if (cachedCommitHash) return cachedCommitHash;
  try {
    cachedCommitHash = execSync('git rev-parse HEAD', { encoding: 'utf-8' }).trim();
  } catch {
    cachedCommitHash = 'unknown';
  }
  return cachedCommitHash;
}

export function isGitDirty(): boolean {
  try {
    const status = execSync('git status --porcelain', { encoding: 'utf-8' }).trim();
    const lines = status.split('\n').filter((l) => {
      const t = l.trim();
      return t.length > 0 && !t.includes('docs/screenshots') && !t.includes('docs/e2e-results.json');
    });
    return lines.length > 0;
  } catch {
    return false;
  }
}

export interface PageErrorTracker {
  readonly consoleErrors: string[];
  readonly pageErrors: string[];
  readonly apiErrors: string[];
}

const pageTrackerMap = new WeakMap<Page, PageErrorTracker>();

export function attachPageErrorListeners(page: Page): PageErrorTracker {
  let tracker = pageTrackerMap.get(page);
  if (!tracker) {
    const t: PageErrorTracker = {
      consoleErrors: [],
      pageErrors: [],
      apiErrors: [],
    };
    pageTrackerMap.set(page, t);
    tracker = t;

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (text.includes('favicon.ico')) return;
        t.consoleErrors.push(text);
      }
    });

    page.on('pageerror', (err) => {
      t.pageErrors.push(err.message || String(err));
    });

    page.on('response', (res) => {
      const url = res.url();
      if (url.includes('/api/') && res.status() >= 400) {
        t.apiErrors.push(`${res.status()} ${res.request().method()} ${url}`);
      }
    });
  }
  return tracker;
}

export function getScreenshotDir(): string | null {
  if (process.env.SLR_SKIP_SCREENSHOTS === '1') return null;
  const dir = process.env.SLR_SCREENSHOT_DIR?.trim();
  return dir && dir.length > 0 ? dir : null;
}

const sleepMs = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

export function recordManifestEntry(
  dir: string,
  fileName: string,
  specName: string,
  viewport: { width: number; height: number }
): void {
  if (process.env.SLR_SKIP_SCREENSHOTS === '1') return;
  const manifestPath = path.join(dir, 'MANIFEST.json');
  const lockPath = path.join(dir, 'MANIFEST.json.lock');
  let locked = false;
  for (let i = 0; i < 60 && !locked; i++) {
    try { fs.closeSync(fs.openSync(lockPath, 'wx')); locked = true; } catch {
      try { if (Date.now() - fs.statSync(lockPath).mtimeMs > 5000) fs.unlinkSync(lockPath); } catch { /* ignore */ }
      sleepMs(50);
    }
  }
  try {
    let entries: ScreenshotManifestEntry[] = [];
    if (fs.existsSync(manifestPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
        if (Array.isArray(parsed)) entries = parsed.filter((e) => fs.existsSync(path.join(dir, e.fileName)));
      } catch { entries = []; }
    }
    const entry: ScreenshotManifestEntry = {
      fileName, captureTime: new Date().toISOString(), gitCommitHash: getGitCommitHash(),
      dirty: isGitDirty(), specName, viewport,
    };
    const idx = entries.findIndex((e) => e.fileName === fileName);
    if (idx >= 0) entries[idx] = entry; else entries.push(entry);
    entries.sort((a, b) => a.fileName.localeCompare(b.fileName));
    const tmpPath = path.join(dir, `MANIFEST.tmp.${process.pid}.${Date.now()}.json`);
    fs.writeFileSync(tmpPath, JSON.stringify(entries, null, 2) + '\n', 'utf-8');
    for (let attempt = 0; attempt < 10; attempt++) {
      try { fs.renameSync(tmpPath, manifestPath); break; } catch (err) {
        if (attempt === 9) { try { fs.unlinkSync(tmpPath); } catch { /* ignore */ } throw err; }
        sleepMs(100 * (attempt + 1));
      }
    }
  } finally {
    if (locked) try { fs.unlinkSync(lockPath); } catch { /* ignore */ }
  }
}

export async function captureScreenshot(
  page: Page,
  fileName: string,
  specName: string
): Promise<string | null> {
  const tracker = attachPageErrorListeners(page);

  // 1. Fail immediately on Next.js error badge / overlay
  const nextJsOverlayError = await page.evaluate(() => {
    const badge = document.querySelector(
      '[data-nextjs-toast], [data-nextjs-dialog-header], #nextjs__container_build_error_label'
    );
    if (badge) {
      return badge.textContent?.trim() || 'Next.js error overlay / issue badge detected';
    }
    const portal = document.querySelector('nextjs-portal');
    if (portal) {
      const shadow = (portal as HTMLElement).shadowRoot;
      const text = shadow ? shadow.textContent : portal.textContent;
      if (
        text &&
        (text.includes('Issue') ||
          text.includes('Error') ||
          text.includes('Hydration failed'))
      ) {
        return text.trim().slice(0, 200);
      }
    }
    return null;
  });
  if (nextJsOverlayError) {
    throw new Error(
      `Next.js error badge / overlay detected during "${fileName}" in spec "${specName}": ${nextJsOverlayError}`
    );
  }

  // 2. Fail on any unhandled page errors, console.error, or API >= 400
  if (tracker.pageErrors.length > 0) {
    throw new Error(
      `Page error(s) detected during spec "${specName}" before "${fileName}":\n${tracker.pageErrors.join('\n')}`
    );
  }
  if (tracker.consoleErrors.length > 0) {
    throw new Error(
      `Console error(s) detected during spec "${specName}" before "${fileName}":\n${tracker.consoleErrors.join('\n')}`
    );
  }
  if (tracker.apiErrors.length > 0) {
    throw new Error(
      `API response error(s) >= 400 detected during spec "${specName}" before "${fileName}":\n${tracker.apiErrors.join('\n')}`
    );
  }

  if (!fileName.includes('-toast')) {
    await hideSonnerToasts(page);
    const toast = page.locator('[data-sonner-toast]');
    if ((await toast.count()) > 0) {
      await toast.first().waitFor({ state: 'detached', timeout: 3500 }).catch(() => {});
    }
  }

  const violations: ScreenshotRuleViolation[] = await page.evaluate(
    ({ fileNameStr, fnSource }) => {
      const runner = new Function(
        'doc',
        'win',
        'fileName',
        `${fnSource}; return evaluateScreenshotRules(doc, win, fileName);`
      );
      return runner(document, window, fileNameStr);
    },
    {
      fileNameStr: fileName,
      fnSource: evaluateScreenshotRules.toString(),
    }
  );

  if (violations && violations.length > 0) {
    const errorDetails = violations
      .map(
        (v) =>
          `  [Rule ${v.rule}] ${v.message} (Offending: "${v.offendingText ?? ''}")`
      )
      .join('\n');
    throw new Error(
      `Screenshot UI rule violation(s) detected for "${fileName}" in spec "${specName}":\n${errorDetails}`
    );
  }

  const dir = getScreenshotDir();
  if (!dir) return null;
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, fileName);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await page.screenshot({ path: filePath, fullPage: true, animations: 'disabled' });
      break;
    } catch (err) {
      if (attempt === 4) throw err;
      await page.waitForTimeout(250 * (attempt + 1));
    }
  }

  const viewport = page.viewportSize() ?? { width: 1440, height: 900 };
  recordManifestEntry(dir, fileName, specName, viewport);
  return filePath;
}

async function hideSonnerToasts(page: Page): Promise<void> {
  await page.evaluate(() => {
    const toasts = document.querySelectorAll<HTMLElement>('[data-sonner-toast]');
    toasts.forEach((t) => {
      t.style.display = 'none';
      t.style.pointerEvents = 'none';
    });
  });
}

export async function captureAndVerifyScreen(
  page: Page,
  prefix: string,
  specName: string
): Promise<void> {
  attachPageErrorListeners(page);
  await hideSonnerToasts(page);
  await page.waitForTimeout(300);

  await page.setViewportSize({ width: 1440, height: 900 });
  const overflow1440 = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
  expect(overflow1440).toBe(false);

  await captureScreenshot(page, `${prefix}-1440x900-light.png`, specName);

  const axeLight = await new AxeBuilder({ page }).analyze();
  expect(axeLight.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

  await page.getByRole('button', { name: /Theme:/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await hideSonnerToasts(page);
  await page.waitForTimeout(200);

  await captureScreenshot(page, `${prefix}-1440x900-dark.png`, specName);

  const axeDark = await new AxeBuilder({ page }).analyze();
  expect(axeDark.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

  await page.setViewportSize({ width: 1920, height: 1080 });
  await captureScreenshot(page, `${prefix}-1920x1080-dark.png`, specName);

  await page.getByRole('button', { name: /Theme:/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await hideSonnerToasts(page);
  await page.waitForTimeout(200);

  await captureScreenshot(page, `${prefix}-1920x1080-light.png`, specName);
  await page.setViewportSize({ width: 1440, height: 900 });
}
