import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearBundleProgressStoreForTests } from '@/api/replication-bundle-progress';
import { handleGetReplicationBundleProgress } from '@/api/reporting-bundle-progress-handler';
import {
  handleGetReplicationBundle,
  handleGetReplicationBundleZip,
} from '@/api/reporting-bundle-zip-handler';
import type { BundleProgressSnapshot } from '@/domain/reporting/bundle-progress';
import type { ReplicationManifest } from '@/domain/reporting/types';
import type { AppContainer } from '@/infra/container';
import { createContainer } from '@/infra/container';
import { seedM551bParityProject } from './helpers/m5-51b-parity-seed';

interface ProgressResponseBody {
  readonly progress: BundleProgressSnapshot | null;
  readonly manifest: ReplicationManifest | null;
  readonly error?: string;
}

describe('Replication Bundle Progress Tracking & Cancellation', () => {
  let container: AppContainer;
  const projectId = 'proj-bundle-progress';
  let pv2Id = '';

  beforeEach(async () => {
    clearBundleProgressStoreForTests();
    container = await createContainer({ dbPath: ':memory:' });
    const seeded = seedM551bParityProject(container, projectId);
    pv2Id = seeded.pv2Id;
  });

  afterEach(() => {
    clearBundleProgressStoreForTests();
    container.close();
  });

  it('tracks ZIP progress to DONE with filesCompleted, bytesCompressed, and manifest, and enforces project isolation', async () => {
    const jobId = 'zip_job_001';
    const zipRes = await handleGetReplicationBundleZip(
      projectId,
      new Request(
        `http://127.0.0.1/api/projects/${projectId}/reports/bundle/zip?protocolVersionId=${pv2Id}&jobId=${jobId}`
      ),
      container
    );
    expect(zipRes.status).toBe(200);

    const zipBytes = new Uint8Array(await zipRes.arrayBuffer());
    const entries = unzipSync(zipBytes);
    expect(entries['replication_manifest.json']).toBeDefined();

    const progRes = await handleGetReplicationBundleProgress(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/bundle/progress?jobId=${jobId}`)
    );
    expect(progRes.status).toBe(200);
    const body = (await progRes.json()) as ProgressResponseBody;
    expect(body.progress?.phase).toBe('DONE');
    expect(body.progress?.percent).toBe(100);
    expect(body.progress?.filesCompleted).toBeGreaterThanOrEqual(20);
    expect(body.progress?.bytesCompressed).toBeGreaterThan(0);
    expect(body.manifest?.files.length).toBeGreaterThanOrEqual(20);

    // Project isolation: different projectId cannot read this job
    const otherRes = await handleGetReplicationBundleProgress(
      'other-project-id',
      new Request(`http://127.0.0.1/api/projects/other-project-id/reports/bundle/progress?jobId=${jobId}`)
    );
    expect(otherRes.status).toBe(200);
    const otherBody = (await otherRes.json()) as ProgressResponseBody;
    expect(otherBody.progress).toBeNull();
    expect(otherBody.manifest).toBeNull();
  });

  it('tracks manifest-only progress to DONE and rejects invalid jobId with 400', async () => {
    const badProgRes = await handleGetReplicationBundleProgress(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/bundle/progress?jobId=bad!`)
    );
    expect(badProgRes.status).toBe(400);

    const badZipRes = await handleGetReplicationBundleZip(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/bundle/zip?jobId=x`),
      container
    );
    expect(badZipRes.status).toBe(400);

    const jobId = 'manifest_job_001';
    const manRes = await handleGetReplicationBundle(
      projectId,
      new Request(
        `http://127.0.0.1/api/projects/${projectId}/reports/bundle?manifestOnly=1&protocolVersionId=${pv2Id}&jobId=${jobId}`
      ),
      container
    );
    expect(manRes.status).toBe(200);
    const manBody = (await manRes.json()) as { manifest: ReplicationManifest };
    expect(manBody.manifest.files.length).toBeGreaterThanOrEqual(20);

    const progRes = await handleGetReplicationBundleProgress(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/bundle/progress?jobId=${jobId}`)
    );
    const progBody = (await progRes.json()) as ProgressResponseBody;
    expect(progBody.progress?.phase).toBe('DONE');
    expect(progBody.progress?.percent).toBe(100);
    expect(progBody.manifest?.files.length).toBe(manBody.manifest.files.length);
  });

  it('aborts ZIP and manifest builds via AbortSignal and records CANCELLED', async () => {
    const zipJobId = 'zip_abort_001';
    const zipAc = new AbortController();
    const zipRes = await handleGetReplicationBundleZip(
      projectId,
      new Request(
        `http://127.0.0.1/api/projects/${projectId}/reports/bundle/zip?protocolVersionId=${pv2Id}&jobId=${zipJobId}`,
        { signal: zipAc.signal }
      ),
      container
    );
    zipAc.abort();
    await expect(zipRes.arrayBuffer()).rejects.toThrow();

    const zipProgRes = await handleGetReplicationBundleProgress(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/bundle/progress?jobId=${zipJobId}`)
    );
    const zipProgBody = (await zipProgRes.json()) as ProgressResponseBody;
    expect(zipProgBody.progress?.phase).toBe('CANCELLED');

    const manJobId = 'man_abort_001';
    const manAc = new AbortController();
    manAc.abort();
    const manRes = await handleGetReplicationBundle(
      projectId,
      new Request(
        `http://127.0.0.1/api/projects/${projectId}/reports/bundle?manifestOnly=1&protocolVersionId=${pv2Id}&jobId=${manJobId}`,
        { signal: manAc.signal }
      ),
      container
    );
    expect(manRes.status).toBe(400);
    const manProgRes = await handleGetReplicationBundleProgress(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/bundle/progress?jobId=${manJobId}`)
    );
    const manProgBody = (await manProgRes.json()) as ProgressResponseBody;
    expect(manProgBody.progress?.phase).toBe('CANCELLED');
  });

  it('records ERROR in progress store on mid-stream security leak while rejecting the stream', async () => {
    const now = '2026-12-01T09:00:00.000Z';
    container.appSettings.set('unpaywall_config', { enabled: true, contactEmail: 'leak-check@example.edu' }, now);
    container.sqlite
      .prepare(`UPDATE records SET title = 'Leaked leak-check@example.edu' WHERE id = 'db-1'`)
      .run();

    const jobId = 'zip_leak_001';
    const res = await handleGetReplicationBundleZip(
      projectId,
      new Request(
        `http://127.0.0.1/api/projects/${projectId}/reports/bundle/zip?protocolVersionId=${pv2Id}&jobId=${jobId}`
      ),
      container
    );
    await expect(res.arrayBuffer()).rejects.toThrow(/researcher email/);

    const progRes = await handleGetReplicationBundleProgress(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/bundle/progress?jobId=${jobId}`)
    );
    const progBody = (await progRes.json()) as ProgressResponseBody;
    expect(progBody.progress?.phase).toBe('ERROR');
    expect(progBody.progress?.error).toMatch(/researcher email/);
  });
});
