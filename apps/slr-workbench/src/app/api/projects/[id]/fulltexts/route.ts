import {
  handleGetFullTextsWorkbench,
  handlePostFullTextsAction,
} from '@/api/fulltext-handlers';

export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetFullTextsWorkbench(id, request);
}

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handlePostFullTextsAction(id, request);
}
