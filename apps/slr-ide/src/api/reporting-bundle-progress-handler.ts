import { bundleJobIdSchema, getBundleProgress } from './replication-bundle-progress';

export async function handleGetReplicationBundleProgress(
  projectId: string,
  request: Request
): Promise<Response> {
  const url = new URL(request.url, 'http://127.0.0.1');
  const rawJobId = url.searchParams.get('jobId');
  const parsed = bundleJobIdSchema.safeParse(rawJobId);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid or missing jobId query parameter.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const record = getBundleProgress(projectId, parsed.data);
  return Response.json(
    {
      progress: record ? record.snapshot : null,
      manifest: record ? record.manifest : null,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
