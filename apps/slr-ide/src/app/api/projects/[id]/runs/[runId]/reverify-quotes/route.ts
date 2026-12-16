import { z } from 'zod';
import { getDefaultContainer } from '@/infra/container';
import { previewRunQuoteReverification } from '@/application/use-cases/quote-reverification-use-cases';
import { enqueueOrRunViaWorker } from '@/api/worker-request-bridge';

const reverifyBodySchema = z.object({
  mode: z.enum(['DRY_RUN', 'APPLY']).optional(),
  offset: z.number().int().min(0).optional(),
  limit: z.number().int().min(1).max(200).optional(),
  async: z.boolean().optional(),
});

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly id: string; readonly runId: string }> }
): Promise<Response> {
  const { id: projectId, runId } = await context.params;
  const container = await getDefaultContainer();
  const res = await previewRunQuoteReverification(container, projectId, runId);
  if (!res.ok) {
    return Response.json({ error: res.error }, { status: 400 });
  }
  return Response.json({ preview: res.value });
}

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string; readonly runId: string }> }
): Promise<Response> {
  const { id: projectId, runId } = await context.params;
  const rawBody = await request.json().catch(() => ({}));
  const parsed = reverifyBodySchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid quote re-verification request payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const container = await getDefaultContainer();
  return enqueueOrRunViaWorker(container, {
    projectId,
    kind: 'SCREENING_REVERIFY_QUOTES',
    payload: {
      runId,
      mode: parsed.data.mode ?? 'APPLY',
      offset: parsed.data.offset,
      limit: parsed.data.limit,
    },
    isAsync: parsed.data.async ?? false,
  });
}
