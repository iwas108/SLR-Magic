import { execFileSync } from 'node:child_process';
import nodeCrypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleGetReplicationBundleZip } from '@/api/reporting-bundle-zip-handler';
import { handleGetReplicationBundle } from '@/api/reporting-handlers';
import type { ReplicationManifest } from '@/domain/reporting/types';
import type { AppContainer } from '@/infra/container';
import { createContainer } from '@/infra/container';
import { buildReplicationBundleArchive } from '../use-cases/replication-bundle-builder';
import { seedM551bParityProject } from './helpers/m5-51b-parity-seed';

describe('M5.51c Streamed ZIP Replication Bundle, Security & Cross-Tool Compatibility', () => {
  let container: AppContainer;
  const projectId = 'proj-m5-51c-zip';
  let pv2Id = '';
  let tmpDir = '';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m551c-zip-'));
    const seeded = seedM551bParityProject(container, projectId);
    pv2Id = seeded.pv2Id;
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('streams a valid ZIP with README, extended manifest, SHA-256 parity, and passes Python zipfile, 7-Zip (if installed), and OS archive extractor', async () => {
    const manifestRes = await handleGetReplicationBundle(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/bundle?manifestOnly=1&protocolVersionId=${pv2Id}`),
      container
    );
    expect(manifestRes.status).toBe(200);
    const manifestBody = (await manifestRes.json()) as { manifest: ReplicationManifest; bundleFiles?: unknown };
    expect(manifestBody.bundleFiles).toBeUndefined();
    expect(manifestBody.manifest.archiveFormat).toBe('zip');

    const zipRes = await handleGetReplicationBundleZip(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/bundle/zip?protocolVersionId=${pv2Id}`),
      container
    );
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers.get('Content-Type')).toBe('application/zip');
    expect(zipRes.headers.get('Content-Disposition')).toMatch(/slr_replication_bundle_\d{4}-\d{2}-\d{2}\.zip/);

    const zipBytes = new Uint8Array(await zipRes.arrayBuffer());
    const entries = unzipSync(zipBytes);
    const entryNames = Object.keys(entries);

    expect(entryNames).toContain('README.md');
    expect(entryNames).toContain('replication_manifest.json');
    expect(entryNames).toContain('stage1_decisions.csv');
    expect(entryNames).toContain('stage2_decisions.csv');
    expect(entryNames).toContain('quality_appraisal.csv');
    expect(entryNames).toContain('evidence_quotes.csv');
    expect(entryNames).toContain('protocol/codebook_v2.3.0.json');
    expect(entryNames).not.toContain('codebook_v1.json');
    expect(entryNames.some((n) => n.includes('verification_'))).toBe(false);

    const manifest = JSON.parse(new TextDecoder().decode(entries['replication_manifest.json'])) as ReplicationManifest;
    expect(manifest.archiveFormat).toBe('zip');
    expect(manifest.stageProtocolVersions?.stage4).toBeDefined();
    expect(manifest.blindLock?.active).toBe(false);

    for (const mf of manifest.files) {
      const bytes = entries[mf.path];
      expect(bytes, `missing file ${mf.path} in ZIP`).toBeDefined();
      expect(bytes!.byteLength).toBe(mf.sizeBytes);
      const digest = nodeCrypto.createHash('sha256').update(bytes!).digest('hex');
      expect(digest, `SHA-256 mismatch for ${mf.path}`).toBe(mf.sha256);
    }

    // Cross-tool verification (Adjustment B)
    const zipPath = path.join(tmpDir, 'bundle.zip');
    fs.writeFileSync(zipPath, zipBytes);

    const pyBin = process.platform === 'win32' ? 'python' : 'python3';
    const pyOut = execFileSync(
      pyBin,
      ['-c', 'import zipfile, sys; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(len(z.namelist()))', zipPath],
      { encoding: 'utf8' }
    ).trim();
    expect(Number(pyOut)).toBe(entryNames.length);

    const extractDir = path.join(tmpDir, 'os-extract');
    if (process.platform === 'win32') {
      const sevenZip = 'C:\\Program Files\\7-Zip\\7z.exe';
      if (fs.existsSync(sevenZip)) {
        const szOut = execFileSync(sevenZip, ['t', zipPath], { encoding: 'utf8' });
        expect(szOut).toContain('Everything is Ok');
      }

      execFileSync(
        'powershell',
        ['-NoProfile', '-Command', `Expand-Archive -Path '${zipPath}' -DestinationPath '${extractDir}' -Force`],
        { encoding: 'utf8' }
      );
    } else {
      fs.mkdirSync(extractDir, { recursive: true });
      try {
        execFileSync('unzip', ['-o', '-q', zipPath, '-d', extractDir], { encoding: 'utf8' });
      } catch {
        execFileSync(pyBin, ['-m', 'zipfile', '-e', zipPath, extractDir], { encoding: 'utf8' });
      }
    }
    expect(fs.existsSync(path.join(extractDir, 'README.md'))).toBe(true);
    expect(fs.existsSync(path.join(extractDir, 'replication_manifest.json'))).toBe(true);
  });

  it('enforces D38 blind lock and rejects researcher email leakage in both archive builder and streamed ZIP', async () => {
    const now = '2026-12-01T09:00:00.000Z';
    container.sqlite.prepare(`DELETE FROM sample_members WHERE sample_id = 'd38-active-1'`).run();
    container.sqlite.prepare(`DELETE FROM samples WHERE id = 'd38-active-1'`).run();
    container.sqlite
      .prepare(`INSERT INTO samples (id, project_id, sample_type, stage, seed, target_size, population_size, pool_scope, created_at) VALUES ('samp-lock', ?, 'STAGE4_INDEPENDENT_CORE', 'STAGE_4', 'lock', 1, 1, 'OTHER_METHODS_ONLY', ?)`)
      .run(projectId, now);
    container.sqlite
      .prepare(`INSERT INTO sample_members (id, project_id, sample_id, record_id, sample_order, created_at) VALUES ('sm-lock', ?, 'samp-lock', 'db-1', 1, ?)`)
      .run(projectId, now);

    const lockedZipRes = await handleGetReplicationBundleZip(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/bundle/zip?protocolVersionId=${pv2Id}`),
      container
    );
    expect(lockedZipRes.headers.get('X-SLR-Blind-Locked-Excluded')).toBeTruthy();
    const lockedEntries = unzipSync(new Uint8Array(await lockedZipRes.arrayBuffer()));
    const readme = new TextDecoder().decode(lockedEntries['README.md']);
    expect(readme).toContain('Blind lock is **ACTIVE**');

    // Leak researcher email into a record title and store email in appSettings
    container.appSettings.set('unpaywall_config', { enabled: true, contactEmail: 'secret-researcher@example.edu' }, now);
    container.sqlite
      .prepare(`UPDATE records SET title = 'Paper by secret-researcher@example.edu' WHERE id = 'db-1'`)
      .run();

    await expect(buildReplicationBundleArchive(container, projectId, pv2Id)).rejects.toThrow(/researcher email/);

    const leakRes = await handleGetReplicationBundleZip(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/bundle/zip?protocolVersionId=${pv2Id}`),
      container
    );
    await expect(leakRes.arrayBuffer()).rejects.toThrow(/researcher email/);
  });
});
