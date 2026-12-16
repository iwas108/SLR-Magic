import child_process from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  ExtractedDocumentContent,
  PdfTextExtractorPort,
  ScannedFolderCandidateFile,
} from '@/application/ports';
import { getIdeRoot } from '../paths/workspace-paths';

export interface ExtractedWorkerResult extends ExtractedDocumentContent {
  readonly extractionFailed?: boolean;
}

const WORKER_SCRIPT_NAME = 'extract-worker.mjs';

export function getWorkerScriptPath(): string {
  const candidates = [
    path.resolve(__dirname, WORKER_SCRIPT_NAME),
    path.resolve(getIdeRoot(), 'src', 'infra', 'fulltext', WORKER_SCRIPT_NAME),
    path.resolve(process.cwd(), 'src', 'infra', 'fulltext', WORKER_SCRIPT_NAME),
    path.resolve(__dirname, '..', '..', 'src', 'infra', 'fulltext', WORKER_SCRIPT_NAME),
    path.resolve(__dirname, '..', WORKER_SCRIPT_NAME),
  ];
  for (const p of candidates) {
    if (fs.existsSync(/*turbopackIgnore: true*/ p)) return p;
  }
  return candidates[0]!;
}

export function extractPdfWithWorker(filePath: string): Promise<ExtractedWorkerResult> {
  return new Promise((resolve) => {
    const workerPath = getWorkerScriptPath();
    const child = child_process.spawn(process.execPath, [workerPath, filePath], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let totalBytes = 0;
    const maxBytes = 50 * 1024 * 1024;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {
        // ignore
      }
      resolve({ pageCount: 0, metadataDoi: null, pages: [], extractionFailed: true });
    }, 60000);

    child.stdout.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        child.kill();
        return;
      }
      stdout += chunk.toString('utf8');
    });

    child.on('error', () => {
      clearTimeout(timer);
      resolve({ pageCount: 0, metadataDoi: null, pages: [], extractionFailed: true });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) return;
      if (code !== 0 || !stdout) {
        resolve({ pageCount: 0, metadataDoi: null, pages: [], extractionFailed: true });
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as {
          extractorVersion?: number;
          pageCount: number;
          metadataDoi: string | null;
          pages: Array<{ pageNumber: number; textRaw: string }>;
        };
        resolve({
          pageCount: parsed.pageCount || 0,
          metadataDoi: parsed.metadataDoi || null,
          pages: parsed.pages || [],
          extractorVersion: parsed.extractorVersion ?? 2,
          extractionFailed: false,
        });
      } catch {
        resolve({ pageCount: 0, metadataDoi: null, pages: [], extractionFailed: true });
      }
    });
  });
}

function extractMetadataDoiFromRaw(raw: string): string | null {
  const pdfMetaMatch = raw.match(
    /\/(?:doi|DOI|Subject)\s*\(([^)]*10\.\d{4,9}\/[^)]+)\)/
  );
  if (pdfMetaMatch?.[1]) {
    return pdfMetaMatch[1].trim();
  }
  const headerMatch = raw.match(/^Metadata-DOI:\s*(.+)$/im);
  if (headerMatch?.[1]) {
    return headerMatch[1].trim();
  }
  return null;
}

function parseExplicitPageBlocks(
  raw: string
): ReadonlyArray<{ readonly pageNumber: number; readonly textRaw: string }> | null {
  const markerRegex = /\[Page\s+(\d+)\]/gi;
  const matches = [...raw.matchAll(markerRegex)];
  if (matches.length === 0) {
    return null;
  }

  const pages: Array<{ pageNumber: number; textRaw: string }> = [];
  for (let i = 0; i < matches.length; i += 1) {
    const current = matches[i]!;
    const next = matches[i + 1];
    const pageNum = Number.parseInt(current[1]!, 10);
    const startIdx = (current.index ?? 0) + current[0].length;
    const endIdx = next ? (next.index ?? raw.length) : raw.length;
    pages.push({ pageNumber: pageNum, textRaw: raw.slice(startIdx, endIdx).trim() });
  }
  return pages;
}

export class LocalPdfTextExtractor implements PdfTextExtractorPort {
  async extractPagesFromContent(input: {
    readonly fileName: string;
    readonly rawTextOrPdfContent: string;
  }): Promise<ExtractedDocumentContent> {
    const raw = input.rawTextOrPdfContent;
    const isPdf = raw.startsWith('%PDF-') || input.fileName.toLowerCase().endsWith('.pdf');

    if (isPdf) {
      const tmpPath = path.join(
        os.tmpdir(),
        `slr_extract_${Date.now()}_${Math.random().toString(36).slice(2)}.pdf`
      );
      try {
        fs.writeFileSync(tmpPath, Buffer.from(raw, 'latin1'));
        const workerRes = await extractPdfWithWorker(tmpPath);
        if (!workerRes.extractionFailed && workerRes.pages.length > 0) {
          return workerRes;
        }
        return { pageCount: 0, metadataDoi: null, pages: [], extractionFailed: true };
      } finally {
        if (fs.existsSync(tmpPath)) {
          try {
            fs.unlinkSync(tmpPath);
          } catch {
            // ignore
          }
        }
      }
    }

    const metadataDoi = extractMetadataDoiFromRaw(raw);
    const bodyText = raw.replace(/^Metadata-DOI:.*$/im, '').trim();

    const explicitPages = parseExplicitPageBlocks(bodyText);
    if (explicitPages && explicitPages.length > 0) {
      return { pageCount: explicitPages.length, metadataDoi, pages: explicitPages, extractorVersion: 2 };
    }

    if (bodyText.includes('\f')) {
      const ffPages = bodyText
        .split('\f')
        .map((t) => t.trim())
        .filter((t) => t.length > 0)
        .map((textRaw, idx) => ({ pageNumber: idx + 1, textRaw }));
      if (ffPages.length > 0) {
        return { pageCount: ffPages.length, metadataDoi, pages: ffPages, extractorVersion: 2 };
      }
    }

    const trimmed = bodyText.trim();
    if (!trimmed) {
      return { pageCount: 1, metadataDoi, pages: [{ pageNumber: 1, textRaw: '' }], extractorVersion: 2 };
    }

    const pageSize = 2500;
    const pages: Array<{ pageNumber: number; textRaw: string }> = [];
    for (let offset = 0; offset < trimmed.length; offset += pageSize) {
      pages.push({
        pageNumber: pages.length + 1,
        textRaw: trimmed.slice(offset, offset + pageSize).trim(),
      });
    }

    return { pageCount: pages.length, metadataDoi, pages, extractorVersion: 2 };
  }

  async scanLocalPdfFolder(folderPath: string): Promise<ReadonlyArray<ScannedFolderCandidateFile>> {
    const resolvedDir = path.resolve(folderPath);
    if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
      throw new Error(`Full-text folder not found: ${resolvedDir}`);
    }

    const entries = fs.readdirSync(resolvedDir, { withFileTypes: true });
    const files: ScannedFolderCandidateFile[] = [];

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!/\.(?:pdf|txt)$/i.test(entry.name)) continue;

      const fullPath = path.join(resolvedDir, entry.name);
      const buf = fs.readFileSync(fullPath);
      const fileSha256 = crypto.createHash('sha256').update(buf).digest('hex');
      const isPdf =
        entry.name.toLowerCase().endsWith('.pdf') ||
        buf.subarray(0, 5).toString('latin1') === '%PDF-';

      let extracted: ExtractedDocumentContent;
      if (isPdf) {
        const workerRes = await extractPdfWithWorker(fullPath);
        if (!workerRes.extractionFailed && workerRes.pages.length > 0) {
          extracted = workerRes;
        } else {
          extracted = { pageCount: 0, metadataDoi: null, pages: [], extractionFailed: true };
        }
      } else {
        extracted = await this.extractPagesFromContent({
          fileName: entry.name,
          rawTextOrPdfContent: buf.toString('utf8'),
        });
      }

      files.push({
        fileName: entry.name,
        relativePath: entry.name,
        sizeBytes: buf.byteLength,
        fileSha256,
        pageCount: extracted.pageCount,
        metadataDoi: extracted.metadataDoi,
        pages: extracted.pages,
        extractionFailed: extracted.extractionFailed,
      });
    }

    return files;
  }
}
