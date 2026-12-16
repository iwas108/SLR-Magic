import crypto from 'node:crypto';
import type { AppContainer } from '@/infra/container';
import type { GeminiRequestKind } from '@/domain/worker/gemini-requests-types';
import { generateUlid } from '@/domain/shared/ulid';
import { evaluateWorkerLiveness, type WorkerHeartbeat } from '@/domain/worker/heartbeat';
import { processRetrievalRequest } from '@/worker/retrieval-processor';
import { processDedupeCheckRequest } from '@/worker/dedupe-processor';
import { processReverifyQuotesRequest } from '@/worker/reverify-processor';
import { processSnowballFetchRequest } from '@/worker/snowball-fetch-processor';

export interface EnqueueOrRunParams {
  readonly projectId: string | null;
  readonly kind: GeminiRequestKind;
  readonly payload: Record<string, unknown>;
  readonly isAsync?: boolean;
  readonly successStatus?: number;
  readonly timeoutMs?: number;
}

function parseResultJson(
  raw: string | null | undefined
): { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly error: string } {
  try {
    return { ok: true, value: JSON.parse(raw || '{}') };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `Invalid worker result JSON: ${msg}` };
  }
}

export async function enqueueOrRunViaWorker(
  container: AppContainer,
  params: EnqueueOrRunParams
): Promise<Response> {
  try {
    const isVitest =
      process.env.VITEST === 'true' ||
      (process.env.NODE_ENV === 'test' && !process.env.PLAYWRIGHT);

    if (!isVitest) {
      const heartbeat = container.appSettings.get<WorkerHeartbeat>('worker.heartbeat');
      const workerStatus = evaluateWorkerLiveness(heartbeat, Date.now());
      if (!workerStatus.online) {
        return Response.json(
          { ok: false, error: 'Worker is offline. Please start the worker process.' },
          { status: 503 }
        );
      }
    }

    // Deduplication for active requests by project (or global) and kind, except manual PDF uploads
    const existing =
      params.kind === 'RETRIEVAL_ATTACH_MANUAL'
        ? null
        : container.geminiRequests.findActiveRequestByKind(params.projectId ?? null, params.kind);
    if (existing) {
      if (params.isAsync) {
        return Response.json({ accepted: true, requestId: existing.id }, { status: 202 });
      }
      return await pollUntilFinished(
        container,
        existing.id,
        params.timeoutMs ?? 60000,
        params.successStatus ?? 200
      );
    }

    const reqId = generateUlid(container.clock.nowMs(), crypto.randomBytes(10));
    const record = container.geminiRequests.enqueueRequest({
      id: reqId,
      projectId: params.projectId,
      kind: params.kind,
      payloadJson: JSON.stringify(params.payload),
      createdAt: container.clock.nowIso(),
    });

    if (isVitest) {
      if (record.kind === 'IDENTIFICATION_DEDUPE_CHECK') {
        await processDedupeCheckRequest(container, record);
      } else if (record.kind === 'SCREENING_REVERIFY_QUOTES') {
        await processReverifyQuotesRequest(container, record);
      } else if (record.kind === 'SNOWBALL_FETCH_SECOND_SOURCE') {
        await processSnowballFetchRequest(container, record);
      } else {
        await processRetrievalRequest(container, record);
      }
      const updated = container.geminiRequests.getRequest(reqId);
      if (params.isAsync) {
        return Response.json({ accepted: true, requestId: reqId }, { status: 202 });
      }
      if (updated?.status === 'DONE') {
        const parsed = parseResultJson(updated.resultJson);
        if (!parsed.ok) return Response.json({ ok: false, error: parsed.error }, { status: 500 });
        return Response.json(parsed.value, { status: params.successStatus ?? 200 });
      }
      return Response.json(
        { ok: false, error: updated?.errorMessage || 'Retrieval failed.' },
        { status: 400 }
      );
    }

    if (params.isAsync) {
      return Response.json({ accepted: true, requestId: reqId }, { status: 202 });
    }

    return await pollUntilFinished(
      container,
      reqId,
      params.timeoutMs ?? 60000,
      params.successStatus ?? 200
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}

async function pollUntilFinished(
  container: AppContainer,
  requestId: string,
  timeoutMs: number,
  successStatus: number
): Promise<Response> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const req = container.geminiRequests.getRequest(requestId);
    if (req?.status === 'DONE') {
      const parsed = parseResultJson(req.resultJson);
      if (!parsed.ok) return Response.json({ ok: false, error: parsed.error }, { status: 500 });
      return Response.json(parsed.value, { status: successStatus });
    }
    if (req?.status === 'FAILED') {
      if (
        req.errorCode === 'UNKNOWN_REQUEST_KIND' &&
        (req.kind === 'IDENTIFICATION_DEDUPE_CHECK' ||
          req.kind === 'SNOWBALL_FETCH_SECOND_SOURCE')
      ) {
        const reclaimed = container.geminiRequests.reclaimFailedUnknownKindRequest(
          requestId,
          'bridge-fallback',
          container.clock.nowIso()
        );
        if (reclaimed) {
          if (req.kind === 'SNOWBALL_FETCH_SECOND_SOURCE') {
            await processSnowballFetchRequest(container, reclaimed);
          } else {
            await processDedupeCheckRequest(container, reclaimed);
          }
          continue;
        }
      }
      return Response.json(
        { ok: false, error: req.errorMessage || 'Retrieval failed', errorCode: req.errorCode },
        { status: 400 }
      );
    }
    if (req?.status === 'CANCELLED') {
      return Response.json(
        { ok: false, error: 'Request was cancelled', errorCode: 'CANCELLED' },
        { status: 400 }
      );
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return Response.json(
    { ok: false, error: 'Retrieval request timed out in worker.' },
    { status: 504 }
  );
}
