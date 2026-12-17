import { NextResponse } from 'next/server';
import { z } from 'zod';
import { reviewDerivativeDecision } from '@/application/use-cases/fulltext-oversized-use-cases';
import type { DomainErrorCode } from '@/domain/shared/result';
import { getDefaultContainer } from '@/infra/container';

const PostDerivativeDecisionSchema = z.object({
  action: z.enum(['CONFIRM', 'REJECT']),
  actor: z.string().trim().min(1).optional(),
  reason: z.string().trim().min(1).optional(),
});

function mapStatusCode(code: DomainErrorCode): number {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'CONFLICT') return 409;
  if (code === 'UNAUTHORIZED') return 401;
  return 400;
}

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string; readonly derivativeId: string }> }
): Promise<Response> {
  const { id: projectId, derivativeId } = await context.params;
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }
  const parsed = PostDerivativeDecisionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request body.' },
      { status: 400 }
    );
  }

  const container = await getDefaultContainer();
  const res = reviewDerivativeDecision(container, projectId, derivativeId, parsed.data);
  if (!res.ok) {
    return NextResponse.json({ error: res.error, code: res.code }, { status: mapStatusCode(res.code) });
  }
  return NextResponse.json({ derivative: res.value }, { status: 200 });
}
