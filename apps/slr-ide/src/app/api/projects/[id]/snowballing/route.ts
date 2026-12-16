import {
  handleGetSnowballWorkbench,
  handlePostSnowballAction,
} from '@/api/snowball-handlers';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetSnowballWorkbench(id, request);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handlePostSnowballAction(id, request);
}
