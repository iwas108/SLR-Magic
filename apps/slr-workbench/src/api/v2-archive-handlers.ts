import { gzipSync } from 'node:zlib';
import { z } from 'zod';
import {
  exportSlrArchiveV2,
  exportSlrViewerSnapshotV2,
  importSlrArchiveV2,
  type ArchiveV2Deps,
} from '@/application/use-cases/archive-v2-use-cases';
import { getDefaultContainer, type AppContainer } from '@/infra/container';
import { badRequest, failureResponse, notFound, readJsonBody } from './v2-route-helpers';

/** The container exposes model-consistency runs as `modelConsistencyRuns`; archive deps name it `consistencyRuns`. */
function toArchiveDeps(container: AppContainer): ArchiveV2Deps {
  return { ...container, consistencyRuns: container.modelConsistencyRuns };
}

function downloadHeaders(fileName: string): HeadersInit {
  return { 'content-disposition': `attachment; filename="${fileName}"` };
}

function safeFileStem(name: string): string {
  const stem = name.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return stem.length > 0 ? stem.slice(0, 80) : 'project';
}

/** GET: `.slr-archive` v2.0 JSON for the project (strictly scoped to `projectId`). */
export async function handleExportArchiveV2(projectId: string): Promise<Response> {
  const container = await getDefaultContainer();
  const result = exportSlrArchiveV2(toArchiveDeps(container), projectId);
  if (!result.ok) return failureResponse(result);
  const fileName = `${safeFileStem(result.value.project.name)}.slr-archive.json`;
  return Response.json(result.value, { headers: downloadHeaders(fileName) });
}

/**
 * POST: validates the body strictly with `SlrArchiveV2Schema` (inside the use case) and
 * imports it as a NEW project; the `[id]` path segment must exist but is never mutated.
 */
export async function handleImportArchiveV2(
  request: Request,
  projectId: string
): Promise<Response> {
  const container = await getDefaultContainer();
  if (!container.projects.findById(projectId)) {
    return notFound(`Project not found (${projectId}).`);
  }
  const raw = await readJsonBody(request);
  if (raw === null || typeof raw !== 'object') {
    return badRequest('Request body must be a .slr-archive v2.0 JSON object.');
  }
  const result = importSlrArchiveV2(toArchiveDeps(container), raw);
  if (!result.ok) return failureResponse(result);
  return Response.json(result.value, { status: 201 });
}

const SnapshotQuerySchema = z.object({
  protocolVersionId: z.string().min(1),
  stage: z.coerce.number().int().min(1).max(4),
  compress: z.enum(['0', '1']).optional(),
  variant: z.enum(['full', 'light']).optional(),
  includeHumanNotes: z.enum(['0', '1']).optional(),
});

/** GET: `.slr-viewer` v2.0 snapshot for `?protocolVersionId=&stage=&compress=&variant=`. */
export async function handleExportViewerSnapshotV2(
  request: Request,
  projectId: string
): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const parsed = SnapshotQuerySchema.safeParse({
    protocolVersionId: params.get('protocolVersionId') ?? '',
    stage: params.get('stage') ?? '',
    compress: params.get('compress') ?? undefined,
    variant: params.get('variant') ?? undefined,
    includeHumanNotes: params.get('includeHumanNotes') ?? undefined,
  });
  if (!parsed.success) {
    return badRequest('protocolVersionId and stage (1-4) query parameters are required.');
  }
  const container = await getDefaultContainer();
  const result = exportSlrViewerSnapshotV2(toArchiveDeps(container), {
    projectId,
    protocolVersionId: parsed.data.protocolVersionId,
    stage: parsed.data.stage,
    variant: parsed.data.variant,
    includeHumanNotes: parsed.data.includeHumanNotes !== '0',
  });
  if (!result.ok) return failureResponse(result);
  const stem = safeFileStem(result.value.projectTitle);
  if (parsed.data.compress === '1') {
    const gz = gzipSync(Buffer.from(JSON.stringify(result.value), 'utf8'));
    return new Response(new Uint8Array(gz), {
      status: 200,
      headers: {
        'content-type': 'application/gzip',
        'content-disposition': `attachment; filename="${stem}.slr-viewer"`,
      },
    });
  }
  return Response.json(result.value, { headers: downloadHeaders(`${stem}.slr-viewer.json`) });
}
