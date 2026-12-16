import {
  getLatestRunCallDetailForRecord,
  getRunCallDetail,
} from '@/application/use-cases/run-call-detail-use-cases';
import type { DomainErrorCode } from '@/domain/shared/result';
import { getDefaultContainer } from '@/infra/container';

function mapStatusCode(code: DomainErrorCode): number {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'CONFLICT') return 409;
  if (code === 'UNAUTHORIZED') return 401;
  return 400;
}

export async function handleGetRunCallDetail(
  projectId: string,
  runId: string,
  callId: string
): Promise<Response> {
  const container = await getDefaultContainer();
  const result = getRunCallDetail(container, projectId, runId, callId);
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: mapStatusCode(result.code) }
    );
  }
  return Response.json({ callDetail: result.value });
}

export async function handleGetRunCallsQuery(
  projectId: string,
  runId: string,
  request: Request
): Promise<Response> {
  const url = new URL(request.url);
  const recordId = url.searchParams.get('recordId')?.trim();
  if (!recordId) {
    return Response.json(
      { error: 'Missing recordId query parameter.' },
      { status: 400 }
    );
  }
  const container = await getDefaultContainer();
  const result = getLatestRunCallDetailForRecord(container, projectId, runId, recordId);
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: mapStatusCode(result.code) }
    );
  }
  return Response.json({ callDetail: result.value });
}
