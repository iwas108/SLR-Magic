import {
  addSnowballSeedNote,
  linkBulkCitationImports,
} from '@/application/use-cases/snowball-bulk-chase-use-cases';
import { fetchSecondSourceCitations } from '@/application/use-cases/snowball-second-source-use-cases';
import { importSecondSourcePreview } from '@/application/use-cases/snowball-second-source-import';
import {
  closeSnowballIteration,
  executeSnowballImport,
  exportSnowballCsv,
  getSnowballWorkbench,
  openNextSnowballIteration,
} from '@/application/use-cases/snowball-use-cases';
import { evaluateWorkerLiveness, type WorkerHeartbeat } from '@/domain/worker/heartbeat';
import { getDefaultContainer } from '@/infra/container';
import {
  snowballActionBodySchema,
  snowballExportQuerySchema,
} from './snowball-schemas';
import { enqueueOrRunViaWorker } from './worker-request-bridge';

export async function handleGetSnowballWorkbench(
  projectId: string,
  _request: Request
): Promise<Response> {
  const container = await getDefaultContainer();
  const res = await getSnowballWorkbench(container, projectId);
  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : 400;
    return Response.json({ error: res.error }, { status });
  }

  return Response.json(res.value);
}

export async function handlePostSnowballAction(
  projectId: string,
  request: Request
): Promise<Response> {
  const container = await getDefaultContainer();
  let bodyJson: unknown;
  try {
    bodyJson = await request.json();
  } catch {
    return Response.json(
      { error: 'Invalid JSON in request body.' },
      { status: 400 }
    );
  }

  // Support implicit IMPORT action if not supplied
  if (
    bodyJson &&
    typeof bodyJson === 'object' &&
    !('action' in bodyJson)
  ) {
    bodyJson = { ...bodyJson, action: 'IMPORT' };
  }

  const parseResult = snowballActionBodySchema.safeParse(bodyJson);
  if (!parseResult.success) {
    return Response.json(
      { error: 'Invalid request data', details: parseResult.error.issues },
      { status: 400 }
    );
  }

  if (parseResult.data.action === 'CLOSE_ITERATION') {
    const res = await closeSnowballIteration(container, projectId);
    if (!res.ok) {
      const status = res.code === 'NOT_FOUND' ? 404 : 400;
      return Response.json({ error: res.error }, { status });
    }
    return Response.json(res.value);
  }

  if (parseResult.data.action === 'OPEN_NEXT_ITERATION') {
    const res = await openNextSnowballIteration(container, projectId);
    if (!res.ok) {
      const status = res.code === 'NOT_FOUND' ? 404 : res.code === 'CONFLICT' ? 409 : 400;
      return Response.json({ error: res.error }, { status });
    }
    return Response.json(res.value);
  }

  if (parseResult.data.action === 'LINK_BULK_IMPORTS') {
    const res = await linkBulkCitationImports(container, projectId, {
      assignments: parseResult.data.assignments,
      seedSelectionMode: parseResult.data.seedSelectionMode,
      seedRecordIds: parseResult.data.seedRecordIds,
      notes: parseResult.data.notes,
    });
    if (!res.ok) {
      const status = res.code === 'NOT_FOUND' ? 404 : 400;
      return Response.json({ error: res.error }, { status });
    }
    return Response.json(res.value);
  }

  if (parseResult.data.action === 'ADD_SEED_NOTE') {
    const res = await addSnowballSeedNote(container, projectId, {
      seedRecordId: parseResult.data.seedRecordId,
      note: parseResult.data.note,
    });
    if (!res.ok) {
      const status = res.code === 'NOT_FOUND' ? 404 : 400;
      return Response.json({ error: res.error }, { status });
    }
    return Response.json(res.value);
  }

  if (parseResult.data.action === 'FETCH_SECOND_SOURCE') {
    const heartbeat = container.appSettings.get<WorkerHeartbeat>('worker.heartbeat');
    const workerStatus = evaluateWorkerLiveness(heartbeat, Date.now());
    if (workerStatus.online && parseResult.data.async) {
      return enqueueOrRunViaWorker(container, {
        projectId,
        kind: 'SNOWBALL_FETCH_SECOND_SOURCE',
        payload: {
          seedRecordIds: parseResult.data.seedRecordIds,
          enableProtocol8Filter: parseResult.data.enableProtocol8Filter,
          sources: parseResult.data.sources,
        },
        isAsync: true,
      });
    }
    const res = await fetchSecondSourceCitations(container, projectId, {
      seedRecordIds: parseResult.data.seedRecordIds,
      enableProtocol8Filter: parseResult.data.enableProtocol8Filter,
      sources: parseResult.data.sources,
    });
    if (!res.ok) {
      const status = res.code === 'NOT_FOUND' ? 404 : 400;
      return Response.json({ error: res.error }, { status });
    }
    return Response.json(res.value);
  }

  if (parseResult.data.action === 'IMPORT_SECOND_SOURCE') {
    const res = await importSecondSourcePreview(container, projectId, {
      fetchRunId: parseResult.data.fetchRunId,
    });
    if (!res.ok) {
      const status =
        res.code === 'NOT_FOUND' ? 404 : res.code === 'CONFLICT' ? 409 : 400;
      return Response.json({ error: res.error }, { status });
    }
    return Response.json(res.value);
  }

  const { seedRecordId, direction, fileName, fileContent, format, notes } =
    parseResult.data;

  const res = await executeSnowballImport(container, projectId, {
    seedRecordId,
    direction,
    fileName,
    fileContent,
    format,
    notes,
  });

  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : 400;
    return Response.json({ error: res.error }, { status });
  }

  return Response.json(res.value);
}

export async function handleExportSnowball(
  projectId: string,
  request: Request
): Promise<Response> {
  const container = await getDefaultContainer();
  const url = new URL(request.url);
  const typeParam = url.searchParams.get('type') ?? 'links';
  const parseResult = snowballExportQuerySchema.safeParse({ type: typeParam });

  if (!parseResult.success) {
    return Response.json(
      { error: 'Invalid export type', details: parseResult.error.issues },
      { status: 400 }
    );
  }

  const res = await exportSnowballCsv(
    container,
    projectId,
    parseResult.data.type
  );
  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : 400;
    return Response.json({ error: res.error }, { status });
  }

  return new Response(res.value.csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${res.value.fileName}"`,
    },
  });
}
