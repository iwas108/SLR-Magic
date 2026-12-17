import { handleExportViewerSnapshotV2 } from '@/api/v2-archive-handlers';

export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleExportViewerSnapshotV2(request, id);
}
