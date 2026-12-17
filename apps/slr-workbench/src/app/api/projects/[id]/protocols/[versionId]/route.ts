import { handlePatchProtocolVersion } from '@/api/protocol-handlers';
import { handleDeleteProtocolVersion } from '@/api/protocol-discard-handler';

export async function PATCH(
  request: Request,
  context: {
    readonly params: Promise<{
      readonly id: string;
      readonly versionId: string;
    }>;
  }
): Promise<Response> {
  const { id, versionId } = await context.params;
  return handlePatchProtocolVersion(id, versionId, request);
}

export async function DELETE(
  request: Request,
  context: {
    readonly params: Promise<{
      readonly id: string;
      readonly versionId: string;
    }>;
  }
): Promise<Response> {
  const { id, versionId } = await context.params;
  return handleDeleteProtocolVersion(id, versionId, request);
}
