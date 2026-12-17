import { handleGetReportsSummary } from '@/api/reporting-summary-handler';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetReportsSummary(id, request);
}
