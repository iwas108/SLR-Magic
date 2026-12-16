import { getDefaultContainer } from '@/infra/container';
import type { ModelSpec, ThinkingMode } from '@/domain/screening/types';

export async function POST(request: Request): Promise<Response> {
  try {
    const body = (await request.json().catch(() => ({}))) as Partial<ModelSpec>;
    if (!body.modelId?.trim()) {
      return Response.json({ error: 'modelId is required' }, { status: 400 });
    }

    const container = await getDefaultContainer();
    const saved = container.screening.upsertModelSpec({
      modelId: body.modelId.trim(),
      allowedThinkingLevels: body.allowedThinkingLevels ?? null,
      defaultThinkingLevel: body.defaultThinkingLevel ?? null,
      thinkingMode: (body.thinkingMode as ThinkingMode) ?? 'levels',
      flexSupported: body.flexSupported ?? 'unknown',
      outputAllowanceTokens: Number(body.outputAllowanceTokens) || 1000,
      thinkingAllowanceByLevel: body.thinkingAllowanceByLevel ?? {},
      sourceUrl: body.sourceUrl?.trim() || 'researcher entry',
      retrievedAt: body.retrievedAt?.trim() || new Date().toISOString().slice(0, 10),
    });

    return Response.json({ ok: true, spec: saved });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const modelId = url.searchParams.get('modelId');
  if (!modelId) {
    return Response.json({ error: 'modelId parameter required' }, { status: 400 });
  }

  const container = await getDefaultContainer();
  const versions = container.screening.listModelSpecVersions(modelId);
  return Response.json({ versions });
}
