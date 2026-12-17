import { handleImportArchiveV2 } from '@/api/v2-archive-handlers';

export async function POST(request: Request): Promise<Response> {
  return handleImportArchiveV2(request);
}
