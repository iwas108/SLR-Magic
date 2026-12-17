import { z } from 'zod';
import { LlmBackendKindSchema } from '@slr-magic/contracts';
import { getDefaultContainer } from '@/infra/container';

const DiscoverModelsSchema = z.object({
  provider: LlmBackendKindSchema,
  baseUrl: z.string().trim().optional(),
  apiKeyVaultKey: z.string().trim().optional(),
  customApiKeyHeader: z.string().trim().optional(),
});

export async function POST(request: Request): Promise<Response> {
  const raw: unknown = await request.json().catch(() => null);
  const parsed = DiscoverModelsSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: 'Invalid model discovery request payload.' },
      { status: 400 }
    );
  }

  const container = await getDefaultContainer();
  const res = await container.modelRouter.discoverModels({
    provider: parsed.data.provider,
    baseUrl: parsed.data.baseUrl || undefined,
    apiKeyVaultKey: parsed.data.apiKeyVaultKey || undefined,
    customApiKeyHeader: parsed.data.customApiKeyHeader || undefined,
  });

  if (!res.ok) {
    const status = res.code === 'UNAUTHORIZED' ? 401 : 400;
    return Response.json({ ok: false, error: res.error }, { status });
  }
  return Response.json({ ok: true, models: res.value });
}
