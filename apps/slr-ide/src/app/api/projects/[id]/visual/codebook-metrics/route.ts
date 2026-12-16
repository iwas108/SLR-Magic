import { computeProjectCodebookMetrics } from '@/application/use-cases/codebook-metrics-use-case';
import { getDefaultContainer } from '@/infra/container';

export async function GET(
  _request: Request,
  props: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id: projectId } = await props.params;
  const container = await getDefaultContainer();
  const res = computeProjectCodebookMetrics(container, projectId);
  if (!res.ok) {
    return Response.json({ error: res.error }, { status: 404 });
  }
  return Response.json(res.value);
}
