import type {
  FullTextQueueFilter,
  FullTextSortField,
  SortDirection,
} from '@/application/use-cases/fulltext-dto';
import { exportRetrievalQueueCsv } from '@/application/use-cases/fulltext-export-use-cases';
import {
  recordFileCheckDecision,
} from '@/application/use-cases/fulltext-ingest';
import {
  getFullTextWorkbench,
  updateUnpaywallConfig,
} from '@/application/use-cases/fulltext-use-cases';
import { markFullTextNotRetrieved } from '@/application/use-cases/fulltext-batch-and-oa-use-cases';
import type { DomainErrorCode } from '@/domain/shared/result';
import { getDefaultContainer } from '@/infra/container';
import { PostFullTextsActionSchema } from './fulltext-schemas';
import { enqueueOrRunViaWorker } from './worker-request-bridge';

function mapStatusCode(code: DomainErrorCode): number {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'CONFLICT') return 409;
  if (code === 'UNAUTHORIZED') return 401;
  return 400;
}

function handleError(err: unknown): Response {
  const message = err instanceof Error ? err.message : String(err);
  return Response.json({ error: message }, { status: 500 });
}

function csvResponse(csv: string, filename: string): Response {
  return new Response(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}

export async function handleGetFullTextsWorkbench(
  projectId: string,
  request: Request
): Promise<Response> {
  try {
    const url = new URL(request.url);
    if (url.searchParams.get('export') === 'errors' || url.searchParams.get('export') === 'unpaywall_errors') {
      const container = await getDefaultContainer();
      const { exportRetrievalErrorsCsv } = await import('@/application/use-cases/fulltext-export-use-cases');
      return csvResponse(exportRetrievalErrorsCsv(container, projectId), `retrieval_errors_${projectId}.csv`);
    }

    if (url.searchParams.get('export') === 'retrieval_queue' || url.searchParams.get('export') === 'worklist') {
      const container = await getDefaultContainer();
      return csvResponse(exportRetrievalQueueCsv(container, projectId), `retrieval_queue_${projectId}.csv`);
    }

    if (url.searchParams.get('view') === 'progress') {
      const container = await getDefaultContainer();
      const { getRetrievalProgress } = await import('@/application/use-cases/fulltext-progress-use-cases');
      const res = getRetrievalProgress(container, projectId);
      if (!res.ok) return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
      return Response.json(res.value);
    }

    const selectedRecordId = url.searchParams.get('recordId') ?? undefined;
    const filter = (url.searchParams.get('filter') ?? 'ALL_SOUGHT') as FullTextQueueFilter;
    const reasonFilter = url.searchParams.get('reason') ?? undefined;
    const query = url.searchParams.get('query') ?? undefined;
    const cursor = url.searchParams.get('cursor') ?? undefined;
    const limitParam = url.searchParams.get('limit');
    const limit = limitParam ? parseInt(limitParam, 10) : undefined;
    const sortBy = (url.searchParams.get('sortBy') ?? undefined) as FullTextSortField | undefined;
    const sortDir = (url.searchParams.get('sortDir') ?? undefined) as SortDirection | undefined;

    const container = await getDefaultContainer();
    const result = getFullTextWorkbench(container, projectId, {
      filter, reasonFilter, query, selectedRecordId, cursor, limit, sortBy, sortDir,
    });
    if (!result.ok) return Response.json({ error: result.error }, { status: mapStatusCode(result.code) });
    return Response.json(result.value);
  } catch (err: unknown) {
    return handleError(err);
  }
}

export async function handlePostFullTextsAction(
  projectId: string,
  request: Request
): Promise<Response> {
  try {
    const raw: unknown = await request.json().catch(() => null);
    const parsed = PostFullTextsActionSchema.safeParse(raw);
    if (!parsed.success) return Response.json({ error: 'Invalid full-text action request body.' }, { status: 400 });

    const container = await getDefaultContainer();
    const data = parsed.data;

    if (data.action === 'attach_manual') {
      return enqueueOrRunViaWorker(container, {
        projectId,
        kind: 'RETRIEVAL_ATTACH_MANUAL',
        payload: { recordId: data.recordId, fileName: data.fileName, rawContent: data.rawContent },
        isAsync: data.async,
        successStatus: 201,
      });
    }

    if (data.action === 'bulk_match_folder') {
      return enqueueOrRunViaWorker(container, {
        projectId,
        kind: 'RETRIEVAL_SCAN_FOLDER',
        payload: { folderPath: data.folderPath, previewOnly: Boolean(data.previewOnly) },
        isAsync: data.async,
      });
    }

    if (data.action === 'accept_proposals') {
      return enqueueOrRunViaWorker(container, {
        projectId,
        kind: 'RETRIEVAL_ACCEPT_PROPOSALS',
        payload: { folderPath: data.folderPath, methodFilter: data.methodFilter, proposals: data.proposals },
        isAsync: data.async,
      });
    }

    if (data.action === 'rescan_record_folder') {
      return enqueueOrRunViaWorker(container, {
        projectId,
        kind: 'RETRIEVAL_RESCAN_RECORD',
        payload: { recordId: data.recordId, folderPath: data.folderPath },
        isAsync: data.async,
      });
    }

    if (data.action === 'batch_unpaywall') {
      return enqueueOrRunViaWorker(container, {
        projectId,
        kind: 'RETRIEVAL_BATCH_UNPAYWALL',
        payload: {
          contactEmail: data.contactEmail,
          limit: data.limit,
          delayMs: data.delayMs,
          excludeRecordIds: data.excludeRecordIds,
        },
        isAsync: data.async,
      });
    }

    if (data.action === 'mark_not_retrieved') {
      const res = markFullTextNotRetrieved(container, projectId, {
        recordId: data.recordId, reason: data.reason, notes: data.notes,
      });
      if (!res.ok) return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
      return Response.json({ event: res.value });
    }

    if (data.action === 'lookup_unpaywall') {
      return enqueueOrRunViaWorker(container, {
        projectId,
        kind: 'RETRIEVAL_LOOKUP_UNPAYWALL',
        payload: { recordId: data.recordId, contactEmail: data.contactEmail },
        isAsync: data.async,
      });
    }

    if (data.action === 'decide_file') {
      const res = recordFileCheckDecision(container, projectId, {
        fileId: data.fileId, action: data.decision, note: data.note,
      });
      if (!res.ok) return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
      return Response.json({ decision: res.value });
    }

    if (data.action === 'delete_file') {
      const { deleteFullTextFile } = await import('@/application/use-cases/fulltext-delete-file');
      const res = deleteFullTextFile(container, projectId, data.fileId);
      if (!res.ok) return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
      return Response.json({ deleted: res.value });
    }

    if (data.action === 'run_checks') {
      return enqueueOrRunViaWorker(container, {
        projectId, kind: 'RETRIEVAL_RUN_CHECKS', payload: { fileId: data.fileId }, isAsync: data.async,
      });
    }

    if (data.action === 'rerun_all_checks') {
      return enqueueOrRunViaWorker(container, {
        projectId, kind: 'RETRIEVAL_RERUN_ALL_CHECKS', payload: {}, isAsync: data.async,
      });
    }

    if (
      data.action === 'preview_pdfish' ||
      data.action === 'import_pdfish' ||
      data.action === 'lookup_pdfish' ||
      data.action === 'test_pdfish' ||
      data.action === 'update_pdfish_config' ||
      data.action === 'push_pdfish_queue'
    ) {
      const { handlePdfishAction } = await import('./fulltext-pdfish-handlers');
      return handlePdfishAction(container, projectId, data);
    }

    if (data.action === 'reextract_v3') {
      return enqueueOrRunViaWorker(container, {
        projectId, kind: 'RETRIEVAL_REEXTRACT_V3', payload: { limit: data.limit }, isAsync: data.async,
      });
    }

    if (data.action === 'bulk_confirm_ok') {
      const { bulkConfirmOkFiles } = await import('@/application/use-cases/fulltext-v3-and-bulk-use-cases');
      const res = bulkConfirmOkFiles(container, projectId);
      if (!res.ok) return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
      return Response.json(res.value);
    }

    if (data.action === 'update_record_doi') {
      const { updateRecordDoi } = await import('@/application/use-cases/record-doi-use-cases');
      const res = updateRecordDoi(container, projectId, data);
      if (!res.ok) {
        return Response.json(
          { error: res.error, conflictRecord: (res.details as { conflictRecord?: unknown })?.conflictRecord },
          { status: mapStatusCode(res.code) }
        );
      }
      return Response.json(res.value);
    }

    const res = updateUnpaywallConfig(container, { enabled: data.enabled, contactEmail: data.contactEmail });
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
    return Response.json({ config: res.value });
  } catch (err: unknown) {
    return handleError(err);
  }
}
