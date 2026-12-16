import {
  handleGetIdentificationOverview,
  handlePostIdentificationAction,
} from '@/api/identification-handlers';

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleGetIdentificationOverview(id);
}

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handlePostIdentificationAction(id, request);
}
