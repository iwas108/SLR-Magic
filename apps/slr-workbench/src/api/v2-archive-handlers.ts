import { z } from 'zod';
import {
  exportSlrArchiveV2,
  exportSlrViewerSnapshotV2,
  importSlrArchiveV2,
  type ArchiveV2Deps,
} from '@/application/use-cases/archive-v2-use-cases';
import { getDefaultContainer, type AppContainer } from '@/infra/container';
import {
  estimateProjectPdfsForPaperIds,
  resolveIncludedPaperIdsForProject,
  restoreEmbeddedPdfsToProject,
} from '@/infra/portability/project-pdf-collector';
import { unpackSlrBundleBytes } from '@/infra/portability/slr-bundle-container';
import {
  buildBinaryArchiveResponse,
  buildBinaryViewerSnapshotResponse,
  handleArchiveEstimate,
} from './v2-archive-binary-helpers';
import { badRequest, failureResponse, notFound } from './v2-route-helpers';

/** The container exposes model-consistency runs as `modelConsistencyRuns`; archive deps name it `consistencyRuns`. */
function toArchiveDeps(container: AppContainer): ArchiveV2Deps {
  return { ...container, consistencyRuns: container.modelConsistencyRuns };
}

function safeFileStem(name: string): string {
  const stem = name.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return stem.length > 0 ? stem.slice(0, 80) : 'project';
}

const ArchiveQuerySchema = z.object({
  compress: z.enum(['0', '1']).optional(),
  embedPdfs: z.enum(['none', 'included', 'all']).optional(),
  estimate: z.enum(['0', '1']).optional(),
  allowLarge: z.enum(['0', '1']).optional(),
});

/** GET: `.slr-archive` v2.0 JSON, Gzip, or ZIP (with embedded PDFs) scoped to `projectId`. */
export async function handleExportArchiveV2(
  requestOrId: Request | string,
  maybeProjectId?: string
): Promise<Response> {
  const request = typeof requestOrId === 'string' ? null : requestOrId;
  const projectId = typeof requestOrId === 'string' ? requestOrId : (maybeProjectId ?? '');
  const params = request ? new URL(request.url).searchParams : new URLSearchParams();
  const parsed = ArchiveQuerySchema.safeParse({
    compress: params.get('compress') ?? undefined,
    embedPdfs: params.get('embedPdfs') ?? undefined,
    estimate: params.get('estimate') ?? undefined,
    allowLarge: params.get('allowLarge') ?? undefined,
  });
  if (!parsed.success) {
    return badRequest('Invalid archive export query parameters.');
  }
  const container = await getDefaultContainer();
  const embedPdfs = parsed.data.embedPdfs ?? 'none';
  if (parsed.data.estimate === '1') {
    if (!container.projects.findById(projectId)) return notFound(`Project not found (${projectId}).`);
    return handleArchiveEstimate(container, projectId, embedPdfs);
  }
  const result = exportSlrArchiveV2(toArchiveDeps(container), projectId);
  if (!result.ok) return failureResponse(result);
  return buildBinaryArchiveResponse({
    container,
    projectId,
    archive: result.value,
    stem: safeFileStem(result.value.project.name),
    compress: parsed.data.compress === '1',
    embedPdfs,
    allowLarge: parsed.data.allowLarge === '1',
  });
}

/**
 * POST: validates the body strictly with `SlrArchiveV2Schema` (JSON, Gzip, or ZIP with PDFs)
 * and imports it as a NEW project; `[id]` must exist when scoped, or omit `[id]` via standalone route.
 */
export async function handleImportArchiveV2(
  request: Request,
  projectId?: string
): Promise<Response> {
  const container = await getDefaultContainer();
  if (projectId && !container.projects.findById(projectId)) {
    return notFound(`Project not found (${projectId}).`);
  }
  let unpacked;
  try {
    const buf = new Uint8Array(await request.arrayBuffer());
    if (buf.byteLength === 0) return badRequest('Empty archive request body.');
    unpacked = unpackSlrBundleBytes(buf);
  } catch (err) {
    return badRequest(err instanceof Error ? err.message : 'Request body must be a valid .slr-archive v2.0 bundle.');
  }
  const result = importSlrArchiveV2(toArchiveDeps(container), unpacked.payload);
  if (!result.ok) return failureResponse(result);
  const recordIdMap = new Map(Object.entries(result.value.recordIdMap));
  const importedPdfs = restoreEmbeddedPdfsToProject(container, result.value.projectId, recordIdMap, unpacked.pdfs);
  return Response.json({ ...result.value, importedPdfs, needsTextIndexing: importedPdfs > 0 }, { status: 201 });
}

const SnapshotQuerySchema = z.object({
  protocolVersionId: z.string().min(1),
  stage: z.coerce.number().int().min(1).max(4),
  compress: z.enum(['0', '1']).optional(),
  embedPdfs: z.enum(['none', 'included']).optional(),
  estimate: z.enum(['0', '1']).optional(),
  variant: z.enum(['full', 'light']).optional(),
  includeHumanNotes: z.enum(['0', '1']).optional(),
});

/** GET: `.slr-viewer` v2.0 snapshot for `?protocolVersionId=&stage=&compress=&embedPdfs=&variant=`. */
export async function handleExportViewerSnapshotV2(
  request: Request,
  projectId: string
): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const parsed = SnapshotQuerySchema.safeParse({
    protocolVersionId: params.get('protocolVersionId') ?? '',
    stage: params.get('stage') ?? '',
    compress: params.get('compress') ?? undefined,
    embedPdfs: params.get('embedPdfs') ?? undefined,
    estimate: params.get('estimate') ?? undefined,
    variant: params.get('variant') ?? undefined,
    includeHumanNotes: params.get('includeHumanNotes') ?? undefined,
  });
  if (!parsed.success) {
    return badRequest('protocolVersionId and stage (1-4) query parameters are required.');
  }
  const container = await getDefaultContainer();
  if (parsed.data.estimate === '1') {
    if (!container.projects.findById(projectId)) return notFound(`Project not found (${projectId}).`);
    const ids = resolveIncludedPaperIdsForProject(container, projectId, parsed.data.protocolVersionId);
    return Response.json(estimateProjectPdfsForPaperIds(container, projectId, ids));
  }
  const result = exportSlrViewerSnapshotV2(toArchiveDeps(container), {
    projectId,
    protocolVersionId: parsed.data.protocolVersionId,
    stage: parsed.data.stage,
    variant: parsed.data.variant,
    includeHumanNotes: parsed.data.includeHumanNotes !== '0',
  });
  if (!result.ok) return failureResponse(result);
  return buildBinaryViewerSnapshotResponse({
    container,
    projectId,
    protocolVersionId: parsed.data.protocolVersionId,
    snapshot: result.value,
    stem: safeFileStem(result.value.projectTitle),
    compress: parsed.data.compress === '1',
    embedPdfs: parsed.data.embedPdfs ?? 'none',
  });
}
