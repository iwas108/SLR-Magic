import { z } from 'zod';
import {
  buildReviewExplorerExport,
  estimateReviewExplorerMeta,
} from '@/application/use-cases/review-explorer-use-case';
import { getDefaultContainer, type AppContainer } from '@/infra/container';
import { isSafeTemplateBasename } from '@/infra/visual/file-template-loader';

const explorerQuerySchema = z.object({
  variant: z.enum(['light', 'full']).default('full'),
  template: z
    .string()
    .min(1)
    .refine((v) => isSafeTemplateBasename(v), { message: 'Invalid template filename.' })
    .optional(),
  protocolVersionId: z.string().min(1).optional(),
  includeHumanNotes: z.enum(['true', 'false']).optional(),
  metaOnly: z.enum(['true', 'false']).optional(),
});

export async function handleGetReviewExplorer(
  projectId: string,
  request?: Request,
  containerOverride?: AppContainer
): Promise<Response> {
  const url = request ? new URL(request.url, 'http://127.0.0.1') : null;
  const parsed = explorerQuerySchema.safeParse({
    variant: url?.searchParams.get('variant') ?? undefined,
    template: url?.searchParams.get('template') ?? undefined,
    protocolVersionId: url?.searchParams.get('protocolVersionId') ?? undefined,
    includeHumanNotes: url?.searchParams.get('includeHumanNotes') ?? undefined,
    metaOnly: url?.searchParams.get('metaOnly') ?? undefined,
  });
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid review explorer query parameters', details: parsed.error.issues },
      { status: 400 }
    );
  }

  const container = containerOverride ?? (await getDefaultContainer());

  if (parsed.data.metaOnly === 'true') {
    const metaRes = estimateReviewExplorerMeta(container, projectId, {
      variant: parsed.data.variant,
      template: parsed.data.template,
      protocolVersionId: parsed.data.protocolVersionId,
      includeHumanNotes: parsed.data.includeHumanNotes !== 'false',
    });
    if (!metaRes.ok) {
      if (metaRes.code === 'VALIDATION_ERROR') {
        return Response.json({
          available: false,
          reason: metaRes.error,
          fileName: '',
          byteLength: 0,
          exceeds50Mb: false,
          dataBlockSha256: '',
          withheldRecordCount: 0,
          studyCount: 0,
          recordCount: 0,
        });
      }
      return Response.json({ error: metaRes.error }, { status: metaRes.code === 'NOT_FOUND' ? 404 : 400 });
    }
    const headers: Record<string, string> = {};
    if (metaRes.value.withheldRecordCount > 0) {
      headers['X-SLR-Blind-Locked-Excluded'] = String(metaRes.value.withheldRecordCount);
    }
    return Response.json(metaRes.value, { status: 200, headers });
  }

  const res = await buildReviewExplorerExport(container, projectId, {
    variant: parsed.data.variant,
    template: parsed.data.template,
    protocolVersionId: parsed.data.protocolVersionId,
    includeHumanNotes: parsed.data.includeHumanNotes !== 'false',
  });
  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : 400;
    return Response.json({ error: res.error }, { status });
  }

  const headers: Record<string, string> = {};
  if (res.value.withheldRecordCount > 0) {
    headers['X-SLR-Blind-Locked-Excluded'] = String(res.value.withheldRecordCount);
  }

  return new Response(res.value.html, {
    status: 200,
    headers: {
      ...headers,
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': String(res.value.byteLength),
      'Content-Disposition': `attachment; filename="${res.value.fileName}"`,
    },
  });
}
