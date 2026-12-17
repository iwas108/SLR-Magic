import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDatabaseHandle } from '../db/connection';
import { runMigrationsWithAutoBackup } from '../db/migrate';
import { getIdeRoot } from '../paths/workspace-paths';

describe('Invariant 11: Clean v2.0 baseline migration & additive migration safety', () => {
  it('bootstraps a clean v2.0 database with FK cascades and new HITL/amendment tables', async () => {
    const handle = createDatabaseHandle(':memory:');
    try {
      const migrationsFolder = path.join(getIdeRoot(), 'drizzle');
      await runMigrationsWithAutoBackup(handle, {
        migrationsFolder,
        backupDir: os.tmpdir(),
      });

      const tables = (
        handle.sqlite
          .prepare("SELECT name FROM sqlite_master WHERE type='table'")
          .all() as Array<{ name: string }>
      ).map((r) => r.name);

      expect(tables).toContain('projects');
      expect(tables).toContain('protocol_versions');
      expect(tables).toContain('protocol_amendments');
      expect(tables).toContain('llm_proposals');
      expect(tables).toContain('hitl_decisions');
      expect(tables).toContain('model_consistency_runs');

      handle.sqlite
        .prepare(
          "INSERT INTO projects (id, name, domain_context, created_at, updated_at) VALUES ('p1', 'Test SLR', 'edge-dt', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')"
        )
        .run();
      handle.sqlite
        .prepare(
          "INSERT INTO protocol_versions (id, project_id, version_number, semver, status, criteria_json, prompts_json, schemas_json, codebook_json, qa_thresholds_json, content_sha256, created_at) VALUES ('pv1', 'p1', 1, '1.0.0', 'DRAFT', '{}', '{}', '{}', '{}', '{}', 'abc', '2026-01-01T00:00:00Z')"
        )
        .run();
      handle.sqlite
        .prepare(
          "INSERT INTO llm_proposals (id, project_id, paper_id, protocol_version_id, stage, model_profile_id, run_group_id, created_at) VALUES ('pr1', 'p1', 'paper1', 'pv1', 1, 'ollama:qwen', 'rg1', '2026-01-01T00:00:00Z')"
        )
        .run();

      handle.sqlite.prepare("DELETE FROM projects WHERE id = 'p1'").run();
      const remainingProposals = handle.sqlite
        .prepare('SELECT COUNT(*) as c FROM llm_proposals')
        .get() as { c: number };
      expect(remainingProposals.c).toBe(0);
    } finally {
      handle.sqlite.close();
    }
  });

  it('preserves existing data across additive schema migrations without destructive rewrites', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-mig-v2-'));
    try {
      const migrationsDir = path.join(tmpDir, 'drizzle');
      fs.cpSync(path.join(getIdeRoot(), 'drizzle'), migrationsDir, { recursive: true });

      const dbPath = path.join(tmpDir, 'test.db');
      const handle = createDatabaseHandle(dbPath);
      try {
        await runMigrationsWithAutoBackup(handle, {
          migrationsFolder: migrationsDir,
          backupDir: path.join(tmpDir, 'backups'),
        });

        handle.sqlite
          .prepare(
            "INSERT INTO projects (id, name, domain_context, created_at, updated_at) VALUES ('p-keep', 'Keep Project', 'biomed', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')"
          )
          .run();

        const journalPath = path.join(migrationsDir, 'meta', '_journal.json');
        const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as {
          entries: Array<{ idx: number; version: string; when: number; tag: string; breakpoints: boolean }>;
        };
        const nextIdx = journal.entries.length;
        const tag = '0001_test_additive_note';
        fs.writeFileSync(
          path.join(migrationsDir, `${tag}.sql`),
          "ALTER TABLE projects ADD COLUMN test_note TEXT NOT NULL DEFAULT '';\n",
          'utf8'
        );
        journal.entries.push({
          idx: nextIdx,
          version: '6',
          when: Date.now(),
          tag,
          breakpoints: true,
        });
        fs.writeFileSync(journalPath, JSON.stringify(journal, null, 2), 'utf8');

        await runMigrationsWithAutoBackup(handle, {
          migrationsFolder: migrationsDir,
          backupDir: path.join(tmpDir, 'backups'),
        });

        const row = handle.sqlite
          .prepare("SELECT id, domain_context, test_note FROM projects WHERE id = 'p-keep'")
          .get() as { id: string; domain_context: string; test_note: string } | undefined;
        expect(row).toEqual({
          id: 'p-keep',
          domain_context: 'biomed',
          test_note: '',
        });
      } finally {
        handle.sqlite.close();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
