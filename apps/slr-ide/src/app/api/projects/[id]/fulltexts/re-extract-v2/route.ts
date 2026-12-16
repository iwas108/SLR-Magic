import { getDefaultContainer } from '@/infra/container';
import {
  previewReextractFullTextsV2,
} from '@/application/use-cases/fulltext-reextract-use-cases';
import { enqueueOrRunViaWorker } from '@/api/worker-request-bridge';

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id: projectId } = await context.params;
  const container = await getDefaultContainer();
  const res = await previewReextractFullTextsV2(container, projectId);
  if (!res.ok) {
    return Response.json({ error: res.error }, { status: 400 });
  }
  return Response.json({ preview: res.value });
}

export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id: projectId } = await context.params;
  const body = (await request.json().catch(() => null)) as {
    readonly offset?: number;
    readonly limit?: number;
    readonly async?: boolean;
  } | null;
  const container = await getDefaultContainer();
  return enqueueOrRunViaWorker(container, {
    projectId,
    kind: 'RETRIEVAL_REEXTRACT_V2',
    payload: {
      offset: body?.offset,
      limit: body?.limit,
    },
    isAsync: body?.async,
  });
}
