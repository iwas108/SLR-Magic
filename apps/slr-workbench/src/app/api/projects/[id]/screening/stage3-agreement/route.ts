import { handleGetStage3PilotAgreement } from '@/api/pilot-sample-handlers';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetStage3PilotAgreement(id, request);
}
