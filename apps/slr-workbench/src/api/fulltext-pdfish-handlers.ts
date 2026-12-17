import type { PostFullTextsAction } from './fulltext-schemas';
import type { AppContainer } from '@/infra/container';
import type { DomainErrorCode } from '@/domain/shared/result';
import { updatePdfishConfig } from '@/application/use-cases/fulltext-pdfish';
import { enqueueOrRunViaWorker } from './worker-request-bridge';

function mapStatusCode(code: DomainErrorCode): number {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'CONFLICT') return 409;
  if (code === 'UNAUTHORIZED') return 401;
  return 400;
}

export async function handlePdfishAction(
  container: AppContainer,
  projectId: string,
  data: Extract<
    PostFullTextsAction,
    { action: 'preview_pdfish' | 'import_pdfish' | 'lookup_pdfish' | 'test_pdfish' | 'update_pdfish_config' | 'push_pdfish_queue' }
  >
): Promise<Response> {
  if (data.action === 'preview_pdfish') {
    return enqueueOrRunViaWorker(container, {
      projectId,
      kind: 'RETRIEVAL_PREVIEW_PDFISH',
      payload: {
        baseUrl: data.baseUrl,
        batchId: data.batchId,
      },
      isAsync: data.async,
    });
  }

  if (data.action === 'import_pdfish') {
    return enqueueOrRunViaWorker(container, {
      projectId,
      kind: 'RETRIEVAL_IMPORT_PDFISH',
      payload: {
        recordIds: data.recordIds,
        baseUrl: data.baseUrl,
        batchId: data.batchId,
      },
      isAsync: data.async,
    });
  }

  if (data.action === 'lookup_pdfish') {
    return enqueueOrRunViaWorker(container, {
      projectId,
      kind: 'RETRIEVAL_LOOKUP_PDFISH',
      payload: {
        recordId: data.recordId,
        baseUrl: data.baseUrl,
      },
      isAsync: data.async,
    });
  }

  if (data.action === 'test_pdfish') {
    return enqueueOrRunViaWorker(container, {
      projectId,
      kind: 'RETRIEVAL_TEST_PDFISH',
      payload: {
        baseUrl: data.baseUrl,
      },
      isAsync: data.async,
    });
  }

  if (data.action === 'push_pdfish_queue') {
    return enqueueOrRunViaWorker(container, {
      projectId,
      kind: 'RETRIEVAL_PUSH_PDFISH_QUEUE',
      payload: {
        uniqueFolderId: data.uniqueFolderId,
        syncMode: data.syncMode,
        baseUrl: data.baseUrl,
      },
      isAsync: data.async,
    });
  }

  const res = updatePdfishConfig(container, {
    enabled: data.enabled,
    baseUrl: data.baseUrl,
    batchId: data.batchId,
  });
  if (!res.ok) {
    return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
  }
  return Response.json({ config: res.value });
}
