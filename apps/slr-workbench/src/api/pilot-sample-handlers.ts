import { getDefaultContainer } from '@/infra/container';
import {
  computeStage3PilotAgreement,
} from '@/application/use-cases/stage3-agreement-use-cases';
import {
  createOrUpdateStage3_4PilotSample,
  loadStage3_4PilotSample,
} from '@/application/use-cases/pilot-sample-use-cases';
import type { DomainErrorCode } from '@/domain/shared/result';

function mapStatusCode(code: DomainErrorCode): number {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'CONFLICT') return 409;
  if (code === 'UNAUTHORIZED') return 401;
  return 400;
}

export async function handleGetStage3PilotAgreement(
  projectId: string,
  request: Request
): Promise<Response> {
  const url = new URL(request.url);
  const format = url.searchParams.get('format') ?? undefined;
  const protocolVersionId = url.searchParams.get('protocolVersionId') ?? undefined;

  const container = await getDefaultContainer();
  const res = computeStage3PilotAgreement(container, projectId, protocolVersionId);
  if (!res.ok) {
    return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
  }

  if (format === 'csv') {
    return new Response(res.value.csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="stage3_pilot_agreement.csv"',
      },
    });
  }

  return Response.json(res.value);
}

export async function handleGetStage3_4PilotSample(
  projectId: string,
  _request: Request
): Promise<Response> {
  const container = await getDefaultContainer();
  const pilot = loadStage3_4PilotSample(container, projectId);
  if (!pilot) {
    return Response.json({ error: 'No Stage 3 & 4 pilot sample found.' }, { status: 404 });
  }
  return Response.json(pilot);
}

export async function handlePostStage3_4PilotSample(
  projectId: string,
  request: Request
): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as {
    recordIds?: string[];
    targetSize?: number;
    seed?: string;
  };

  const container = await getDefaultContainer();
  const res = createOrUpdateStage3_4PilotSample(container, projectId, {
    recordIds: body.recordIds,
    targetSize: body.targetSize,
    seed: body.seed,
  });

  if (!res.ok) {
    return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
  }

  return Response.json(res.value, { status: 201 });
}
