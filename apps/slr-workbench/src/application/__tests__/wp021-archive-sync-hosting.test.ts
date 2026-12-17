import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import {
  exportSlrArchiveV2,
  exportSlrViewerSnapshotV2,
  importSlrArchiveV2,
} from '../use-cases/archive-v2-use-cases';
import {
  configureProjectHosting,
  runProjectRcloneSync,
} from '../use-cases/hosting-and-sync-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';

describe('WP-021: Hosting Toggle, Opt-in Rclone Sync & .slr-archive/.slr-viewer v2.0', () => {
  it('configures per-project hosting mode, enforces LAN acknowledgment, and handles missing project', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const missing = configureProjectHosting(container, {
        projectId: '01J00000000000000000000000',
        mode: 'loopback',
        port: 3001,
        lanWarningAcknowledged: false,
      });
      expect(missing.ok).toBe(false);

      const proj = createProject(container, { name: 'Hosting Test' });
      if (!proj.ok) throw new Error('Project creation failed');

      const denied = configureProjectHosting(container, {
        projectId: proj.value.id,
        mode: 'lan',
        port: 3001,
        lanWarningAcknowledged: false,
      });
      expect(denied.ok).toBe(false);

      const lanOk = configureProjectHosting(container, {
        projectId: proj.value.id,
        mode: 'lan',
        port: 3001,
        lanWarningAcknowledged: true,
      });
      expect(lanOk.ok).toBe(true);
      if (lanOk.ok) {
        expect(lanOk.value).toEqual({ host: '0.0.0.0', port: 3001, mode: 'lan' });
      }
      expect(container.projects.findById(proj.value.id)?.hostingMode).toBe('lan');
    } finally {
      await container.close();
    }
  });

  it('runs opt-in verbatim rclone sync via injected executor and propagates errors', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const missing = await runProjectRcloneSync(container, {
        projectId: '01J00000000000000000000000',
        localSourceDir: '/data/exports',
        config: {
          enabled: true,
          remoteName: 'gdrive',
          remotePath: 'slr',
          mode: 'COPY_VERBATIM',
        },
      });
      expect(missing.ok).toBe(false);

      const proj = createProject(container, { name: 'Rclone Test' });
      if (!proj.ok) throw new Error('Project creation failed');

      const disabled = await runProjectRcloneSync(container, {
        projectId: proj.value.id,
        localSourceDir: '/data/exports',
        config: {
          enabled: false,
          remoteName: 'gdrive',
          remotePath: 'slr',
          mode: 'COPY_VERBATIM',
        },
      });
      expect(disabled.ok).toBe(false);

      let capturedArgs: string[] = [];
      const synced = await runProjectRcloneSync(
        {
          ...container,
          rcloneExec: async (args) => {
            capturedArgs = args;
            return { ok: true, exitCode: 0, stdout: 'ok', stderr: '', commandArgs: args };
          },
        },
        {
          projectId: proj.value.id,
          localSourceDir: '/data/exports',
          config: {
            enabled: true,
            remoteName: 'gdrive',
            remotePath: 'slr/v2',
            mode: 'COPY_VERBATIM',
          },
        },
      );
      expect(synced.ok).toBe(true);
      expect(capturedArgs).toEqual(['copy', '/data/exports', 'gdrive:slr/v2', '--checksum', '--verbose']);

      const failed = await runProjectRcloneSync(
        {
          ...container,
          rcloneExec: async (args) => ({
            ok: false,
            exitCode: 3,
            stdout: '',
            stderr: 'remote unreachable',
            commandArgs: args,
          }),
        },
        {
          projectId: proj.value.id,
          localSourceDir: '/data/exports',
          config: {
            enabled: true,
            remoteName: 'gdrive',
            remotePath: 'slr/v2',
            mode: 'COPY_VERBATIM',
          },
        },
      );
      expect(failed.ok).toBe(false);
      if (!failed.ok) {
        expect(failed.code).toBe('CONFLICT');
      }
    } finally {
      await container.close();
    }
  });

  it('exports/imports .slr-archive v2.0 with persisted entities and exports .slr-viewer v2.0 snapshot', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const missingExport = exportSlrArchiveV2(container, '01J00000000000000000000000');
      expect(missingExport.ok).toBe(false);

      const proj = createProject(container, { name: 'Archive v2 Test' });
      if (!proj.ok) throw new Error('Project creation failed');
      const seed = seedProtocolFromDocs(container, proj.value.id);
      if (!seed.ok) throw new Error('Seed failed');
      const frozen = freezeProtocol(container, proj.value.id, seed.value.id);
      if (!frozen.ok) throw new Error('Freeze failed');

      const rec = createManualRecord(container, proj.value.id, {
        title: 'Edge TinyML Paper',
        authors: 'Alice; Bob',
        year: '2025',
        doi: '10.1000/tinyml',
        abstract: 'TinyML on MCU',
      });
      if (!rec.ok) throw new Error('Record creation failed');

      const archiveRes = exportSlrArchiveV2(container, proj.value.id);
      expect(archiveRes.ok).toBe(true);
      if (!archiveRes.ok) throw new Error(archiveRes.error);
      expect(archiveRes.value.schemaVersion).toBe('2.0.0');
      expect(archiveRes.value.format).toBe('slr-archive');
      expect(archiveRes.value.records.length).toBe(1);

      const imported = importSlrArchiveV2(container, archiveRes.value);
      if (!imported.ok) throw new Error(`importSlrArchiveV2 failed (${imported.code}): ${imported.error}`);
      expect(imported.ok).toBe(true);
      if (imported.ok) {
        expect(imported.value.importedRecords).toBe(1);
        expect(imported.value.importedProtocols).toBe(1);
        expect(imported.value.projectId).not.toBe(proj.value.id);
        expect(container.protocols.listByProject(imported.value.projectId)).toHaveLength(1);
        expect(container.identification.listRecords(imported.value.projectId)).toHaveLength(1);
      }

      const invalidImport = importSlrArchiveV2(container, { schemaVersion: '1.0.0' });
      expect(invalidImport.ok).toBe(false);

      const snapshotRes = exportSlrViewerSnapshotV2(container, {
        projectId: proj.value.id,
        protocolVersionId: seed.value.id,
        stage: 2,
      });
      expect(snapshotRes.ok).toBe(true);
      if (snapshotRes.ok) {
        expect(snapshotRes.value.schemaVersion).toBe('2.0.0');
        expect(snapshotRes.value.format).toBe('slr-viewer');
      }
    } finally {
      await container.close();
    }
  });
});
