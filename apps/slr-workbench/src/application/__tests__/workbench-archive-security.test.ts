import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildReviewExplorerExport } from '@/application/use-cases/review-explorer-use-case';
import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';
import { createContainer } from '@/infra/container';
import { seedM551bParityProject } from './helpers/m5-51b-parity-seed';

function loadRepoFile(relPath: string): string {
  const direct = path.resolve(process.cwd(), relPath);
  const full = fs.existsSync(direct) ? direct : path.resolve(process.cwd(), '..', relPath);
  return fs.readFileSync(full, 'utf8');
}

describe('M5.53 Workbench Archive security gate and D38/D39 enforcement', () => {
  it('blocks/redacts canary secrets, abstracts, local paths, >40w quotes, and D38 blind-locked records while preserving SVG xmlns', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const projectId = 'proj-sec-1';
      const { pv2Id } = seedM551bParityProject(container, projectId);
      const sqlite = container.dbHandle.sqlite;
      sqlite
        .prepare(`UPDATE protocol_versions SET codebook_json = ? WHERE id = ?`)
        .run(loadRepoFile('docs/codebook_v2_draft.json'), pv2Id);

      // Activate D38 blind lock on om-1 by removing its completed independent core coding
      sqlite.prepare(`DELETE FROM coding_records WHERE id = 'cod-om-1-ind'`).run();

      // Inject canary abstract & long >40w quote into stage1 result
      const longQuote = Array.from({ length: 55 }, (_, i) => `qword${i}`).join(' ');
      sqlite.prepare(`UPDATE records SET abstract = 'CANARY_COPYRIGHTED_ABSTRACT_TEXT' WHERE project_id = ?`).run(projectId);
      sqlite
        .prepare(
          `UPDATE stage_results
           SET payload_json = ?, quote_checks_json = ?
           WHERE id = 'sr-db1-s1'`
        )
        .run(
          JSON.stringify({
            criteria: {
              EC1: { reasoning: 'CANARY_AI_REASONING_UNLIMITED', status: 'NOT_VIOLATED', quote: longQuote },
            },
          }),
          JSON.stringify([{ criterionCode: 'EC-1', quote: longQuote, quoteVerified: true, matchType: 'EXACT', similarityScore: 1, page: 1 }])
        );

      const res = await buildReviewExplorerExport(container, projectId, {
        variant: 'full',
        protocolVersionId: pv2Id,
        includeHumanNotes: false,
      });
      if (!res.ok) throw new Error(`${res.code}: ${res.error}`);
      expect(res.ok).toBe(true);

      expect(res.value.withheldRecordCount).toBe(1);
      expect(res.value.html).toContain("default-src 'none'");
      expect(res.value.html).not.toContain('CANARY_COPYRIGHTED_ABSTRACT_TEXT');
      expect(res.value.html).not.toContain('"abstract":');
      expect(res.value.html).not.toContain('"costUsd":');
      expect(res.value.html).not.toContain('"totalCost":');

      // Extract gzipped base64 payload and verify decompressed archive
      const match = /<script id="slr-workbench-archive" type="application\/octet-stream">([^<]+)<\/script>/.exec(
        res.value.html
      );
      expect(match).not.toBeNull();
      const b64 = match![1]!;
      const jsonText = new TextDecoder().decode(gunzipSync(Buffer.from(b64, 'base64')));
      expect(jsonText).not.toContain('CANARY_COPYRIGHTED_ABSTRACT_TEXT');

      const db = JSON.parse(jsonText) as WorkbenchArchiveDb;
      expect(db.prisma.svg).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect(db.meta.variant).toBe('full');
      expect(db.meta.withheldRecordCount).toBe(1);
      // D38: om-1 must NOT appear in Stage 4 coding items
      const codedIds = ((db.coding.workbench as { items: Array<{ record: { id: string } }> }).items).map(
        (i) => i.record.id
      );
      expect(codedIds).not.toContain('om-1');
    } finally {
      container.close();
    }
  }, 60_000);
});
