import { getReportExportCounts } from '@/application/use-cases/reporting-export-counts-use-case';
import { getDefaultContainer, type AppContainer } from '@/infra/container';

export async function handleGetReportExportCounts(
  projectId: string,
  request?: Request,
  containerOverride?: AppContainer
): Promise<Response> {
  const url = request ? new URL(request.url, 'http://127.0.0.1') : null;
  const protocolVersionId = url?.searchParams.get('protocolVersionId') ?? undefined;
  const container = containerOverride ?? (await getDefaultContainer());
  const res = getReportExportCounts(container, projectId, protocolVersionId);
  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : 400;
    return Response.json({ error: res.error }, { status });
  }
  return Response.json(res.value);
}
