import type { AppContainer } from '@/infra/container';
import { testGeminiConnection } from '@/application/use-cases/gemini-connection-test';
import { refreshModelsFromApi } from '@/application/use-cases/refresh-models-use-cases';
import { processRetrievalRequest } from './retrieval-processor';
import { processDedupeCheckRequest } from './dedupe-processor';
import { processReverifyQuotesRequest } from './reverify-processor';
import { processSnowballFetchRequest } from './snowball-fetch-processor';
import type {
  ConnectionTestRequestPayload,
  GeminiRequestRecord,
} from '@/domain/worker/gemini-requests-types';
import { generateUlid } from '@/domain/shared/ulid';

export async function processNextGeminiRequest(
  container: AppContainer,
  claimedBy: string
): Promise<GeminiRequestRecord | null> {
  const nowIso = container.clock.nowIso();
  const request = container.geminiRequests.claimNextRequest(claimedBy, nowIso);
  if (!request) return null;

  try {
    if (request.kind === 'CONNECTION_TEST') {
      const payload = JSON.parse(
        request.payloadJson
      ) as ConnectionTestRequestPayload;
      const res = await testGeminiConnection(
        container,
        payload.modelId,
        payload.serviceTier
      );
      const finishIso = container.clock.nowIso();
      if (res.ok) {
        container.geminiRequests.completeRequest(
          request.id,
          JSON.stringify(res.value),
          finishIso
        );
      } else {
        container.geminiRequests.failRequest(
          request.id,
          res.stage ?? 'CONNECTION_FAILED',
          res.error,
          finishIso
        );
      }
    } else if (request.kind === 'REFRESH_MODELS') {
      const res = await refreshModelsFromApi(container);
      const finishIso = container.clock.nowIso();
      if (res.ok) {
        container.geminiRequests.completeRequest(
          request.id,
          JSON.stringify(res.value),
          finishIso
        );
      } else {
        container.geminiRequests.failRequest(
          request.id,
          'REFRESH_FAILED',
          res.error,
          finishIso
        );
      }
    } else if (request.kind.startsWith('RETRIEVAL_')) {
      await processRetrievalRequest(container, request);
    } else if (request.kind === 'IDENTIFICATION_DEDUPE_CHECK') {
      await processDedupeCheckRequest(container, request);
    } else if (request.kind === 'SCREENING_REVERIFY_QUOTES') {
      await processReverifyQuotesRequest(container, request);
    } else if (request.kind === 'SNOWBALL_FETCH_SECOND_SOURCE') {
      await processSnowballFetchRequest(container, request);
    } else {
      const finishIso = container.clock.nowIso();
      container.geminiRequests.failRequest(
        request.id,
        'UNKNOWN_REQUEST_KIND',
        `Worker cannot process unknown request kind: ${(request as { kind: string }).kind}`,
        finishIso
      );
    }

    const auditPayload = {
      id: generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)),
      eventType: 'GEMINI_REQUEST_PROCESSED',
      entityType: 'gemini_request',
      entityId: request.id,
      payloadJson: JSON.stringify({ requestId: request.id, kind: request.kind }),
      createdAt: container.clock.nowIso(),
    };
    if (request.projectId) {
      container.auditEvents.insertProjectScoped(request.projectId, auditPayload);
    } else {
      container.auditEvents.insertGlobal(auditPayload);
    }
  } catch (err: unknown) {
    const finishIso = container.clock.nowIso();
    const message = err instanceof Error ? err.message : String(err);
    container.geminiRequests.failRequest(
      request.id,
      'UNHANDLED_EXCEPTION',
      message,
      finishIso
    );
  }

  return container.geminiRequests.getRequest(request.id);
}
