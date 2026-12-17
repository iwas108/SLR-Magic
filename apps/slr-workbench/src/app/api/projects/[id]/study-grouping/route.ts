import { handlePostRecordAction } from '@/api/identification-handlers';

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handlePostRecordAction(id, request);
}
