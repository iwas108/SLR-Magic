import { handleConfigureHosting, handleGetHosting } from '@/api/v2-hosting-sync-handlers';

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetHosting(id);
}

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleConfigureHosting(request, id);
}
