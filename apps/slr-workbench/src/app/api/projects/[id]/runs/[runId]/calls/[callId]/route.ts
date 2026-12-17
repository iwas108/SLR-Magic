import { handleGetRunCallDetail } from '@/api/run-call-detail-handlers';

export async function GET(
  _request: Request,
  context: {
    readonly params: Promise<{
      readonly id: string;
      readonly runId: string;
      readonly callId: string;
    }>;
  }
): Promise<Response> {
  const { id, runId, callId } = await context.params;
  return handleGetRunCallDetail(id, runId, callId);
}
