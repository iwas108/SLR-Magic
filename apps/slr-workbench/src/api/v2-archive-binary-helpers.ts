import { gzipSync } from 'node:zlib';
import type { SlrArchiveV2, SlrViewerSnapshotV2 } from '@slr-magic/contracts';
import type { AppContainer } from '@/infra/container';
import {
  collectProjectPdfsForPaperIds,
  estimateProjectPdfsForPaperIds,
  resolveIncludedPaperIdsForProject,
} from '@/infra/portability/project-pdf-collector';
import {
  BROWSER_PDF_HARD_CAP_BYTES,
  packSlrBundleContainer,
} from '@/infra/portability/slr-bundle-container';
import { badRequest } from './v2-route-helpers';

export function resolveArchiveTargetPaperIds(
  container: AppContainer,
  projectId: string,
  embedPdfs: 'none' | 'included' | 'all'
): string[] {
  if (embedPdfs === 'none') return [];
  if (embedPdfs === 'included') return resolveIncludedPaperIdsForProject(container, projectId);
  return container.identification.listRecords(projectId).map((r) => r.id);
}

export function handleArchiveEstimate(
  container: AppContainer,
  projectId: string,
  embedPdfs: 'none' | 'included' | 'all'
): Response {
  const paperIds = resolveArchiveTargetPaperIds(container, projectId, embedPdfs);
  const estimate = estimateProjectPdfsForPaperIds(container, projectId, paperIds);
  return Response.json(estimate);
}

export function buildBinaryArchiveResponse(params: {
  readonly container: AppContainer;
  readonly projectId: string;
  readonly archive: SlrArchiveV2;
  readonly stem: string;
  readonly compress: boolean;
  readonly embedPdfs: 'none' | 'included' | 'all';
  readonly allowLarge?: boolean;
}): Response {
  const { container, projectId, archive, stem, compress, embedPdfs, allowLarge } = params;
  if (embedPdfs === 'none' && !compress) {
    return Response.json(archive, {
      headers: { 'content-disposition': `attachment; filename="${stem}.slr-archive.json"` },
    });
  }
  const paperIds = resolveArchiveTargetPaperIds(container, projectId, embedPdfs);
  const pdfFiles = paperIds.length > 0
    ? collectProjectPdfsForPaperIds(container, projectId, paperIds).pdfFiles
    : [];

  try {
    const packed = packSlrBundleContainer({
      format: 'slr-archive',
      payload: archive as unknown as Record<string, unknown>,
      compress,
      pdfFiles,
      maxPdfBytes: allowLarge ? undefined : BROWSER_PDF_HARD_CAP_BYTES,
    });
    return new Response(new Uint8Array(packed.bytes), {
      status: 200,
      headers: {
        'content-type': packed.contentType,
        'content-disposition': `attachment; filename="${stem}.slr-archive"`,
        'x-slr-distribution-scope': packed.distributionScope,
        'x-slr-pdf-count': String(packed.pdfCount),
      },
    });
  } catch (err) {
    return badRequest(err instanceof Error ? err.message : String(err));
  }
}

export function buildBinaryViewerSnapshotResponse(params: {
  readonly container: AppContainer;
  readonly projectId: string;
  readonly protocolVersionId: string;
  readonly snapshot: SlrViewerSnapshotV2;
  readonly stem: string;
  readonly compress: boolean;
  readonly embedPdfs: 'none' | 'included';
}): Response {
  const { container, projectId, protocolVersionId, snapshot, stem, compress, embedPdfs } = params;
  if (embedPdfs === 'included') {
    const paperIds = resolveIncludedPaperIdsForProject(container, projectId, protocolVersionId);
    const { pdfFiles } = collectProjectPdfsForPaperIds(container, projectId, paperIds);
    try {
      const packed = packSlrBundleContainer({
        format: 'slr-viewer',
        payload: snapshot as unknown as Record<string, unknown>,
        compress: true,
        pdfFiles,
        maxPdfBytes: BROWSER_PDF_HARD_CAP_BYTES,
      });
      return new Response(new Uint8Array(packed.bytes), {
        status: 200,
        headers: {
          'content-type': packed.contentType,
          'content-disposition': `attachment; filename="${stem}.slr-viewer"`,
          'x-slr-distribution-scope': packed.distributionScope,
          'x-slr-pdf-count': String(packed.pdfCount),
        },
      });
    } catch (err) {
      return badRequest(err instanceof Error ? err.message : String(err));
    }
  }
  if (compress) {
    const gz = gzipSync(Buffer.from(JSON.stringify(snapshot), 'utf8'));
    return new Response(new Uint8Array(gz), {
      status: 200,
      headers: {
        'content-type': 'application/gzip',
        'content-disposition': `attachment; filename="${stem}.slr-viewer"`,
        'x-slr-distribution-scope': 'PUBLICATION_SAFE',
        'x-slr-pdf-count': '0',
      },
    });
  }
  return Response.json(snapshot, {
    headers: { 'content-disposition': `attachment; filename="${stem}.slr-viewer.json"` },
  });
}
