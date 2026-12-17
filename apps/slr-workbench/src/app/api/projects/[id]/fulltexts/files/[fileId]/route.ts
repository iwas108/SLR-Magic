import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { getDefaultContainer } from '@/infra/container';
import {
  assertIsolatedPdfRootConfigured,
  getResolvedPdfRoot,
  isAllowedPdfSubpath,
} from '@/application/use-cases/pdf-storage-config';

export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string; readonly fileId: string }> }
): Promise<Response> {
  const isolationError = assertIsolatedPdfRootConfigured();
  if (isolationError) {
    return new Response(isolationError, { status: 404 });
  }

  const { id: projectId, fileId } = await context.params;

  const container = await getDefaultContainer();
  const file = container.fulltexts.findFileById(projectId, fileId);
  if (!file || file.projectId !== projectId) {
    console.warn(`[PDF Route] 404 no row: projectId=${projectId} fileId=${fileId}`);
    return new Response('File not found (no row)', { status: 404 });
  }

  if (file.deletedAt) {
    console.warn(`[PDF Route] 410 deleted file: projectId=${projectId} fileId=${fileId} deletedAt=${file.deletedAt}`);
    return new Response(`PDF deleted on ${file.deletedAt}`, { status: 410 });
  }

  // Reject absolute paths stored in DB
  if (path.isAbsolute(file.relativePath)) {
    console.warn(`[PDF Route] 404 outside allowed folder (absolute path): fileId=${fileId} relativePath=${file.relativePath}`);
    return new Response('Invalid file path (outside allowed folder)', { status: 404 });
  }

  // Normalize path separators (\ to /)
  const normalizedRel = file.relativePath.replace(/\\/g, '/');

  // Must reside under allowed PDF storage prefix (pdfs/ or pdf_library/)
  if (!isAllowedPdfSubpath(normalizedRel)) {
    console.warn(`[PDF Route] 404 outside allowed folder (prefix): fileId=${fileId} relativePath=${normalizedRel}`);
    return new Response('Path prefix forbidden (outside allowed folder)', { status: 404 });
  }

  // Resolve root and target
  const pdfRoot = getResolvedPdfRoot();
  const absTarget = path.resolve(pdfRoot, normalizedRel);

  // Path boundary check
  const relFromRoot = path.relative(pdfRoot, absTarget);
  if (relFromRoot.startsWith('..') || path.isAbsolute(relFromRoot)) {
    console.warn(`[PDF Route] 404 outside allowed folder (traversal): fileId=${fileId} resolved=${absTarget}`);
    return new Response('Path traversal forbidden (outside allowed folder)', { status: 404 });
  }

  // File existence & type check
  if (!fs.existsSync(absTarget)) {
    console.warn(`[PDF Route] 404 missing on disk: fileId=${fileId} pdfRoot=${pdfRoot} resolved=${absTarget}`);
    return new Response('File not found (missing on disk)', { status: 404 });
  }

  // Symlink breakout check
  try {
    const realPdfRoot = fs.realpathSync(pdfRoot);
    const realTarget = fs.realpathSync(absTarget);
    const relFromRealRoot = path.relative(realPdfRoot, realTarget);
    if (relFromRealRoot.startsWith('..') || path.isAbsolute(relFromRealRoot)) {
      console.warn(`[PDF Route] 404 outside allowed folder (symlink): fileId=${fileId} resolved=${realTarget}`);
      return new Response('Symlink breakout forbidden (outside allowed folder)', { status: 404 });
    }
  } catch {
    console.warn(`[PDF Route] 404 file access error: fileId=${fileId} resolved=${absTarget}`);
    return new Response('File access error (missing on disk)', { status: 404 });
  }

  const stat = fs.statSync(absTarget);
  if (!stat.isFile()) {
    console.warn(`[PDF Route] 404 target is not a file: fileId=${fileId} resolved=${absTarget}`);
    return new Response('Target is not a file (missing on disk)', { status: 404 });
  }

  const safeFileName = file.fileName.replace(/["\r\n\\]/g, '_');
  const contentDisposition = `inline; filename="${safeFileName}"`;
  const rangeHeader = request.headers.get('range');

  if (rangeHeader) {
    const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
    if (!match) {
      return new Response(null, {
        status: 416,
        headers: {
          'Content-Range': `bytes */${stat.size}`,
        },
      });
    }

    const rawStart = match[1] ?? '';
    const rawEnd = match[2] ?? '';

    let start: number;
    let end: number;

    if (rawStart === '' && rawEnd !== '') {
      // Suffix range: bytes=-500
      const suffixLength = parseInt(rawEnd, 10);
      start = Math.max(0, stat.size - suffixLength);
      end = stat.size - 1;
    } else if (rawStart !== '' && rawEnd === '') {
      // Open range: bytes=500-
      start = parseInt(rawStart, 10);
      end = stat.size - 1;
    } else {
      start = parseInt(rawStart, 10);
      end = parseInt(rawEnd, 10);
    }

    if (isNaN(start) || start >= stat.size || end < start) {
      return new Response(null, {
        status: 416,
        headers: {
          'Content-Range': `bytes */${stat.size}`,
        },
      });
    }

    const boundedEnd = Math.min(end, stat.size - 1);
    const contentLength = boundedEnd - start + 1;
    const nodeStream = fs.createReadStream(absTarget, { start, end: boundedEnd });
    const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;

    return new Response(webStream, {
      status: 206,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': contentDisposition,
        'Content-Range': `bytes ${start}-${boundedEnd}/${stat.size}`,
        'Content-Length': String(contentLength),
        'Accept-Ranges': 'bytes',
      },
    });
  }

  const nodeStream = fs.createReadStream(absTarget);
  const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;

  return new Response(webStream, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': contentDisposition,
      'Content-Length': String(stat.size),
      'Accept-Ranges': 'bytes',
    },
  });
}
