import type { AppContainer } from '@/infra/container';
import type { GeminiRequestRecord } from '@/domain/worker/gemini-requests-types';
import {
  batchLookupUnpaywall,
  lookupUnpaywallForRecord,
} from '@/application/use-cases/fulltext-unpaywall';
import { processPdfishRetrieval } from './retrieval-processor-pdfish';
import { processFilesRetrieval } from './retrieval-processor-files';

export async function processRetrievalRequest(
  container: AppContainer,
  request: GeminiRequestRecord
): Promise<void> {
  const payload = JSON.parse(request.payloadJson || '{}') as Record<string, unknown>;
  const projectId = request.projectId;
  const isCancelled = () => container.geminiRequests.isRequestCancelled(request.id);

  const reportProgress = (done: number, total: number, partial?: unknown) => {
    const progressPayload = {
      status: 'RUNNING',
      done,
      total,
      countedRecords: done,
      totalRecords: total,
      ...(partial ? { partialResult: partial } : {}),
    };
    container.geminiRequests.updateProgress(
      request.id,
      JSON.stringify(progressPayload),
      container.clock.nowIso()
    );
  };

  const handledByPdfish = await processPdfishRetrieval(
    container,
    request,
    payload,
    reportProgress,
    isCancelled
  );
  if (handledByPdfish) return;

  const handledByFiles = await processFilesRetrieval(
    container,
    request,
    payload,
    reportProgress,
    isCancelled
  );
  if (handledByFiles) return;

  switch (request.kind) {
    case 'RETRIEVAL_BATCH_UNPAYWALL': {
      if (!projectId) {
        container.geminiRequests.failRequest(
          request.id,
          'MISSING_PROJECT',
          'Project ID is required',
          container.clock.nowIso()
        );
        return;
      }
      const res = await batchLookupUnpaywall(
        container,
        projectId,
        {
          contactEmail: typeof payload.contactEmail === 'string' ? payload.contactEmail : undefined,
          limit: typeof payload.limit === 'number' ? payload.limit : undefined,
          delayMs: typeof payload.delayMs === 'number' ? payload.delayMs : undefined,
          excludeRecordIds: Array.isArray(payload.excludeRecordIds)
            ? (payload.excludeRecordIds as string[])
            : undefined,
        },
        {
          shouldCancel: isCancelled,
          onProgress: (done, total, partial) => reportProgress(done, total, partial),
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
          JSON.stringify({ summary: res.value }),
          finishIso
        );
      } else {
        container.geminiRequests.failRequest(
          request.id,
          'BATCH_UNPAYWALL_FAILED',
          res.error,
          finishIso
        );
      }
      break;
    }

    case 'RETRIEVAL_LOOKUP_UNPAYWALL': {
      if (!projectId) {
        container.geminiRequests.failRequest(
          request.id,
          'MISSING_PROJECT',
          'Project ID is required',
          container.clock.nowIso()
        );
        return;
      }
      const res = await lookupUnpaywallForRecord(container, projectId, {
        recordId: String(payload.recordId ?? ''),
        contactEmail: typeof payload.contactEmail === 'string' ? payload.contactEmail : undefined,
      });
      const finishIso = container.clock.nowIso();
      if (res.ok) {
        container.geminiRequests.completeRequest(
          request.id,
          JSON.stringify({ lookup: res.value }),
          finishIso
        );
      } else {
        container.geminiRequests.failRequest(
          request.id,
          'LOOKUP_FAILED',
          res.error,
          finishIso
        );
      }
      break;
    }

    default:
      container.geminiRequests.failRequest(
        request.id,
        'UNKNOWN_REQUEST_KIND',
        `Unknown retrieval request kind: ${request.kind}`,
        container.clock.nowIso()
      );
  }
}
