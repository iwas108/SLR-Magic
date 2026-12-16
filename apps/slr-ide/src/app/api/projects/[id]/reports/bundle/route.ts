import { handleGetReplicationBundle } from '@/api/reporting-handlers';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetReplicationBundle(id, request);
}
