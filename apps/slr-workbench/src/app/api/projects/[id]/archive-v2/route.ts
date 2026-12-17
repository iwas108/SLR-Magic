import { handleExportArchiveV2, handleImportArchiveV2 } from '@/api/v2-archive-handlers';

export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleExportArchiveV2(request, id);
}

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleImportArchiveV2(request, id);
}
