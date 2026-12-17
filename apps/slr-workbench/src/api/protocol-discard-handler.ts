import { z } from 'zod';
import { getDefaultContainer } from '@/infra/container';
import type { DomainErrorCode } from '@/domain/shared/result';
import { discardProtocolDraft } from '@/application/use-cases/protocol-use-cases';

function mapStatusCode(code: DomainErrorCode): number {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'CONFLICT') return 409;
  if (code === 'UNAUTHORIZED') return 401;
  return 400;
}

const DeleteProtocolSchema = z.object({
  confirmSemver: z.string().optional(),
  reason: z.string().optional(),
});

export async function handleDeleteProtocolVersion(
  projectId: string,
  versionId: string,
  request: Request
): Promise<Response> {
  try {
    const raw: unknown = await request.json().catch(() => ({}));
    const parsed = DeleteProtocolSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      return Response.json(
        { error: 'Invalid discard draft request body.' },
        { status: 400 }
      );
    }

    const container = await getDefaultContainer();
    const result = discardProtocolDraft(container, projectId, versionId, parsed.data);
    if (!result.ok) {
      return Response.json(
        { error: result.error },
        { status: mapStatusCode(result.code) }
      );
    }
    return Response.json({ discarded: result.value });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ error: message }, { status: 500 });
  }
}
