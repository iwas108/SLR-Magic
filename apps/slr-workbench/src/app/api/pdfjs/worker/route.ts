import fs from 'node:fs';
import { resolveNodeModuleFile } from '@/infra/paths/workspace-paths';

export async function GET(): Promise<Response> {
  const workerPath = resolveNodeModuleFile('pdfjs-dist/build/pdf.worker.mjs');

  if (!fs.existsSync(workerPath)) {
    return new Response('Worker not found', { status: 404 });
  }

  const content = fs.readFileSync(workerPath);
  return new Response(content, {
    status: 200,
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
