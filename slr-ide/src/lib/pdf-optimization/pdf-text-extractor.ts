import child_process from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '@/lib/db';

export interface ExtractedWorkerPage {
  readonly pageNumber: number;
  readonly textRaw: string;
}

export interface ExtractedWorkerResult {
  readonly pageCount: number;
  readonly pages: ReadonlyArray<ExtractedWorkerPage>;
  readonly extractionFailed?: boolean;
}

const WORKER_SCRIPT_NAME = 'extract-worker.mjs';

export function getPdfExtractWorkerPath(): string {
  const candidates = [
    path.resolve(PROJECT_ROOT, 'src', 'lib', 'pdf-optimization', WORKER_SCRIPT_NAME),
    path.resolve(process.cwd(), 'src', 'lib', 'pdf-optimization', WORKER_SCRIPT_NAME),
    path.resolve(__dirname, WORKER_SCRIPT_NAME),
  ];
  for (const p of candidates) {
    if (fs.existsSync(/*turbopackIgnore: true*/ p)) return p;
  }
  return candidates[0]!;
}

/**
 * Extracts per-page raw text using `pdfjs-dist/legacy/build/pdf.mjs` in an isolated Node process.
 */
export function extractPdfPagesNode(filePath: string): Promise<ExtractedWorkerResult> {
  return new Promise((resolve) => {
    const workerPath = getPdfExtractWorkerPath();
    const child = child_process.spawn(process.execPath, [workerPath, filePath], {
      cwd: PROJECT_ROOT,
      stdio: ['ignore', 'pipe', 'ignore'],
    });

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const maxBytes = 64 * 1024 * 1024;
    let timedOut = false;
    let overflowed = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {
        // Ignore kill error
      }
      resolve({ pageCount: 0, pages: [], extractionFailed: true });
    }, 60_000);

    child.stdout.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        overflowed = true;
        try {
          child.kill();
        } catch {
          // Ignore kill error
        }
        return;
      }
      chunks.push(chunk);
    });

    child.on('error', () => {
      clearTimeout(timer);
      resolve({ pageCount: 0, pages: [], extractionFailed: true });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) return;
      if (code !== 0 || overflowed || chunks.length === 0) {
        resolve({ pageCount: 0, pages: [], extractionFailed: true });
        return;
      }
      try {
        const stdout = Buffer.concat(chunks).toString('utf8');
        const parsed = JSON.parse(stdout) as {
          pageCount?: number;
          pages?: Array<{ pageNumber: number; textRaw: string }>;
        };
        resolve({
          pageCount: parsed.pageCount || 0,
          pages: parsed.pages || [],
          extractionFailed: false,
        });
      } catch {
        resolve({ pageCount: 0, pages: [], extractionFailed: true });
      }
    });
  });
}
