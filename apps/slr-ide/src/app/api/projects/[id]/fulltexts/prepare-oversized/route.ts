import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  listOversizedFullTexts,
  prepareOversizedPdf,
} from '@/application/use-cases/fulltext-oversized-use-cases';
import type { DomainErrorCode } from '@/domain/shared/result';
import { getDefaultContainer } from '@/infra/container';

const PostPrepareOversizedSchema = z.object({
  fileId: z.string().trim().min(1).optional(),
  fileIds: z.array(z.string().trim().min(1)).optional(),
  allowWrongFileOverride: z.boolean().optional(),
});

function mapStatusCode(code: DomainErrorCode): number {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'CONFLICT') return 409;
  if (code === 'UNAUTHORIZED') return 401;
  return 400;
}

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id: projectId } = await context.params;
  const container = await getDefaultContainer();
  const res = listOversizedFullTexts(container, projectId);
  if (!res.ok) {
    return NextResponse.json({ error: res.error, code: res.code }, { status: mapStatusCode(res.code) });
  }
  return NextResponse.json({ items: res.value }, { status: 200 });
}

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id: projectId } = await context.params;
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }
  const parsed = PostPrepareOversizedSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request body.' },
      { status: 400 }
    );
  }

  const container = await getDefaultContainer();
  const targetIds = parsed.data.fileId
    ? [parsed.data.fileId]
    : parsed.data.fileIds ?? [];
  if (targetIds.length === 0) {
    return NextResponse.json(
      { error: 'fileId or fileIds is required.' },
      { status: 400 }
    );
  }

  if (parsed.data.fileId) {
    const res = await prepareOversizedPdf(container, projectId, {
      fileId: parsed.data.fileId,
      allowWrongFileOverride: parsed.data.allowWrongFileOverride,
    });
    if (!res.ok) {
      return NextResponse.json({ error: res.error, code: res.code }, { status: mapStatusCode(res.code) });
    }
    return NextResponse.json({ derivative: res.value }, { status: 200 });
  }

  const derivatives = [];
  for (const fileId of targetIds) {
    const res = await prepareOversizedPdf(container, projectId, {
      fileId,
      allowWrongFileOverride: parsed.data.allowWrongFileOverride,
    });
    if (!res.ok) {
      return NextResponse.json({ error: res.error, code: res.code }, { status: mapStatusCode(res.code) });
    }
    derivatives.push(res.value);
  }
  return NextResponse.json({ derivatives }, { status: 200 });
}
