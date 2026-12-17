import { z } from 'zod';
import { createZoteroExportZipStream } from '@/application/use-cases/zotero-export-zip';
import { getDefaultContainer, type AppContainer } from '@/infra/container';

const zoteroZipQuerySchema = z.object({
  scope: z.enum(['included', 'assessed']).default('included'),
  protocolVersionId: z.string().min(1).optional(),
});

export async function handleGetZoteroExportZip(
  projectId: string,
  request?: Request,
  containerOverride?: AppContainer
): Promise<Response> {
  const url = request ? new URL(request.url, 'http://127.0.0.1') : null;
  const parsed = zoteroZipQuerySchema.safeParse({
    scope: url?.searchParams.get('scope') ?? undefined,
    protocolVersionId: url?.searchParams.get('protocolVersionId') ?? undefined,
  });

  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid Zotero export query parameters', details: parsed.error.issues },
      { status: 400 }
    );
  }

  const container = containerOverride ?? (await getDefaultContainer());
  const res = await createZoteroExportZipStream(container, projectId, {
    scope: parsed.data.scope,
    protocolVersionId: parsed.data.protocolVersionId,
  });

  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : res.code === 'CONFLICT' ? 413 : 400;
    return Response.json({ error: res.error }, { status });
  }

  return new Response(res.value.stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${res.value.fileName}"`,
      'Cache-Control': 'no-store',
    },
  });
}
