import { z } from 'zod';
import { getDefaultContainer } from '@/infra/container';
import { remediateTechnicalErrorOutcomes } from '@/application/use-cases/remediate-technical-errors-use-cases';

const remediateBodySchema = z.object({
  mode: z.enum(['DRY_RUN', 'APPLY']).default('DRY_RUN'),
  expectedDryRunHash: z.string().min(16).optional(),
});

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id: projectId } = await context.params;
  const container = await getDefaultContainer();
  const res = await remediateTechnicalErrorOutcomes(container, projectId, { mode: 'DRY_RUN' });
  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : 400;
    return Response.json({ error: res.error }, { status });
  }
  return Response.json({ remediation: res.value });
}

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id: projectId } = await context.params;
  const rawBody = await request.json().catch(() => null);
  const parsed = remediateBodySchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid remediation request payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const container = await getDefaultContainer();
  const res = await remediateTechnicalErrorOutcomes(container, projectId, {
    mode: parsed.data.mode,
    expectedDryRunHash: parsed.data.expectedDryRunHash,
  });
  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : res.code === 'CONFLICT' ? 409 : 400;
    return Response.json({ error: res.error }, { status });
  }
  return Response.json({ remediation: res.value });
}
