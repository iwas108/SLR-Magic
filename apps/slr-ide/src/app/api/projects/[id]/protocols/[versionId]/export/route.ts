import { handleExportProtocol } from '@/api/protocol-handlers';

export async function GET(
  request: Request,
  context: {
    readonly params: Promise<{
      readonly id: string;
      readonly versionId: string;
    }>;
  }
): Promise<Response> {
  const { id, versionId } = await context.params;
  return handleExportProtocol(id, versionId, request);
}
