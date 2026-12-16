import { handleTrackA } from '@/api/v2-hitl-handlers';

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleTrackA(request, id);
}
