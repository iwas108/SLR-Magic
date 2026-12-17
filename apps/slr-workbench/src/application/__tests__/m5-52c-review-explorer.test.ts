import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { handleGetReviewExplorer } from '@/api/reporting-explorer-handler';
import type { CodebookDef } from '@/domain/coding/validate';
import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';
import { createContainer } from '@/infra/container';
import { seedM551bParityProject } from './helpers/m5-51b-parity-seed';

function loadRepoFile(relPath: string): string {
  const direct = path.resolve(process.cwd(), relPath);
  const full = fs.existsSync(direct) ? direct : path.resolve(process.cwd(), '..', relPath);
  return fs.readFileSync(full, 'utf8');
}

describe('M5.52c / M5.53 Read-Only SLR Workbench Single-HTML Export — Parity, Security, Variants & Blind Lock', () => {
  it('generates light and full offline HTML with matching SHA-256, zero forbidden fields, and D38 blind-lock withholding', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const projectId = 'proj-exp-1';
      const { pv2Id } = seedM551bParityProject(container, projectId);
      const codebook230 = JSON.parse(loadRepoFile('docs/codebook_v2_draft.json')) as CodebookDef;
      container.dbHandle.sqlite
        .prepare(`UPDATE protocol_versions SET codebook_json = ? WHERE id = ?`)
        .run(JSON.stringify(codebook230), pv2Id);

      // Activate D38 active-sample blind lock on om-1
      container.dbHandle.sqlite.prepare(`DELETE FROM coding_records WHERE id = 'cod-om-1-ind'`).run();

      const lightRes = await handleGetReviewExplorer(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/reports/explorer?variant=light&protocolVersionId=${pv2Id}`),
        container
      );
      expect(lightRes.status).toBe(200);
      expect(lightRes.headers.get('Content-Type')).toContain('text/html');
      expect(lightRes.headers.get('X-SLR-Blind-Locked-Excluded')).toBe('1');

      const html = await lightRes.text();
      expect(html).toContain("default-src 'none'");
      expect(html).not.toMatch(/"abstract"\s*:/i);
      expect(html).not.toMatch(/"pdf_stored_path"\s*:/i);
      expect(html).not.toMatch(/"costUsd"\s*:/i);

      const dataMatch = html.match(/<script id="slr-workbench-archive" type="application\/octet-stream">([\s\S]*?)<\/script>/);
      expect(dataMatch).not.toBeNull();
      const jsonText = new TextDecoder().decode(gunzipSync(Buffer.from(dataMatch![1]!.trim(), 'base64')));
      const parsed = JSON.parse(jsonText) as WorkbenchArchiveDb;

      expect(parsed.meta.variant).toBe('light');
      expect(parsed.meta.blindLock.withheldRecordCount).toBe(1);
      expect(parsed.validation.workbench).toBeNull();
      expect(
        (parsed.exportCounts as { items: { review_explorer: { secondaryLabel: string } } }).items.review_explorer
          .secondaryLabel
      ).toContain('7 screens');
      expect(parsed.prisma.svg).toContain('xmlns="http://www.w3.org/2000/svg"');
      const codedItems = (parsed.coding.workbench as { items: Array<{ record: { id: string } }> }).items;
      expect(codedItems.some((s) => s.record.id === 'om-1')).toBe(false);

      const recomputed = crypto
        .createHash('sha256')
        .update(JSON.stringify({ ...parsed, meta: { ...parsed.meta, dataBlockSha256: '' } }), 'utf8')
        .digest('hex');
      expect(recomputed).toBe(parsed.meta.dataBlockSha256);

      const metaRes = await handleGetReviewExplorer(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/reports/explorer?variant=full&includeHumanNotes=false&metaOnly=true&protocolVersionId=${pv2Id}`),
        container
      );
      expect(metaRes.status).toBe(200);
      const metaJson = (await metaRes.json()) as { byteLength: number; withheldRecordCount: number };
      expect(metaJson.byteLength).toBeGreaterThan(10000);
      expect(metaJson.withheldRecordCount).toBe(1);

      const badRes = await handleGetReviewExplorer(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/reports/explorer?template=../bad.yaml`),
        container
      );
      expect(badRes.status).toBe(400);

      const nfRes = await handleGetReviewExplorer('missing-proj', undefined, container);
      expect(nfRes.status).toBe(404);
    } finally {
      container.close();
    }
  }, 90_000);
});
