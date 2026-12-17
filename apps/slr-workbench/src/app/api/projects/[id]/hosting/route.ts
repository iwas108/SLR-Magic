import { handleConfigureHosting } from '@/api/v2-hosting-sync-handlers';

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleConfigureHosting(request, id);
}
