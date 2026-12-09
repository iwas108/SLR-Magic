import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const candidates = [
    path.resolve(/*turbopackIgnore: true*/ process.cwd(), 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.mjs'),
    path.resolve(/*turbopackIgnore: true*/ PROJECT_ROOT, 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.mjs'),
    path.resolve(/*turbopackIgnore: true*/ process.cwd(), 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.mjs'),
    path.resolve(/*turbopackIgnore: true*/ PROJECT_ROOT, 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.mjs'),
  ];

  const workerPath = candidates.find((candidate) => fs.existsSync(candidate));
  if (!workerPath) {
    return new Response('PDF.js worker not found', { status: 404 });
  }

  const content = fs.readFileSync(workerPath);
  return new Response(content, {
    status: 200,
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache',
    },
  });
}
