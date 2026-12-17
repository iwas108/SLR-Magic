import {
  handleGetReviewWorkbench,
  handlePostReviewAction,
} from '@/api/screening-handlers';

export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetReviewWorkbench(id, request);
}

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handlePostReviewAction(id, request);
}
