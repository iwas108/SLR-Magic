import type { AppContainer } from '@/infra/container';
import type {
  GeminiRequestRecord,
  ReverifyQuotesRequestPayload,
} from '@/domain/worker/gemini-requests-types';
import { extractPdfWithWorker } from '@/infra/fulltext/pdf-text-extractor';
import { reverifyRunQuotes } from '@/application/use-cases/quote-reverification-use-cases';

/**
 * Executes Stage 2 quote re-verification (DRY_RUN or APPLY) in the background worker
 * with progress reporting and cooperative cancellation.
 */
export async function processReverifyQuotesRequest(
  container: AppContainer,
  request: GeminiRequestRecord
): Promise<void> {
  const projectId = request.projectId;
  if (!projectId) {
    container.geminiRequests.failRequest(
      request.id,
      'MISSING_PROJECT',
      'Project ID is required for quote re-verification.',
      container.clock.nowIso()
    );
    return;
  }

  const payload = JSON.parse(request.payloadJson || '{}') as ReverifyQuotesRequestPayload;
  if (!payload.runId) {
    container.geminiRequests.failRequest(
      request.id,
      'MISSING_RUN',
      'Run ID is required for quote re-verification.',
      container.clock.nowIso()
    );
    return;
  }

  const isCancelled = () => container.geminiRequests.isRequestCancelled(request.id);
  const res = await reverifyRunQuotes(
    {
      ...container,
      extractPdfPages: extractPdfWithWorker,
    },
    projectId,
    payload.runId,
    {
      mode: payload.mode ?? 'APPLY',
      offset: payload.offset,
      limit: payload.limit,
      shouldCancel: isCancelled,
      onProgress: (processed, total) => {
        container.geminiRequests.updateProgress(
          request.id,
          JSON.stringify({
            status: 'RUNNING',
            done: processed,
            total,
            countedRecords: processed,
            totalRecords: total,
          }),
          container.clock.nowIso()
        );
      },
    }
  );

  const finishIso = container.clock.nowIso();
  if (isCancelled()) {
    container.geminiRequests.cancelRequest(request.id, finishIso);
    return;
  }

  if (res.ok) {
    container.geminiRequests.completeRequest(
      request.id,
      JSON.stringify({ result: res.value }),
      finishIso
    );
  } else {
    container.geminiRequests.failRequest(
      request.id,
      'REVERIFY_QUOTES_FAILED',
      res.error,
      finishIso
    );
  }
}
