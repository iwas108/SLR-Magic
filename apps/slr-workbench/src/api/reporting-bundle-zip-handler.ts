import { BundleAbortedError } from '@/application/use-cases/replication-bundle-progress-utils';
import { createReplicationBundleZipStream } from '@/application/use-cases/replication-bundle-zip';
import { getReplicationBundle } from '@/application/use-cases/reporting-use-cases';
import { getDefaultContainer, type AppContainer } from '@/infra/container';
import {
  applyBundleProgressEvent,
  bundleJobIdSchema,
  cancelBundleProgress,
  failBundleProgress,
  initBundleProgress,
  setBundleProgressManifest,
} from './replication-bundle-progress';

function parseOptionalJobId(
  url: URL | null
): { readonly ok: true; readonly jobId?: string } | { readonly ok: false; readonly response: Response } {
  const raw = url?.searchParams.get('jobId');
  if (raw === null || raw === undefined) return { ok: true };
  const parsed = bundleJobIdSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: Response.json({ error: 'Invalid jobId query parameter.' }, { status: 400 }),
    };
  }
  return { ok: true, jobId: parsed.data };
}

export async function handleGetReplicationBundleZip(
  projectId: string,
  request?: Request,
  containerOverride?: AppContainer,
  researcherEmailOverride?: string
): Promise<Response> {
  const url = request ? new URL(request.url, 'http://127.0.0.1') : null;
  const jobIdRes = parseOptionalJobId(url);
  if (!jobIdRes.ok) return jobIdRes.response;

  const jobId = jobIdRes.jobId;
  if (jobId) {
    initBundleProgress({ jobId, projectId, kind: 'zip' });
  }

  const protocolVersionId = url?.searchParams.get('protocolVersionId') ?? undefined;
  const container = containerOverride ?? (await getDefaultContainer());
  const res = await createReplicationBundleZipStream(container, projectId, {
    protocolVersionId,
    researcherEmailOverride,
    signal: request?.signal,
    onProgress: jobId ? (event) => applyBundleProgressEvent(jobId, event) : undefined,
    onManifestReady: jobId ? (manifest) => setBundleProgressManifest(jobId, manifest) : undefined,
  });
  if (!res.ok) {
    if (jobId) failBundleProgress(jobId, res.error);
    const status = res.code === 'NOT_FOUND' ? 404 : 400;
    return Response.json({ error: res.error }, { status });
  }

  return new Response(res.value.stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${res.value.fileName}"`,
      'Cache-Control': 'no-store',
      ...(res.value.blindLockedCount > 0
        ? { 'X-SLR-Blind-Locked-Excluded': String(res.value.blindLockedCount) }
        : {}),
    },
  });
}

export async function handleGetReplicationBundle(
  projectId: string,
  request?: Request,
  containerOverride?: AppContainer
): Promise<Response> {
  const url = request ? new URL(request.url, 'http://127.0.0.1') : null;
  if (url?.searchParams.get('format') === 'zip') {
    return handleGetReplicationBundleZip(projectId, request, containerOverride);
  }

  const jobIdRes = parseOptionalJobId(url);
  if (!jobIdRes.ok) return jobIdRes.response;

  const jobId = jobIdRes.jobId;
  if (jobId) {
    initBundleProgress({ jobId, projectId, kind: 'manifest' });
  }

  const protocolVersionId = url?.searchParams.get('protocolVersionId') ?? undefined;
  const manifestOnly = url?.searchParams.get('manifestOnly') === '1';
  const container = containerOverride ?? (await getDefaultContainer());

  try {
    const res = await getReplicationBundle(container, projectId, protocolVersionId, {
      signal: request?.signal,
      onProgress: jobId ? (event) => applyBundleProgressEvent(jobId, event) : undefined,
    });
    if (!res.ok) {
      if (jobId) failBundleProgress(jobId, res.error);
      const status = res.code === 'NOT_FOUND' ? 404 : 400;
      return Response.json({ error: res.error }, { status });
    }
    if (jobId) setBundleProgressManifest(jobId, res.value.manifest);
    return Response.json(manifestOnly ? { manifest: res.value.manifest } : res.value);
  } catch (e) {
    if (e instanceof BundleAbortedError || request?.signal?.aborted) {
      if (jobId) cancelBundleProgress(jobId);
      return Response.json({ error: 'Manifest generation cancelled.', cancelled: true }, { status: 400 });
    }
    if (jobId) failBundleProgress(jobId, e instanceof Error ? e.message : String(e));
    throw e;
  }
}
