import {
  handleGetStage3_4PilotSample,
  handlePostStage3_4PilotSample,
} from '@/api/pilot-sample-handlers';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetStage3_4PilotSample(id, request);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handlePostStage3_4PilotSample(id, request);
}
