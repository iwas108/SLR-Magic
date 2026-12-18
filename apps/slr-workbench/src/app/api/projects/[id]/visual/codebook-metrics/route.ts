import { computeProjectCodebookMetrics } from '@/application/use-cases/codebook-metrics-use-case';
import { getDefaultContainer } from '@/infra/container';

export async function GET(
  request: Request,
  props: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id: projectId } = await props.params;
  const protocolVersionId = new URL(request.url).searchParams.get('protocolVersionId') ?? undefined;
  const container = await getDefaultContainer();
  const res = computeProjectCodebookMetrics(container, projectId, { protocolVersionId });
  if (!res.ok) {
    return Response.json({ error: res.error }, { status: 404 });
  }
  return Response.json(res.value);
}
