import {
  handleListProtocols,
  handlePostProtocol,
} from '@/api/protocol-handlers';

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleListProtocols(id);
}

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handlePostProtocol(id, request);
}
