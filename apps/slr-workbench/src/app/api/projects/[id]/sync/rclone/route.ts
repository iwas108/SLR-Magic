import { handleRcloneSync } from '@/api/v2-hosting-sync-handlers';

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleRcloneSync(request, id);
}
