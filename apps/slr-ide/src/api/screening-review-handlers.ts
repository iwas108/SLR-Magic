import {
  getStage1ReviewWorkbench,
  submitHumanStage1Decision,
  submitHumanStage3Decision,
} from '@/application/use-cases/review-use-cases';
import { getRecordSourceDetail } from '@/application/use-cases/review-source-use-cases';
import { createStageDecisionsExportStream } from '@/application/use-cases/stage-decisions-export-use-cases';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import type { ReviewQueueFilter, ReviewQueueSort } from '@/application/use-cases/screening-dto';
import type { DomainErrorCode } from '@/domain/shared/result';
import { getDefaultContainer } from '@/infra/container';
import { PostReviewActionSchema } from './screening-schemas';

function mapStatusCode(code: DomainErrorCode): number {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'CONFLICT') return 409;
  if (code === 'UNAUTHORIZED') return 401;
  return 400;
}

function parseReviewFilter(val: string | null): ReviewQueueFilter {
  const upper = val?.toUpperCase();
  if (upper === 'INCLUDE' || upper === 'INCLUDED') return 'INCLUDE';
  if (upper === 'EXCLUDE' || upper === 'EXCLUDED') return 'EXCLUDE';
  if (upper === 'PILOT_SAMPLE' || upper === 'PILOT') return 'PILOT_SAMPLE';
  if (upper === 'ALL_SCREENED') return 'ALL_SCREENED';
  if (upper === 'UNSCREENED' || upper === 'NOT_SCREENED') return 'UNSCREENED';
  if (upper === 'HUMAN_REVIEWED') return 'HUMAN_REVIEWED';
  if (upper === 'DISAGREEMENT_V1') return 'DISAGREEMENT_V1';
  if (upper === 'REPEAT_DISAGREEMENT') return 'REPEAT_DISAGREEMENT';
  if (upper === 'BENCHMARK') return 'BENCHMARK';
  return 'NEEDS_HUMAN';
}

function parseReviewSort(val: string | null): ReviewQueueSort {
  const upper = val?.toUpperCase();
  if (upper === 'TITLE') return 'TITLE';
  if (upper === 'NEWEST_RESULT' || upper === 'RECENT') return 'NEWEST_RESULT';
  return 'NEEDS_HUMAN_FIRST';
}

export async function handleGetReviewQueue(
  projectId: string,
  request: Request
): Promise<Response> {
  const url = new URL(request.url);
  const rawStage = url.searchParams.get('stage');
  const stage = rawStage === 'STAGE_2' || rawStage === '2' ? 'STAGE_2' : rawStage === 'STAGE_3' || rawStage === '3' ? 'STAGE_3' : 'STAGE_1';
  const filter = parseReviewFilter(url.searchParams.get('filter'));
  const subFilter = url.searchParams.get('subFilter') ?? undefined;
  const query = url.searchParams.get('q') ?? url.searchParams.get('query') ?? undefined;
  const sort = parseReviewSort(url.searchParams.get('sort'));
  const limit = url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : 50;
  const cursor = url.searchParams.get('cursor') ?? undefined;
  const targetRecordId = url.searchParams.get('targetRecordId') ?? undefined;
  const protocolVersionId = url.searchParams.get('protocolVersionId') ?? undefined;

  const container = await getDefaultContainer();
  const result = getStage1ReviewWorkbench(container, projectId, {
    stage, filter, subFilter, query, sort, limit, cursor, targetRecordId, protocolVersionId,
  });
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: mapStatusCode(result.code) });
  }
  return Response.json(result.value);
}

export async function handleGetReviewWorkbench(
  projectId: string,
  request: Request
): Promise<Response> {
  const url = new URL(request.url);
  const rawStage = url.searchParams.get('stage');
  const stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' =
    rawStage === 'STAGE_2' || rawStage === '2' ? 'STAGE_2' : rawStage === 'STAGE_3' || rawStage === '3' ? 'STAGE_3' : 'STAGE_1';
  const filter = parseReviewFilter(url.searchParams.get('filter'));
  const subFilter = url.searchParams.get('subFilter') ?? undefined;
  const query = url.searchParams.get('q') ?? url.searchParams.get('query') ?? undefined;
  const sort = parseReviewSort(url.searchParams.get('sort'));
  const limit = Math.max(1, Math.min(500, Number(url.searchParams.get('limit') ?? 100)));
  const cursor = url.searchParams.get('cursor') ?? undefined;
  const targetRecordId = url.searchParams.get('record') ?? url.searchParams.get('recordId') ?? undefined;
  const protocolVersionId = url.searchParams.get('protocolVersionId') ?? undefined;

  const container = await getDefaultContainer();
  const result = getStage1ReviewWorkbench(container, projectId, {
    stage, filter, subFilter, query, sort, limit, cursor, targetRecordId, protocolVersionId,
  });
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: mapStatusCode(result.code) });
  }
  return Response.json(result.value);
}

export async function handlePostReviewAction(
  projectId: string,
  request: Request
): Promise<Response> {
  const raw: unknown = await request.json().catch(() => null);
  const parsed = PostReviewActionSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid review decision request body.' },
      { status: 400 }
    );
  }

  const container = await getDefaultContainer();
  if (parsed.data.action === 'record_stage3_decision') {
    const result = submitHumanStage3Decision(container, projectId, parsed.data);
    if (!result.ok) {
      return Response.json(
        { error: result.error },
        { status: mapStatusCode(result.code) }
      );
    }
    return Response.json(result.value, { status: 201 });
  }

  const result = submitHumanStage1Decision(container, projectId, parsed.data);
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: mapStatusCode(result.code) }
    );
  }
  return Response.json(result.value, { status: 201 });
}

export async function handleGetReviewSource(
  projectId: string,
  request: Request
): Promise<Response> {
  const url = new URL(request.url);
  const recordId = url.searchParams.get('recordId');
  if (!recordId) {
    return Response.json(
      { error: 'Missing recordId parameter.' },
      { status: 400 }
    );
  }
  const rawStage = url.searchParams.get('stage');
  const stage = rawStage === 'STAGE_2' || rawStage === '2' ? 'STAGE_2' : rawStage === 'STAGE_3' || rawStage === '3' ? 'STAGE_3' : 'STAGE_1';
  const protocolVersionId = url.searchParams.get('protocolVersionId') ?? undefined;

  const container = await getDefaultContainer();
  const result = getRecordSourceDetail(container, projectId, recordId, { stage, protocolVersionId });
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: mapStatusCode(result.code) }
    );
  }
  return Response.json(result.value);
}

export async function handleExportReviewDecisions(
  projectId: string,
  request: Request
): Promise<Response> {
  const container = await getDefaultContainer();
  const project = container.projects.findById(projectId);
  if (!project) return Response.json({ error: 'Project not found.' }, { status: 404 });

  const url = new URL(request.url);
  const rawStage = url.searchParams.get('stage');
  const stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' =
    rawStage === 'STAGE_2' || rawStage === '2' ? 'STAGE_2' : rawStage === 'STAGE_3' || rawStage === '3' ? 'STAGE_3' : 'STAGE_1';

  const allProtocols = container.protocols.listByProject(projectId);
  const requestedPvId = url.searchParams.get('protocolVersionId') ?? undefined;
  const activeProtocol = selectActiveProtocolVersion(allProtocols, requestedPvId);
  const protocolVersionId = activeProtocol?.id ?? '';
  const semver = activeProtocol?.semver ?? '1.0.0';
  const filter = parseReviewFilter(url.searchParams.get('filter'));
  const subFilter = url.searchParams.get('subFilter') ?? undefined;
  const query = url.searchParams.get('q') ?? url.searchParams.get('query') ?? undefined;

  const stream = createStageDecisionsExportStream(container, projectId, stage, protocolVersionId, {
    filter, subFilter, query,
  });

  const projectSlug = project.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 30);
  const filterSlug = subFilter ? `${filter.toLowerCase()}_${subFilter.toLowerCase()}` : filter.toLowerCase();
  const timestamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const fileName = `${projectSlug}_${stage.toLowerCase()}_v${semver}_${filterSlug}_${timestamp}.csv`;

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${fileName}"`,
    },
  });
}
