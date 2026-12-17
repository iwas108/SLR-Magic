import { getDefaultContainer } from '@/infra/container';
import type { GeminiRequestRecord } from '@/domain/worker/gemini-requests-types';
import { processDedupeCheckRequest } from '@/worker/dedupe-processor';

function handleError(err: unknown): Response {
  const message = err instanceof Error ? err.message : String(err);
  return Response.json({ ok: false, error: message }, { status: 500 });
}

function sanitizeRequestForPoll(record: GeminiRequestRecord): GeminiRequestRecord {
  if (record.kind === 'RETRIEVAL_ATTACH_MANUAL' && record.payloadJson) {
    return { ...record, payloadJson: '' };
  }
  return record;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const { id } = await context.params;
    const container = await getDefaultContainer();
    const record = container.geminiRequests.getRequest(id);
    if (!record) {
      return Response.json({ ok: false, error: 'Request not found' }, { status: 404 });
    }

    if (
      record.kind === 'IDENTIFICATION_DEDUPE_CHECK' &&
      record.status === 'FAILED' &&
      record.errorCode === 'UNKNOWN_REQUEST_KIND'
    ) {
      const reclaimed = container.geminiRequests.reclaimFailedUnknownKindRequest(
        id,
        'server-dedupe-fallback',
        container.clock.nowIso()
      );
      if (reclaimed) {
        void processDedupeCheckRequest(container, reclaimed).catch((err) => {
          container.geminiRequests.failRequest(
            id,
            'FALLBACK_FAILED',
            err instanceof Error ? err.message : String(err),
            container.clock.nowIso()
          );
        });
        return Response.json({ ok: true, request: sanitizeRequestForPoll(reclaimed) });
      }
    }

    return Response.json({ ok: true, request: sanitizeRequestForPoll(record) });
  } catch (err: unknown) {
    return handleError(err);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const { id } = await context.params;
    const container = await getDefaultContainer();
    const record = container.geminiRequests.getRequest(id);
    if (!record) {
      return Response.json({ ok: false, error: 'Request not found' }, { status: 404 });
    }
    const cancelled = container.geminiRequests.cancelRequest(id, container.clock.nowIso());
    return Response.json({ ok: true, cancelled });
  } catch (err: unknown) {
    return handleError(err);
  }
}
