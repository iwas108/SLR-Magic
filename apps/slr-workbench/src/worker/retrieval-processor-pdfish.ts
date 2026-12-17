import type { AppContainer } from '@/infra/container';
import type { GeminiRequestRecord } from '@/domain/worker/gemini-requests-types';
import {
  testPdfishConnection,
  previewPdfishImport,
  importPdfishRecords,
  lookupPdfishForRecord,
  pushQueueToPdfish,
} from '@/application/use-cases/fulltext-pdfish';

export async function processPdfishRetrieval(
  container: AppContainer,
  request: GeminiRequestRecord,
  payload: Record<string, unknown>,
  reportProgress: (done: number, total: number, partial?: unknown) => void,
  isCancelled: () => boolean
): Promise<boolean> {
  const projectId = request.projectId;

  switch (request.kind) {
    case 'RETRIEVAL_TEST_PDFISH': {
      const baseUrl = typeof payload.baseUrl === 'string' ? payload.baseUrl : undefined;
      const res = await testPdfishConnection(container, baseUrl);
      const finishIso = container.clock.nowIso();
      if (res.ok) {
        container.geminiRequests.completeRequest(request.id, JSON.stringify(res.value), finishIso);
      } else {
        container.geminiRequests.failRequest(request.id, 'CONNECTION_FAILED', res.error, finishIso);
      }
      return true;
    }

    case 'RETRIEVAL_PREVIEW_PDFISH': {
      if (!projectId) {
        container.geminiRequests.failRequest(request.id, 'MISSING_PROJECT', 'Project ID is required', container.clock.nowIso());
        return true;
      }
      const res = await previewPdfishImport(container, projectId, {
        baseUrl: typeof payload.baseUrl === 'string' ? payload.baseUrl : undefined,
        batchId: typeof payload.batchId === 'string' ? payload.batchId : undefined,
      });
      const finishIso = container.clock.nowIso();
      if (res.ok) {
        container.geminiRequests.completeRequest(request.id, JSON.stringify(res.value), finishIso);
      } else {
        container.geminiRequests.failRequest(request.id, 'PREVIEW_FAILED', res.error, finishIso);
      }
      return true;
    }

    case 'RETRIEVAL_IMPORT_PDFISH': {
      if (!projectId) {
        container.geminiRequests.failRequest(request.id, 'MISSING_PROJECT', 'Project ID is required', container.clock.nowIso());
        return true;
      }
      const recordIds = Array.isArray(payload.recordIds) ? (payload.recordIds as string[]) : [];
      const res = await importPdfishRecords(
        container,
        projectId,
        {
          recordIds,
          baseUrl: typeof payload.baseUrl === 'string' ? payload.baseUrl : undefined,
          batchId: typeof payload.batchId === 'string' ? payload.batchId : undefined,
        },
        {
          shouldCancel: isCancelled,
          onProgress: (done, total, partial) => reportProgress(done, total, partial),
        }
      );
      const finishIso = container.clock.nowIso();
      if (isCancelled()) {
        container.geminiRequests.cancelRequest(request.id, finishIso);
        return true;
      }
      if (res.ok) {
        container.geminiRequests.completeRequest(request.id, JSON.stringify(res.value), finishIso);
      } else {
        container.geminiRequests.failRequest(request.id, 'IMPORT_FAILED', res.error, finishIso);
      }
      return true;
    }

    case 'RETRIEVAL_LOOKUP_PDFISH': {
      if (!projectId) {
        container.geminiRequests.failRequest(request.id, 'MISSING_PROJECT', 'Project ID is required', container.clock.nowIso());
        return true;
      }
      const res = await lookupPdfishForRecord(container, projectId, {
        recordId: String(payload.recordId ?? ''),
        baseUrl: typeof payload.baseUrl === 'string' ? payload.baseUrl : undefined,
      });
      const finishIso = container.clock.nowIso();
      if (res.ok) {
        container.geminiRequests.completeRequest(request.id, JSON.stringify(res.value), finishIso);
      } else {
        container.geminiRequests.failRequest(request.id, 'LOOKUP_FAILED', res.error, finishIso);
      }
      return true;
    }

    case 'RETRIEVAL_PUSH_PDFISH_QUEUE': {
      if (!projectId) {
        container.geminiRequests.failRequest(request.id, 'MISSING_PROJECT', 'Project ID is required', container.clock.nowIso());
        return true;
      }
      const res = await pushQueueToPdfish(container, projectId, {
        uniqueFolderId: String(payload.uniqueFolderId ?? ''),
        syncMode: payload.syncMode === 'merge' ? 'merge' : 'replace_sought',
        baseUrl: typeof payload.baseUrl === 'string' ? payload.baseUrl : undefined,
      });
      const finishIso = container.clock.nowIso();
      if (res.ok) {
        container.geminiRequests.completeRequest(request.id, JSON.stringify(res.value), finishIso);
      } else {
        container.geminiRequests.failRequest(request.id, 'PUSH_FAILED', res.error, finishIso);
      }
      return true;
    }

    default:
      return false;
  }
}
