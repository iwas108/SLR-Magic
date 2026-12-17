import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { handleGetVisualAnatomy } from '@/api/visual-handlers';
import { getReportsSummary } from '@/application/use-cases/reporting-summary-use-case';
import { snowballPreDrawBlindLockKey } from '@/application/use-cases/independent-core-blindness';
import type { CodebookDef } from '@/domain/coding/validate';
import { createContainer } from '@/infra/container';
import { seedM551bParityProject } from './helpers/m5-51b-parity-seed';

function loadRepoFile(relPath: string): string {
  const direct = path.resolve(process.cwd(), relPath);
  const full = fs.existsSync(direct) ? direct : path.resolve(process.cwd(), '..', relPath);
  return fs.readFileSync(full, 'utf8');
}

describe('M5.52a D38 Blind Lock Enforcement', () => {
  it('withholds active-sample locked records and returns 403 on direct record request, matching getReportsSummary', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const projectId = 'proj-blind-1';
      const { pv2Id } = seedM551bParityProject(container, projectId);
      const codebook230 = JSON.parse(loadRepoFile('docs/codebook_v2_draft.json')) as CodebookDef;
      container.dbHandle.sqlite
        .prepare(`UPDATE protocol_versions SET codebook_json = ? WHERE id = ?`)
        .run(JSON.stringify(codebook230), pv2Id);

      // In seedM551bParityProject, d38-active-1 locks om-1 (target_size=1, blind coding saved on pv2Id -> wait:
      // Let's remove the blind human coding so activeSampleLocked is true!)
      container.dbHandle.sqlite.prepare(`DELETE FROM coding_records WHERE id = 'cod-om-1-ind'`).run();

      const summaryRes = getReportsSummary(container, projectId, pv2Id);
      if (!summaryRes.ok) throw new Error(summaryRes.error);
      expect(summaryRes.value.blindLock.active).toBe(true);
      expect(summaryRes.value.blindLock.withheldRecordCount).toBe(1);

      const allRes = await handleGetVisualAnatomy(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/visual/anatomy?protocolVersionId=${pv2Id}`),
        container
      );
      expect(allRes.status).toBe(200);
      expect(allRes.headers.get('X-SLR-Blind-Locked-Excluded')).toBe('1');
      const body = (await allRes.json()) as {
        blindLock: { active: boolean; activeSampleLocked: boolean; withheldRecordCount: number };
        scenes: Array<{ recordId: string }>;
      };
      expect(body.blindLock.active).toBe(true);
      expect(body.blindLock.activeSampleLocked).toBe(true);
      expect(body.blindLock.withheldRecordCount).toBe(1);
      expect(body.scenes.some((s) => s.recordId === 'om-1')).toBe(false);

      // Direct request for locked record must return 403
      const lockedRes = await handleGetVisualAnatomy(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/visual/anatomy?protocolVersionId=${pv2Id}&record=om-1`),
        container
      );
      expect(lockedRes.status).toBe(403);

      // Also verify pre-draw lock mode when active sample is superseded
      container.dbHandle.sqlite.prepare(`UPDATE samples SET superseded_at = '2026-12-01T00:00:00Z' WHERE id = 'd38-active-1'`).run();
      container.appSettings.set(snowballPreDrawBlindLockKey(projectId), true, '2026-12-01T00:00:00Z');
      const preDrawRes = await handleGetVisualAnatomy(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/visual/anatomy?protocolVersionId=${pv2Id}`),
        container
      );
      expect(preDrawRes.status).toBe(200);
      const preDrawJson = (await preDrawRes.json()) as { blindLock: { preDrawLockActive: boolean } };
      expect(preDrawJson.blindLock.preDrawLockActive).toBe(true);
    } finally {
      container.close();
    }
  });
});
