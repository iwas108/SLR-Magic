import { handleGetJourney } from '@/api/journey-handlers';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetJourney(id, req);
}
