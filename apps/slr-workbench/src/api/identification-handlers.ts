import {
  getIdentificationOverview,
  getRecordDetail,
  listProjectRecords,
  resolveDuplicatePair,
} from '@/application/use-cases/dedupe-and-records-use-cases';
import {
  createManualRecord,
} from '@/application/use-cases/manual-and-v1-import-use-cases';
import {
  createSearchEntry,
  exportSearchLogCsv,
  importBatchToProject,
  previewImportFile,
} from '@/application/use-cases/search-and-import-use-cases';
import type {
  SearchArm,
  SourceDatabase,
} from '@/domain/identification/types';
import type { DomainErrorCode } from '@/domain/shared/result';
import { getDefaultContainer } from '@/infra/container';
import { enqueueOrRunViaWorker } from './worker-request-bridge';
import { PostIdentificationSchema } from './identification-schemas';

function mapStatusCode(code: DomainErrorCode): number {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'CONFLICT') return 409;
  if (code === 'UNAUTHORIZED') return 401;
  return 400;
}

export async function handleGetIdentificationOverview(
  projectId: string
): Promise<Response> {
  const container = await getDefaultContainer();
  const result = getIdentificationOverview(container, projectId);
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: mapStatusCode(result.code) }
    );
  }
  return Response.json(result.value);
}

export async function handleExportSearchLogCsv(
  projectId: string
): Promise<Response> {
  const container = await getDefaultContainer();
  const result = exportSearchLogCsv(container, projectId);
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: mapStatusCode(result.code) }
    );
  }
  return new Response(result.value.content, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${result.value.filename}"`,
    },
  });
}

export async function handlePostIdentificationAction(
  projectId: string,
  request: Request
): Promise<Response> {
  const raw: unknown = await request.json().catch(() => null);
  const parsed = PostIdentificationSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid identification request body.' },
      { status: 400 }
    );
  }

  const container = await getDefaultContainer();
  const data = parsed.data;

  if (data.action === 'create_search') {
    const res = createSearchEntry(container, projectId, data);
    if (!res.ok) {
      return Response.json(
        { error: res.error },
        { status: mapStatusCode(res.code) }
      );
    }
    return Response.json({ search: res.value }, { status: 201 });
  }

  if (data.action === 'preview_file') {
    const res = previewImportFile(container, projectId, data);
    if (!res.ok) {
      return Response.json(
        { error: res.error },
        { status: mapStatusCode(res.code) }
      );
    }
    return Response.json({ preview: res.value });
  }

  if (data.action === 'import_batch') {
    const res = importBatchToProject(container, projectId, data);
    if (!res.ok) {
      return Response.json(
        { error: res.error },
        { status: mapStatusCode(res.code) }
      );
    }
    return Response.json(res.value, { status: 201 });
  }

  if (data.action === 'create_manual_record') {
    const res = createManualRecord(container, projectId, data);
    if (!res.ok) {
      return Response.json(
        { error: res.error },
        { status: mapStatusCode(res.code) }
      );
    }
    return Response.json(res.value, { status: 201 });
  }

  if (data.action === 'resolve_duplicate') {
    const res = resolveDuplicatePair(container, projectId, {
      recordAId: data.recordAId,
      recordBId: data.recordBId,
      action: data.decisionAction,
      reason: data.reason,
    });
    if (!res.ok) {
      return Response.json(
        { error: res.error },
        { status: mapStatusCode(res.code) }
      );
    }
    return Response.json(res.value);
  }

  return enqueueOrRunViaWorker(container, {
    projectId,
    kind: 'IDENTIFICATION_DEDUPE_CHECK',
    payload: {
      threshold: data.threshold,
      batchSize: data.batchSize,
    },
    isAsync: data.async ?? true,
  });
}

export async function handleListProjectRecords(
  projectId: string,
  request: Request
): Promise<Response> {
  const url = new URL(request.url);
  const container = await getDefaultContainer();

  if (url.searchParams.get('export') === 'csv' || url.searchParams.get('export') === 'records') {
    const { exportRecordsCsv } = await import(
      '@/application/use-cases/records-export-use-cases'
    );
    const csv = exportRecordsCsv(container, projectId);
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="records_${projectId}.csv"`,
      },
    });
  }

  const recordId = url.searchParams.get('recordId');
  if (recordId) {
    const detail = getRecordDetail(container, projectId, recordId);
    if (!detail.ok) {
      return Response.json(
        { error: detail.error },
        { status: mapStatusCode(detail.code) }
      );
    }
    return Response.json({ detail: detail.value });
  }

  const query = url.searchParams.get('query') ?? undefined;
  const sourceDb = (url.searchParams.get('sourceDb') ?? 'ALL') as
    | SourceDatabase
    | 'ALL';
  const searchArm = (url.searchParams.get('searchArm') ?? 'ALL') as
    | SearchArm
    | 'ALL';
  const status = (url.searchParams.get('status') ?? 'CANONICAL') as
    | 'CANONICAL'
    | 'MERGED'
    | 'EMPTY_DOI'
    | 'ALL';
  const tag = url.searchParams.get('tag') ?? 'ALL';

  const result = listProjectRecords(container, projectId, {
    query,
    sourceDb,
    searchArm,
    status,
    tag,
  });
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: mapStatusCode(result.code) }
    );
  }
  return Response.json(result.value);
}

export { handlePostRecordAction } from './identification-record-handlers';
