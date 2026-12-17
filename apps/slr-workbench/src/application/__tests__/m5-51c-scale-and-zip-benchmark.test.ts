import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleGetReplicationBundleZip } from '@/api/reporting-bundle-zip-handler';
import type { ReplicationManifest } from '@/domain/reporting/types';
import type { AppContainer } from '@/infra/container';
import { createContainer } from '@/infra/container';
import { clearReportExportCountsCache, getReportExportCounts } from '../use-cases/reporting-export-counts-use-case';
import { seedScale10kProject } from './helpers/m5-51c-scale-seed';

describe('M5.51c Scale Benchmark (~10k records / ~45.8k quotes)', () => {
  let container: AppContainer;
  const projectId = 'proj-m5-51c-scale-10k';
  let pvId = '';

  beforeEach(async () => {
    clearReportExportCountsCache();
    container = await createContainer({ dbPath: ':memory:' });
    pvId = seedScale10kProject(container, projectId).pvId;
  });

  afterEach(() => {
    clearReportExportCountsCache();
    container.close();
  });

  it('computes export-counts under 3s cold and under 50ms warm, and streams ~45.8k-quote ZIP cleanly', { timeout: 60000 }, async () => {
    const tCold0 = performance.now();
    const coldRes = getReportExportCounts(container, projectId, pvId);
    const coldMs = performance.now() - tCold0;
    expect(coldRes.ok).toBe(true);
    if (!coldRes.ok) return;
    expect(coldRes.value.items.evidence_quotes?.count).toBe(45857);
    expect(coldRes.value.items.screening_decisions?.count).toBe(10000);
    expect(coldRes.value.items.deduplication_log?.count).toBe(3125);
    expect(coldMs).toBeLessThan(3000);

    const tWarm0 = performance.now();
    const warmRes = getReportExportCounts(container, projectId, pvId);
    const warmMs = performance.now() - tWarm0;
    expect(warmRes.ok).toBe(true);
    expect(warmMs).toBeLessThan(50);

    const tZip0 = performance.now();
    const zipRes = await handleGetReplicationBundleZip(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/bundle/zip?protocolVersionId=${pvId}`),
      container
    );
    expect(zipRes.status).toBe(200);
    const zipBytes = new Uint8Array(await zipRes.arrayBuffer());
    const zipMs = performance.now() - tZip0;

    const entries = unzipSync(zipBytes);
    const manifest = JSON.parse(new TextDecoder().decode(entries['replication_manifest.json'])) as ReplicationManifest;
    expect(manifest.files.length).toBeGreaterThanOrEqual(25);
    expect(zipBytes.byteLength).toBeGreaterThan(100_000);
    expect(zipMs).toBeLessThan(60000);
    console.log(
      `[M5.51c Scale 10k] export-counts cold=${coldMs.toFixed(1)}ms warm=${warmMs.toFixed(3)}ms | ZIP size=${(zipBytes.byteLength / 1024).toFixed(1)}KB (${zipBytes.byteLength}B) files=${Object.keys(entries).length} build=${zipMs.toFixed(1)}ms`
    );
  });
});
