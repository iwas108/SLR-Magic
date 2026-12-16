import { describe, expect, it } from 'vitest';
import { createDatabaseHandle } from '@/infra/db/connection';
import { runMigrationsWithAutoBackup } from '@/infra/db/migrate';
import { SqliteProtocolRepository } from '@/infra/repositories/protocol-repository';

describe('Migration 0024 stage inheritance', () => {
  it('applies migration 0024 and adds inheritance columns to protocol_versions and runs', async () => {
    const handle = createDatabaseHandle(':memory:');
    try {
      await runMigrationsWithAutoBackup(handle);

      // 1. Column presence check on protocol_versions
      const pvCols = handle.sqlite
        .prepare('PRAGMA table_info(protocol_versions)')
        .all() as Array<{ name: string; type: string }>;
      const pvColNames = new Set(pvCols.map((c) => c.name));
      expect(pvColNames.has('stage_fingerprints_json')).toBe(true);
      expect(pvColNames.has('stage_inheritance_json')).toBe(true);

      // 2. Column presence check on runs
      const runCols = handle.sqlite
        .prepare('PRAGMA table_info(runs)')
        .all() as Array<{ name: string; type: string }>;
      const runColNames = new Set(runCols.map((c) => c.name));
      expect(runColNames.has('sample_id')).toBe(true);
      expect(runColNames.has('source_run_id')).toBe(true);

      // 3. Test insertion and retrieval with ProtocolRepository
      const now = new Date().toISOString();
      handle.sqlite
        .prepare(
          'INSERT INTO projects (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run('p1', 'Lineage Project', 'Testing 0024', now, now);

      handle.sqlite
        .prepare(
          `INSERT INTO protocol_versions (
            id, project_id, version_number, semver, status, change_note,
            parent_version_id, criteria_json, prompts_json, schemas_json,
            stage_settings_snapshot_json, codebook_json, qa_thresholds_json, content_sha256,
            frozen_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          'pv_110', 'p1', 2, '1.1.0', 'FROZEN', 'Legacy pilot protocol',
          'pv_100', '[]',
          JSON.stringify({
            stage1: { systemPrompt: 'S1 sys', userPrompt: 'S1 user' },
            stage2: { systemPrompt: 'S2 sys', userPrompt: 'S2 user' },
            stage3: { systemPrompt: 'S3 sys', userPrompt: 'S3 user' },
            stage4: { systemPrompt: 'S4 sys', userPrompt: 'S4 user' },
          }),
          JSON.stringify({
            stage1: { type: 'object' },
            stage2: { type: 'object' },
            stage3: { type: 'object' },
            stage4: { type: 'object' },
          }),
          JSON.stringify({
            stage1: { modelId: 'flash', serviceTier: 'default', thinkingLevel: 'low', maxOutputTokens: 2048, temperature: 1 },
            stages24: { modelId: 'pro', serviceTier: 'default', thinkingLevel: 'high', maxOutputTokens: 8192, temperature: 1 },
          }),
          JSON.stringify({
            codebook_version: '1.0.0', content_sha256: 'cb', schema_version: '1.0.0', generated_at: now, categories: []
          }),
          '{}', 'sha_110',
          now, now
        );

      const repo = new SqliteProtocolRepository(handle.db);
      const loaded = repo.findById('p1', 'pv_110');
      expect(loaded).not.toBeNull();

      // Reviewer Mandate 1: v1.1.0 must have NO parent and every stage must be 'own'
      expect(loaded?.parentVersionId).toBeNull();
      expect(loaded?.stageInheritance).toBeDefined();
      expect(loaded?.stageInheritance?.STAGE_1.status).toBe('own');
      expect(loaded?.stageInheritance?.STAGE_2.status).toBe('own');
      expect(loaded?.stageInheritance?.STAGE_1.sourceVersionId).toBe('pv_110');
      expect(loaded?.stageInheritance?.STAGE_2.sourceVersionId).toBe('pv_110');
      expect(loaded?.stageFingerprints).toBeDefined();
    } finally {
      handle.sqlite.close();
    }
  });
});
