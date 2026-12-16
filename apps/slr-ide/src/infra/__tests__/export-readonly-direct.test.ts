import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { createReadOnlyExportContainer } from '@/infra/export-readonly-container';
import { assertSafeExportOutputPath, parseDirectExportArgs, runDirectExport } from '../../../scripts/export-direct';
import { seedM551bParityProject } from '../../application/__tests__/helpers/m5-51b-parity-seed';

function loadRepoFile(relPath: string): string {
  const direct = path.resolve(process.cwd(), relPath);
  const full = fs.existsSync(direct) ? direct : path.resolve(process.cwd(), '..', relPath);
  return fs.readFileSync(full, 'utf8');
}

describe('Direct-DB read-only export container & CLI', () => {
  it('opens SQLite in strict read-only mode and refuses writes', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-ro-export-'));
    const dbPath = path.join(tempDir, 'test.db');
    const c = await createContainer({ dbPath, backupDir: path.join(tempDir, 'backups') });
    const projectId = 'proj_ro';
    const { pv2Id } = seedM551bParityProject(c, projectId);
    const codebook230 = loadRepoFile('docs/codebook_v2_draft.json');
    c.dbHandle.sqlite
      .prepare(`UPDATE protocol_versions SET codebook_json = ? WHERE id = ?`)
      .run(codebook230, pv2Id);
    c.close();

    const ro = createReadOnlyExportContainer(dbPath);
    try {
      expect(ro.sqlite.readonly).toBe(true);
      expect(ro.sqlite.pragma('query_only', { simple: true })).toBe(1);
      expect(() => ro.sqlite.exec('CREATE TABLE should_fail (id TEXT)')).toThrow();
      expect(ro.projects.listAll().map((p) => p.id)).toEqual([projectId]);
    } finally {
      ro.close();
    }

    const zipOut = path.join(tempDir, 'out', 'bundle.zip');
    const htmlOut = path.join(tempDir, 'out', 'explorer.html');
    const bundleRes = await runDirectExport({
      mode: 'bundle',
      dbPath,
      projectId,
      protocolVersionId: pv2Id,
      outPath: zipOut,
      variant: 'light',
      includeHumanNotes: true,
    }, tempDir);
    expect(bundleRes.bytes).toBeGreaterThan(100);
    expect(fs.readFileSync(zipOut).subarray(0, 2).toString('utf8')).toBe('PK');

    const explorerRes = await runDirectExport({
      mode: 'explorer',
      dbPath,
      projectId,
      protocolVersionId: pv2Id,
      outPath: htmlOut,
      variant: 'full',
      includeHumanNotes: false,
    }, tempDir);
    expect(explorerRes.bytes).toBeGreaterThan(1000);
    expect(fs.readFileSync(htmlOut, 'utf8')).toContain('<!DOCTYPE html>');

    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('refuses writes inside protected directories', () => {
    const cwd = path.join(os.tmpdir(), 'slr-cwd-guard');
    for (const dir of ['pdf_library', 'pdfs', 'backups', 'data']) {
      expect(() => assertSafeExportOutputPath(path.join(dir, 'out.zip'), cwd)).toThrow(/protected directory/);
    }
    expect(assertSafeExportOutputPath(path.join('exports', 'out.zip'), cwd)).toBe(path.join(cwd, 'exports', 'out.zip'));
    expect(() => parseDirectExportArgs(['explorer', '--variant', 'invalid'])).toThrow(/Invalid --variant/);
    expect(() => parseDirectExportArgs(['bundle', '--db'])).toThrow(/Missing value for --db/);
  });
});
