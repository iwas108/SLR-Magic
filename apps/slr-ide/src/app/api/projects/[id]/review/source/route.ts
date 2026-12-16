import { handleGetReviewSource } from '@/api/screening-handlers';

export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetReviewSource(id, request);
}
