import type { SlrReviewBundleV2 } from '@slr-magic/contracts';
import { exportBlindedReviewBundleV2 } from '@/application/use-cases/hitl-track-a-use-cases';
import { computeReviewBundleSha256 } from '@/domain/hitl/hitl-governance';
import type { AppContainer } from '@/infra/container';
import {
  collectProjectPdfsForPaperIds,
  estimateProjectPdfsForPaperIds,
} from '@/infra/portability/project-pdf-collector';
import {
  BROWSER_PDF_HARD_CAP_BYTES,
  packSlrBundleContainer,
  unpackSlrBundleBytes,
} from '@/infra/portability/slr-bundle-container';
import { badRequest, failureResponse } from './v2-route-helpers';

export function resolveTrackAPaperIds(
  container: AppContainer,
  projectId: string,
  input: { readonly paperIds?: readonly string[]; readonly sampleId?: string }
): string[] {
  if (input.sampleId) {
    const members = container.validation.listSampleMembers(projectId, input.sampleId);
    if (members.length > 0) return members.map((m) => m.recordId);
  }
  if (input.paperIds && input.paperIds.length > 0) {
    return [...input.paperIds];
  }
  return container.identification
    .listRecords(projectId)
    .filter((r) => r.canonicalIntoId === null)
    .map((r) => r.id);
}

export function handleEstimateTrackABundle(
  container: AppContainer,
  projectId: string,
  input: { readonly paperIds?: readonly string[]; readonly sampleId?: string }
): Response {
  if (!container.projects.findById(projectId)) {
    return badRequest(`Project not found (${projectId}).`);
  }
  const paperIds = resolveTrackAPaperIds(container, projectId, input);
  const estimate = estimateProjectPdfsForPaperIds(container, projectId, paperIds);
  return Response.json(estimate);
}

export function handleExportTrackABundle(
  container: AppContainer,
  projectId: string,
  data: {
    readonly protocolVersionId: string;
    readonly stage: number;
    readonly reviewerSlotId: string;
    readonly paperIds?: readonly string[];
    readonly sampleId?: string;
    readonly compress?: boolean;
    readonly embedPdfs?: boolean;
  }
): Response {
  const paperIds = resolveTrackAPaperIds(container, projectId, data);
  if (paperIds.length === 0) {
    return badRequest('No records found in project or sample pool to export.');
  }

  const res = exportBlindedReviewBundleV2(container, {
    projectId,
    protocolVersionId: data.protocolVersionId,
    stage: data.stage,
    reviewerSlotId: data.reviewerSlotId,
    paperIds,
  });
  if (!res.ok) return failureResponse(res);

  const shouldEmbed = Boolean(data.embedPdfs);
  const shouldCompress = Boolean(data.compress);
  if (!shouldEmbed && !shouldCompress) {
    return Response.json(res.value);
  }

  const pdfFiles = shouldEmbed
    ? collectProjectPdfsForPaperIds(container, projectId, paperIds).pdfFiles
    : [];

  try {
    const packed = packSlrBundleContainer({
      format: 'slr-review',
      payload: res.value as unknown as Record<string, unknown>,
      compress: shouldCompress,
      pdfFiles,
      maxPdfBytes: BROWSER_PDF_HARD_CAP_BYTES,
      finalizePayload: (stamped) => {
        const clone = { ...stamped } as Record<string, unknown>;
        clone.bundleSha256 = computeReviewBundleSha256(clone);
        return clone as unknown as SlrReviewBundleV2 & Record<string, unknown>;
      },
    });
    const safeSlot = (data.reviewerSlotId.trim() || 'rev').replace(/[^A-Za-z0-9._-]+/g, '_');
    return new Response(new Uint8Array(packed.bytes), {
      status: 200,
      headers: {
        'content-type': packed.contentType,
        'content-disposition': `attachment; filename="${safeSlot}_stage${data.stage}.slr-review"`,
        'x-slr-distribution-scope': packed.distributionScope,
        'x-slr-pdf-count': String(packed.pdfCount),
      },
    });
  } catch (err) {
    return badRequest(err instanceof Error ? err.message : String(err));
  }
}

export async function parseMultipartTrackARequest(request: Request): Promise<Record<string, unknown> | null> {
  const formData = await request.formData().catch(() => null);
  if (!formData) return null;
  const action = String(formData.get('action') ?? '');
  if (action === 'compute_irr') {
    const files = formData.getAll('files').filter((v): v is File => typeof v !== 'string');
    const reviewerBundles = await Promise.all(
      files.map(async (f) => unpackSlrBundleBytes(new Uint8Array(await f.arrayBuffer())).payload)
    );
    return {
      action: 'compute_irr',
      protocolVersionId: String(formData.get('protocolVersionId') ?? ''),
      stage: Number(formData.get('stage') ?? 1),
      reviewerBundles,
    };
  }
  if (action === 'import_consensus') {
    const file = formData.get('file');
    if (!file || typeof file === 'string') return null;
    const bundle = unpackSlrBundleBytes(new Uint8Array(await file.arrayBuffer())).payload;
    return { action: 'import_consensus', bundle };
  }
  return null;
}
