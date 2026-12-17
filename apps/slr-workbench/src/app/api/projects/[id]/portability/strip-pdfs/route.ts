import { badRequest, notFound } from '@/api/v2-route-helpers';
import { computeReviewBundleSha256 } from '@/domain/hitl/hitl-governance';
import { getDefaultContainer } from '@/infra/container';
import { stripPdfsFromSlrBundleBytes } from '@/infra/portability/slr-bundle-container';

/**
 * POST: Accepts an internal `.slr-review`, `.slr-viewer`, or `.slr-archive` file
 * (multipart `file` or raw body), strips all embedded PDFs, recomputes `bundleSha256`
 * if applicable, and returns a gzipped publication-safe bundle.
 */
export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  const container = await getDefaultContainer();
  if (!container.projects.findById(id)) {
    return notFound(`Project not found (${id}).`);
  }

  let inputBytes: Uint8Array;
  let origName = 'bundle.slr-review';
  const ct = request.headers.get('content-type') ?? '';
  if (ct.includes('multipart/form-data')) {
    const fd = await request.formData().catch(() => null);
    const file = fd?.get('file');
    if (!file || typeof file === 'string') {
      return badRequest('Multipart form field "file" is required.');
    }
    origName = file.name || origName;
    inputBytes = new Uint8Array(await file.arrayBuffer());
  } else {
    inputBytes = new Uint8Array(await request.arrayBuffer());
  }

  if (inputBytes.byteLength === 0) {
    return badRequest('Uploaded bundle is empty.');
  }

  try {
    const res = stripPdfsFromSlrBundleBytes(inputBytes, computeReviewBundleSha256);
    const ext = res.format ? `.${res.format}` : '.slr-review';
    const base = origName.replace(/\.(slr-review|slr-viewer|slr-archive|json|gz|zip)+$/i, '');
    const outName = `${base || 'bundle'}.publication${ext}`;
    return new Response(new Uint8Array(res.bytes), {
      status: 200,
      headers: {
        'content-type': 'application/gzip',
        'content-disposition': `attachment; filename="${outName}"`,
        'x-slr-distribution-scope': 'PUBLICATION_SAFE',
        'x-slr-stripped-pdf-count': String(res.strippedPdfCount),
        'x-slr-original-bytes': String(res.originalByteLength),
        'x-slr-sanitized-bytes': String(res.sanitizedByteLength),
      },
    });
  } catch (err) {
    return badRequest(err instanceof Error ? err.message : 'Failed to sanitize bundle.');
  }
}
