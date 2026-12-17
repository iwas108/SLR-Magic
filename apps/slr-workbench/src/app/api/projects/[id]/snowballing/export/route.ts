import { handleExportSnowball } from '@/api/snowball-handlers';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleExportSnowball(id, request);
}
