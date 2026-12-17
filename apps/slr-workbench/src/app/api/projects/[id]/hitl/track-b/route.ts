import { handleTrackBAction, handleTrackBCohort } from '@/api/v2-hitl-handlers';

export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleTrackBCohort(request, id);
}

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleTrackBAction(request, id);
}
