import {
  getTwinAnatomyScenes,
  listVisualTemplates,
  validateVisualTemplateYaml,
} from '@/application/use-cases/twin-anatomy-use-case';
import { getDefaultContainer, type AppContainer } from '@/infra/container';
import {
  validateVisualTemplateBodySchema,
  visualAnatomyQuerySchema,
  visualTemplatesQuerySchema,
} from './visual-schemas';

export async function handleGetVisualTemplates(
  projectId: string,
  request?: Request,
  containerOverride?: AppContainer
): Promise<Response> {
  const url = request ? new URL(request.url, 'http://127.0.0.1') : null;
  const parsed = visualTemplatesQuerySchema.safeParse({
    protocolVersionId: url?.searchParams.get('protocolVersionId') ?? undefined,
  });
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid query parameters', details: parsed.error.issues },
      { status: 400 }
    );
  }
  const container = containerOverride ?? (await getDefaultContainer());
  const res = listVisualTemplates(container, projectId, parsed.data.protocolVersionId);
  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : 400;
    return Response.json({ error: res.error }, { status });
  }
  return Response.json(res.value);
}

export async function handleValidateVisualTemplate(
  projectId: string,
  request: Request,
  containerOverride?: AppContainer
): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }
  const parsed = validateVisualTemplateBodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid template validation request', details: parsed.error.issues },
      { status: 400 }
    );
  }
  const container = containerOverride ?? (await getDefaultContainer());
  const res = validateVisualTemplateYaml(
    container,
    projectId,
    parsed.data.yaml,
    parsed.data.protocolVersionId
  );
  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : 400;
    return Response.json({ error: res.error }, { status });
  }
  return Response.json(res.value);
}

export async function handleGetVisualAnatomy(
  projectId: string,
  request?: Request,
  containerOverride?: AppContainer
): Promise<Response> {
  const url = request ? new URL(request.url, 'http://127.0.0.1') : null;
  const parsed = visualAnatomyQuerySchema.safeParse({
    template: url?.searchParams.get('template') ?? undefined,
    record: url?.searchParams.get('record') ?? undefined,
    protocolVersionId: url?.searchParams.get('protocolVersionId') ?? undefined,
  });
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid visual anatomy query parameters', details: parsed.error.issues },
      { status: 400 }
    );
  }

  const container = containerOverride ?? (await getDefaultContainer());
  const res = getTwinAnatomyScenes(container, projectId, parsed.data);
  if (!res.ok) {
    const status =
      res.code === 'NOT_FOUND' ? 404 : res.code === 'UNAUTHORIZED' ? 403 : 400;
    return Response.json({ error: res.error }, { status });
  }

  const headers: Record<string, string> = {};
  if (res.value.blindLock.withheldRecordCount > 0) {
    headers['X-SLR-Blind-Locked-Excluded'] = String(res.value.blindLock.withheldRecordCount);
  }
  return Response.json(res.value, { status: 200, headers });
}
