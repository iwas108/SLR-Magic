import {
  linkCompanionStudyRecord,
  unlinkCompanionStudyRecord,
} from '@/application/use-cases/study-grouping-use-cases';
import { toggleRecordTag } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { getStudyGroupingDetail } from '@/application/use-cases/study-grouping-use-cases';
import { getDefaultContainer } from '@/infra/container';
import { PostRecordsSchema } from './identification-schemas';
import type { DomainErrorCode } from '@/domain/shared/result';

function mapStatusCode(code: DomainErrorCode): number {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'CONFLICT') return 409;
  if (code === 'UNAUTHORIZED') return 401;
  return 400;
}

export async function handlePostRecordAction(
  projectId: string,
  request: Request
): Promise<Response> {
  const raw: unknown = await request.json().catch(() => null);
  const parsed = PostRecordsSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid record action request body.' },
      { status: 400 }
    );
  }
  const container = await getDefaultContainer();
  if (parsed.data.action === 'toggle_tag') {
    const result = toggleRecordTag(
      container,
      projectId,
      parsed.data.recordId,
      parsed.data.tag
    );
    if (!result.ok) {
      return Response.json(
        { error: result.error },
        { status: mapStatusCode(result.code) }
      );
    }
    return Response.json(result.value);
  }

  if (parsed.data.action === 'link_companion') {
    const result = linkCompanionStudyRecord(container, projectId, parsed.data);
    if (!result.ok) {
      return Response.json(
        { error: result.error, code: result.code },
        { status: mapStatusCode(result.code) }
      );
    }
    return Response.json(result.value);
  }

  if (parsed.data.action === 'unlink_companion') {
    const result = unlinkCompanionStudyRecord(container, projectId, parsed.data);
    if (!result.ok) {
      return Response.json(
        { error: result.error },
        { status: mapStatusCode(result.code) }
      );
    }
    return Response.json(result.value);
  }

  if (parsed.data.action === 'update_doi') {
    const { updateRecordDoi } = await import(
      '@/application/use-cases/record-doi-use-cases'
    );
    const result = updateRecordDoi(container, projectId, parsed.data);
    if (!result.ok) {
      return Response.json(
        {
          error: result.error,
          conflictRecord: (result.details as { conflictRecord?: unknown })
            ?.conflictRecord,
        },
        { status: mapStatusCode(result.code) }
      );
    }
    return Response.json(result.value);
  }

  if (parsed.data.action === 'resolve_missing_dois') {
    const { resolveMissingDoisBatch } = await import(
      '@/application/use-cases/batch-doi-resolver-use-cases'
    );
    const result = await resolveMissingDoisBatch(container, projectId, {
      limit: parsed.data.limit,
    });
    if (!result.ok) {
      return Response.json(
        { error: result.error },
        { status: mapStatusCode(result.code) }
      );
    }
    return Response.json(result.value);
  }

  const result = getStudyGroupingDetail(
    container,
    projectId,
    parsed.data.recordId
  );
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: mapStatusCode(result.code) }
    );
  }
  return Response.json(result.value);
}
