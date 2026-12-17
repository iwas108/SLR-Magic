import { handleGetVisualTemplates } from '@/api/visual-handlers';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetVisualTemplates(id, request);
}
