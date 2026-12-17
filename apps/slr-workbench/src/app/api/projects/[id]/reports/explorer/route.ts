import { handleGetReviewExplorer } from '@/api/reporting-explorer-handler';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetReviewExplorer(id, request);
}
