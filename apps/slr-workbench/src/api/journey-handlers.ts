import {
  exportJourneyFiltered,
  exportJourneyProtocolDiffCsv,
  exportRecordDossier,
  getJourneyProtocolDiff,
} from '@/application/use-cases/record-journey-export-diff';
import {
  getJourneyFlow,
  getRecordJourneyDetail,
  listJourneyRecords,
  listJourneySourceRows,
  type RecordJourneyUseCaseDeps,
} from '@/application/use-cases/record-journey-use-case';
import type { JourneyBucketId } from '@/domain/journey/types';
import { getDefaultContainer } from '@/infra/container';
import { journeyQuerySchema } from './journey-schemas';

function errorStatus(code: string): number {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'UNAUTHORIZED') return 403;
  if (code === 'VALIDATION_ERROR') return 400;
  return 500;
}

export async function handleGetJourney(
  projectId: string,
  req: Request,
  explicitDeps?: RecordJourneyUseCaseDeps
): Promise<Response> {
  const url = new URL(req.url);
  const rawParams = Object.fromEntries(url.searchParams.entries());
  const parsed = journeyQuerySchema.safeParse(rawParams);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? 'Invalid query' }, { status: 400 });
  }

  const deps = explicitDeps ?? (await getDefaultContainer());
  const q = parsed.data;

  if (q.view === 'dossier' && q.recordId) {
    const res = exportRecordDossier(deps, projectId, {
      recordId: q.recordId,
      protocolVersionId: q.protocolVersionId,
      format: q.format === 'json' ? 'json' : 'md',
    });
    if (!res.ok) return Response.json({ error: res.error }, { status: errorStatus(res.code) });
    return new Response(res.value.body, {
      status: 200,
      headers: {
        'Content-Type': res.value.contentType,
        'Content-Disposition': `attachment; filename="${res.value.fileName}"`,
      },
    });
  }

  if (q.recordId || q.sourceRowId) {
    const res = getRecordJourneyDetail(deps, projectId, {
      recordId: q.recordId,
      sourceRowId: q.sourceRowId,
      protocolVersionId: q.protocolVersionId,
    });
    if (!res.ok) return Response.json({ error: res.error }, { status: errorStatus(res.code) });
    return Response.json(res.value);
  }

  if (q.view === 'sources') {
    const res = listJourneySourceRows(deps, projectId, {
      status: q.status,
      arm: q.arm,
      batchId: q.batchId,
      query: q.q,
      page: q.page,
      pageSize: q.pageSize,
    });
    if (!res.ok) return Response.json({ error: res.error }, { status: errorStatus(res.code) });
    return Response.json(res.value);
  }

  if (q.view === 'diff') {
    if (q.format === 'csv') {
      const csvRes = exportJourneyProtocolDiffCsv(deps, projectId, {
        baseProtocolVersionId: q.protocolVersionId,
        compareProtocolVersionId: q.compareProtocolVersionId,
        arm: q.arm,
      });
      if (!csvRes.ok) return Response.json({ error: csvRes.error }, { status: errorStatus(csvRes.code) });
      return new Response(csvRes.value.body, {
        status: 200,
        headers: {
          'Content-Type': csvRes.value.contentType,
          'Content-Disposition': `attachment; filename="${csvRes.value.fileName}"`,
        },
      });
    }
    const res = getJourneyProtocolDiff(deps, projectId, {
      baseProtocolVersionId: q.protocolVersionId,
      compareProtocolVersionId: q.compareProtocolVersionId,
      arm: q.arm,
    });
    if (!res.ok) return Response.json({ error: res.error }, { status: errorStatus(res.code) });
    return Response.json(res.value);
  }

  if (q.view === 'export') {
    const scope = q.scope ?? 'canonical';
    const res = exportJourneyFiltered(deps, projectId, {
      scope,
      format: q.format === 'json' ? 'json' : 'csv',
      sourceStatus: q.status,
      batchId: q.batchId,
      filters: {
        protocolVersionId: q.protocolVersionId,
        scope: scope === 'sources' ? 'canonical' : scope,
        bucket: q.bucket as JourneyBucketId | undefined,
        arm: q.arm,
        sourceDb: q.sourceDb,
        exclusionCode: q.exclusionCode,
        actor: q.actor,
        qaBand: q.qaBand,
        codingStatus: q.codingStatus,
        tag: q.tag,
        q: q.q,
      },
    });
    if (!res.ok) return Response.json({ error: res.error }, { status: errorStatus(res.code) });
    return new Response(res.value.body, {
      status: 200,
      headers: {
        'Content-Type': res.value.contentType,
        'Content-Disposition': `attachment; filename="${res.value.fileName}"`,
      },
    });
  }

  if (q.view === 'records') {
    const recordScope = q.scope === 'all_with_dupes' ? 'all_with_dupes' : 'canonical';
    const res = listJourneyRecords(deps, projectId, {
      protocolVersionId: q.protocolVersionId,
      scope: recordScope,
      bucket: q.bucket as JourneyBucketId | undefined,
      arm: q.arm,
      sourceDb: q.sourceDb,
      exclusionCode: q.exclusionCode,
      actor: q.actor,
      qaBand: q.qaBand,
      codingStatus: q.codingStatus,
      tag: q.tag,
      q: q.q,
      page: q.page,
      pageSize: q.pageSize,
    });
    if (!res.ok) return Response.json({ error: res.error }, { status: errorStatus(res.code) });
    return Response.json(res.value);
  }

  const res = getJourneyFlow(deps, projectId, {
    protocolVersionId: q.protocolVersionId,
    arm: q.arm,
  });
  if (!res.ok) return Response.json({ error: res.error }, { status: errorStatus(res.code) });
  return Response.json(res.value);
}
