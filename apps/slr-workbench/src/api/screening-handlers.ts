import {
  controlStage1Run,
  listProjectRunsOverview,
  previewRetryFailedJobsForRun,
  previewStage1Run,
  raiseRunBudgetCapAndResume,
  recoverNotAssessedFromStoredResponses,
  rederiveStage1Run,
  retryFailedJobsForRun,
  startStage1Run,
} from '@/application/use-cases/run-use-cases';
import { reconcileRun } from '@/application/use-cases/run-reconcile-use-cases';
import {
  redactStage4RunFeedItemsForBlindLock,
  resolveStage4BlindLockState,
} from '@/application/use-cases/independent-core-blindness';
import type { DomainErrorCode } from '@/domain/shared/result';
import { getDefaultContainer } from '@/infra/container';
import { isE2eMode } from '@/infra/e2e-flag';
import { isRealLlmProvider } from '@/domain/llm/model-profile-policy';
import { PostRunsActionSchema } from './screening-schemas';

export {
  handleGetReviewQueue,
  handleGetReviewWorkbench,
  handlePostReviewAction,
  handleGetReviewSource,
  handleExportReviewDecisions,
} from './screening-review-handlers';

function mapStatusCode(code: DomainErrorCode): number {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'CONFLICT') return 409;
  if (code === 'UNAUTHORIZED') return 401;
  return 400;
}

export async function handleGetRunsOverview(
  projectId: string,
  request: Request
): Promise<Response> {
  const url = new URL(request.url);
  const selectedRunId = url.searchParams.get('runId') ?? undefined;
  const feedFilter = (url.searchParams.get('feedFilter') ?? undefined) as
    | import('@/infra/repositories/screening-run-telemetry-repository').RunFeedFilter
    | undefined;
  const feedQuery = url.searchParams.get('q') ?? undefined;
  const feedSort = (url.searchParams.get('sort') ?? undefined) as
    | import('@/infra/repositories/screening-run-telemetry-repository').RunFeedSort
    | undefined;
  const cursor = url.searchParams.get('cursor') ?? null;
  const limit = url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : 50;
  const feedOnly = url.searchParams.get('feedOnly') === 'true';

  const container = await getDefaultContainer();

  if (feedOnly && selectedRunId) {
    const rawItems = container.screening.listRecentRunFeedItems
      ? container.screening.listRecentRunFeedItems(projectId, selectedRunId, {
          limit, filter: feedFilter ?? 'ALL', cursor, query: feedQuery, sort: feedSort,
        })
      : [];
    const targetRun = container.screening.findRunById(projectId, selectedRunId);
    const items =
      targetRun?.stage === 'STAGE_4'
        ? redactStage4RunFeedItemsForBlindLock(
            rawItems,
            resolveStage4BlindLockState(container, projectId).lockedRecordIds
          )
        : rawItems;
    const last = items[items.length - 1];
    return Response.json({
      feed: items,
      items,
      nextCursor:
        items.length >= limit && last
          ? Buffer.from(
              JSON.stringify({
                createdAt: last.createdAt,
                recordId: last.recordId,
              })
            ).toString('base64url')
          : null,
    });
  }

  const result = listProjectRunsOverview(container, projectId, selectedRunId, {
    filter: feedFilter,
    query: feedQuery,
    sort: feedSort,
    cursor,
    limit,
  });
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: mapStatusCode(result.code) }
    );
  }
  return Response.json(result.value);
}

export async function handlePostRunsAction(
  projectId: string,
  request: Request
): Promise<Response> {
  const raw: unknown = await request.json().catch(() => null);
  const parsed = PostRunsActionSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid runs action request body.' },
      { status: 400 }
    );
  }

  const data = parsed.data;

  if ((data.action === 'preview_run' || data.action === 'start_run') && !isRealLlmProvider(data.provider) && !isE2eMode()) {
    return Response.json({ error: 'Mock provider is disabled outside E2E mode (SLR_E2E=1).' }, { status: 403 });
  }

  const container = await getDefaultContainer();

  if (data.action === 'preview_run') {
    const res = previewStage1Run(container, projectId, data);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
    return Response.json({ preview: res.value });
  }

  if (data.action === 'start_run') {
    const res = await startStage1Run(container, projectId, data);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
    return Response.json({ run: res.value }, { status: 201 });
  }

  if (data.action === 'control_run') {
    const res = controlStage1Run(
      container,
      projectId,
      data.runId,
      data.controlAction
    );
    if (!res.ok) {
      return Response.json(
        { error: res.error },
        { status: mapStatusCode(res.code) }
      );
    }
    return Response.json({ run: res.value });
  }

  if (data.action === 'raise_budget_and_resume') {
    const res = raiseRunBudgetCapAndResume(container, projectId, data.runId, data.newBudgetCapUsd);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
    return Response.json({ run: res.value });
  }

  if (data.action === 'reconcile_run') {
    const res = await reconcileRun(container, projectId, data.runId);
    if (!res.ok) {
      return Response.json(
        { error: res.error },
        { status: mapStatusCode(res.code) }
      );
    }
    return Response.json({ run: res.value });
  }

  if (data.action === 'preview_retry') {
    const res = previewRetryFailedJobsForRun(container, projectId, data.runId);
    if (!res.ok) {
      return Response.json(
        { error: res.error },
        { status: mapStatusCode(res.code) }
      );
    }
    return Response.json({ preview: res.value });
  }

  if (data.action === 'retry_failed_jobs') {
    const res = retryFailedJobsForRun(container, projectId, data.runId, {
      includeTechnicalErrors: data.includeTechnicalErrors,
      maxOutputTokens: data.maxOutputTokens,
      concurrency: data.concurrency,
    });
    if (!res.ok) {
      return Response.json(
        { error: res.error },
        { status: mapStatusCode(res.code) }
      );
    }
    return Response.json({ run: res.value });
  }

  if (data.action === 'recover_not_assessed') {
    const res = recoverNotAssessedFromStoredResponses(container, projectId, data.runId);
    if (!res.ok) {
      return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
    }
    return Response.json({ summary: res.value });
  }

  const res = rederiveStage1Run(container, projectId, data.runId);
  if (!res.ok) {
    return Response.json(
      { error: res.error },
      { status: mapStatusCode(res.code) }
    );
  }
  return Response.json({ summary: res.value });
}
