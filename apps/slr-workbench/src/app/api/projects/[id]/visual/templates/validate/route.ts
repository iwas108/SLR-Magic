import { handleValidateVisualTemplate } from '@/api/visual-handlers';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleValidateVisualTemplate(id, request);
}
