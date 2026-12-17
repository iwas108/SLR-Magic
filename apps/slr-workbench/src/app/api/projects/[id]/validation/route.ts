import {
  handleGetValidationWorkbench,
  handlePostValidationAction,
} from '@/api/validation-handlers';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetValidationWorkbench(id, request);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handlePostValidationAction(id, request);
}
