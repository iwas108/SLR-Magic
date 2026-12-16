import { describe, expect, it } from 'vitest';
import { handleGetJourney } from '@/api/journey-handlers';
import { createContainer } from '@/infra/container';
import { seedM551bParityProject } from './helpers/m5-51b-parity-seed';

describe('M5.54 Record Journey Protocol Diff & Filtered Export', () => {
  it('supports view=diff across two protocol versions and view=export in CSV/JSON for records and sources', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const projectId = 'proj-journey-diff-export';
      const { pv1Id, pv2Id } = seedM551bParityProject(container, projectId);

      const diffRes = await handleGetJourney(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/journey?view=diff&protocolVersionId=${pv1Id}&compareProtocolVersionId=${pv2Id}`),
        container
      );
      expect(diffRes.status).toBe(200);
      const diffBody = (await diffRes.json()) as { baseProtocolLabel: string; compareProtocolLabel: string; summary: { totalCompared: number } };
      expect(diffBody.summary.totalCompared).toBeGreaterThan(0);

      const csvRes = await handleGetJourney(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/journey?view=export&format=csv&scope=canonical&protocolVersionId=${pv2Id}`),
        container
      );
      expect(csvRes.status).toBe(200);
      expect(csvRes.headers.get('Content-Type')).toContain('text/csv');
      expect(await csvRes.text()).toContain('record_id,short_id,title');

      const jsonRes = await handleGetJourney(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/journey?view=export&format=json&scope=sources&arm=DATABASES`),
        container
      );
      expect(jsonRes.status).toBe(200);
      expect(jsonRes.headers.get('Content-Type')).toContain('application/json');
      const jsonBody = (await jsonRes.json()) as { meta: { scope: string }; items: Array<{ prismaColumn: string }> };
      expect(jsonBody.meta.scope).toBe('sources');
      expect(jsonBody.items.every((r) => r.prismaColumn === 'DATABASES')).toBe(true);
    } finally {
      container.close();
    }
  });
});
