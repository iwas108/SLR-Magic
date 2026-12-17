import { handleGetReportExportCounts } from '@/api/reporting-export-counts-handler';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleGetReportExportCounts(id, request);
}
