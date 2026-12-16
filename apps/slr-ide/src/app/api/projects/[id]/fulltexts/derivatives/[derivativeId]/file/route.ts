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
  context: { readonly params: Promise<{ readonly id: string; readonly derivativeId: string }> }
): Promise<Response> {
  const isolationError = assertIsolatedPdfRootConfigured();
  if (isolationError) {
    return new Response(isolationError, { status: 404 });
  }

  const { id: projectId, derivativeId } = await context.params;
  const container = await getDefaultContainer();
  const derivative = container.fileDerivatives.findDerivativeById(projectId, derivativeId);
  if (!derivative || derivative.projectId !== projectId) {
    return new Response('Derivative not found', { status: 404 });
  }
  if (!derivative.derivedRelPath || derivative.status === 'FAILED_VALIDATION') {
    return new Response('Derivative PDF unavailable', { status: 404 });
  }

  if (path.isAbsolute(derivative.derivedRelPath)) {
    return new Response('Invalid file path', { status: 404 });
  }

  const normalizedRel = derivative.derivedRelPath.replace(/\\/g, '/');
  if (!isAllowedPdfSubpath(normalizedRel) || !normalizedRel.startsWith(`pdfs/${projectId}/derived/`)) {
    return new Response('Path prefix forbidden', { status: 404 });
  }

  const pdfRoot = getResolvedPdfRoot();
  const absTarget = path.resolve(pdfRoot, normalizedRel);
  const relFromRoot = path.relative(pdfRoot, absTarget);
  if (relFromRoot.startsWith('..') || path.isAbsolute(relFromRoot)) {
    return new Response('Path traversal forbidden', { status: 404 });
  }

  if (!fs.existsSync(absTarget)) {
    return new Response('Derivative file missing on disk', { status: 404 });
  }

  try {
    const realPdfRoot = fs.realpathSync(pdfRoot);
    const realTarget = fs.realpathSync(absTarget);
    const relFromRealRoot = path.relative(realPdfRoot, realTarget);
    if (relFromRealRoot.startsWith('..') || path.isAbsolute(relFromRealRoot)) {
      return new Response('Symlink breakout forbidden', { status: 404 });
    }
  } catch {
    return new Response('File access error', { status: 404 });
  }

  const stat = fs.statSync(absTarget);
  if (!stat.isFile()) {
    return new Response('Target is not a file', { status: 404 });
  }

  const contentDisposition = `inline; filename="${derivative.id}.pdf"`;
  const rangeHeader = request.headers.get('range');

  if (rangeHeader) {
    const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
    if (!match) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } });
    }
    const rawStart = match[1] ?? '';
    const rawEnd = match[2] ?? '';
    let start: number;
    let end: number;
    if (rawStart === '' && rawEnd !== '') {
      start = Math.max(0, stat.size - parseInt(rawEnd, 10));
      end = stat.size - 1;
    } else if (rawStart !== '' && rawEnd === '') {
      start = parseInt(rawStart, 10);
      end = stat.size - 1;
    } else {
      start = parseInt(rawStart, 10);
      end = parseInt(rawEnd, 10);
    }
    if (isNaN(start) || start >= stat.size || end < start) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } });
    }
    const boundedEnd = Math.min(end, stat.size - 1);
    const nodeStream = fs.createReadStream(absTarget, { start, end: boundedEnd });
    return new Response(Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>, {
      status: 206,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': contentDisposition,
        'Content-Range': `bytes ${start}-${boundedEnd}/${stat.size}`,
        'Content-Length': String(boundedEnd - start + 1),
        'Accept-Ranges': 'bytes',
      },
    });
  }

  const nodeStream = fs.createReadStream(absTarget);
  return new Response(Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': contentDisposition,
      'Content-Length': String(stat.size),
      'Accept-Ranges': 'bytes',
    },
  });
}
