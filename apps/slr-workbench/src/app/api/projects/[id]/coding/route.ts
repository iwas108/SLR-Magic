import {
  handleGetCodingWorkbench,
  handlePostCodingAction,
} from '@/api/coding-handlers';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetCodingWorkbench(id, request);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handlePostCodingAction(id, request);
}
