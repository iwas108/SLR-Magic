import { handleGetRunCallsQuery } from '@/api/run-call-detail-handlers';

export async function GET(
  request: Request,
  context: {
    readonly params: Promise<{
      readonly id: string;
      readonly runId: string;
    }>;
  }
): Promise<Response> {
  const { id, runId } = await context.params;
  return handleGetRunCallsQuery(id, runId, request);
}
