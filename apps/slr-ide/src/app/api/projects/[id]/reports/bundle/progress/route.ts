import { handleGetReplicationBundleProgress } from '@/api/reporting-bundle-progress-handler';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetReplicationBundleProgress(id, request);
}
