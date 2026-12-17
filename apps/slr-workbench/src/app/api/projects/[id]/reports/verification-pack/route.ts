import { handleExportVerificationPack } from '@/api/reporting-handlers';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleExportVerificationPack(id, request);
}
