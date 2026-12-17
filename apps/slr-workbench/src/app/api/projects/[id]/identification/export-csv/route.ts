import { handleExportSearchLogCsv } from '@/api/identification-handlers';

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleExportSearchLogCsv(id);
}
