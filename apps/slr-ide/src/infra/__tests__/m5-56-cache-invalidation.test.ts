import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { getExportCountsCacheMarker } from '@/infra/repositories/reporting-export-counts-query';

describe('M5.56 Cache Marker Completeness & Cross-Connection Invalidation', () => {
  it('detects mutations across dedupe_decisions, record_tags, reference_decisions, projects, and protocol_versions and isolates DB instances', async () => {
    const c1 = await createContainer({ dbPath: ':memory:' });
    const c2 = await createContainer({ dbPath: ':memory:' });
    const projectId = 'proj-m556';
    const ts1 = '2026-12-06T00:00:00Z';
    const ts2 = '2026-12-06T00:01:00Z';
    try {
      for (const c of [c1, c2]) {
        c.sqlite
          .prepare(`INSERT INTO projects (id, name, description, created_at, updated_at) VALUES (?, 'P', '', ?, ?)`)
          .run(projectId, ts1, ts1);
      }
      const m1 = getExportCountsCacheMarker(c1.sqlite, projectId);
      const m1Repeat = getExportCountsCacheMarker(c1.sqlite, projectId);
      const m2 = getExportCountsCacheMarker(c2.sqlite, projectId);
      expect(m1).toBeTruthy();
      expect(m1Repeat).toBe(m1);
      expect(m2).toBeTruthy();
      expect(m1).not.toBe(m2);

      c1.sqlite
        .prepare(`INSERT INTO records (id, project_id, title, title_norm, created_at, updated_at) VALUES ('r1', ?, 'A', 'a', ?, ?), ('r2', ?, 'B', 'b', ?, ?)`)
        .run(projectId, ts1, ts1, projectId, ts1, ts1);
      const afterRec = getExportCountsCacheMarker(c1.sqlite, projectId);
      expect(afterRec).not.toBe(m1);

      c1.sqlite
        .prepare(`INSERT INTO dedupe_decisions (id, project_id, record_a_id, record_b_id, action, similarity_score, actor, reason, created_at) VALUES ('dd1', ?, 'r1', 'r2', 'KEEP_BOTH', 0.95, 'HUMAN', '', ?)`)
        .run(projectId, ts2);
      const afterDedupe = getExportCountsCacheMarker(c1.sqlite, projectId);
      expect(afterDedupe).not.toBe(afterRec);

      c1.sqlite
        .prepare(`INSERT INTO record_tags (id, project_id, record_id, tag, created_at) VALUES ('rt1', ?, 'r1', 'benchmark', ?)`)
        .run(projectId, ts2);
      const afterTag = getExportCountsCacheMarker(c1.sqlite, projectId);
      expect(afterTag).not.toBe(afterDedupe);

      c1.sqlite
        .prepare(`INSERT INTO reference_decisions (id, project_id, record_id, stage, source_label, decision, exclusion_code, notes, created_at) VALUES ('rd1', ?, 'r1', 'STAGE_1', 'v1', 'INCLUDE', NULL, '', ?)`)
        .run(projectId, ts2);
      const afterRef = getExportCountsCacheMarker(c1.sqlite, projectId);
      expect(afterRef).not.toBe(afterTag);

      c1.sqlite
        .prepare(`INSERT INTO protocol_versions (id, project_id, version_number, semver, status, criteria_json, prompts_json, schemas_json, codebook_json, qa_thresholds_json, stage_settings_snapshot_json, content_sha256, created_at) VALUES ('pv1', ?, 1, '1.0.0', 'DRAFT', '[]', '{}', '{}', '{}', '{}', '{}', 'sha-a', ?)`)
        .run(projectId, ts1);
      const afterPv = getExportCountsCacheMarker(c1.sqlite, projectId);
      c1.sqlite.prepare(`UPDATE protocol_versions SET content_sha256 = 'sha-b' WHERE id = 'pv1'`).run();
      const afterPvEdit = getExportCountsCacheMarker(c1.sqlite, projectId);
      expect(afterPvEdit).not.toBe(afterPv);

      c1.sqlite.prepare(`UPDATE projects SET updated_at = ? WHERE id = ?`).run(ts2, projectId);
      expect(getExportCountsCacheMarker(c1.sqlite, projectId)).not.toBe(afterPvEdit);
    } finally {
      c1.close();
      c2.close();
    }
  });

  it('invalidates via PRAGMA data_version when a second connection mutates a file DB', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m556-marker-'));
    const dbPath = path.join(tmpDir, 'test.db');
    const c1 = await createContainer({ dbPath });
    const ext = new Database(dbPath);
    try {
      const projectId = 'proj-ext';
      const ts = '2026-12-06T00:00:00Z';
      c1.sqlite
        .prepare(`INSERT INTO projects (id, name, description, created_at, updated_at) VALUES (?, 'Ext', '', ?, ?)`)
        .run(projectId, ts, ts);
      const before = getExportCountsCacheMarker(c1.sqlite, projectId);
      expect(getExportCountsCacheMarker(c1.sqlite, projectId)).toBe(before);

      ext.prepare(`INSERT INTO records (id, project_id, title, title_norm, created_at, updated_at) VALUES ('rx1', ?, 'External', 'external', ?, ?)`).run(projectId, ts, ts);
      const after = getExportCountsCacheMarker(c1.sqlite, projectId);
      expect(after).not.toBe(before);
    } finally {
      ext.close();
      c1.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
