import { handleGetReplicationBundleZip } from '@/api/reporting-bundle-zip-handler';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetReplicationBundleZip(id, request);
}
