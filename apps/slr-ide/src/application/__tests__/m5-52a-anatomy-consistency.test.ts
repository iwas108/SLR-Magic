import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { handleGetVisualAnatomy } from '@/api/visual-handlers';
import { exportCodingWideCsv } from '@/application/use-cases/coding-amendment-use-cases';
import { exportRmnSynthesis, getPrismaFlowDiagram } from '@/application/use-cases/reporting-use-cases';
import { deriveCodingVariablesV2 } from '@/domain/coding/derive-v2';
import type { Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { createContainer } from '@/infra/container';
import { seedM551bParityProject } from './helpers/m5-51b-parity-seed';

function loadRepoFile(relPath: string): string {
  const direct = path.resolve(process.cwd(), relPath);
  const full = fs.existsSync(direct) ? direct : path.resolve(process.cwd(), '..', relPath);
  return fs.readFileSync(full, 'utf8');
}

describe('M5.52a Real-data Consistency (Anatomy vs coding_wide, rmn_synthesis, PRISMA)', () => {
  it('matches ring statuses, cohort counts, coderType, and active template provenance against M5.51 exports', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const projectId = 'proj-anatomy-cons';
      const { pv2Id } = seedM551bParityProject(container, projectId);
      const codebook230 = JSON.parse(loadRepoFile('docs/codebook_v2_draft.json')) as CodebookDef;

      const sqlite = container.dbHandle.sqlite;
      // Update pv2 codebook to full codebook 2.3.0 and unlock D38 so all studies are visible
      sqlite.prepare(`UPDATE protocol_versions SET codebook_json = ? WHERE id = ?`).run(
        JSON.stringify(codebook230),
        pv2Id
      );
      sqlite.prepare(`UPDATE samples SET superseded_at = '2026-12-01T00:00:00Z' WHERE id = 'd38-active-1'`).run();

      const payloadDb1: Stage4Payload = {
        evidence: [{ id: 'E1', quote: 'STM32 latency 1.2 ms.', location: 'Table 1' }],
        fields: {
          physical_twin_type: { codes: ['REAL'], evidence_ids: ['E1'] },
          domain: { codes: ['MANUF'], evidence_ids: ['E1'] },
          hardware_units: {
            status: 'CODED',
            items: [{ unit_id: 'H1', model_verbatim: 'STM32F4', tier: 'MCU', role: 'TWIN_HOST', evidence_ids: ['E1'] }],
          },
          models: {
            status: 'CODED',
            items: [{ name_verbatim: 'KF', family: 'ESTIMATOR', function: 'STATE_ESTIMATION', role: 'DEPLOYED', device_ref: 'H1', model_update: 'STATIC', evidence_ids: ['E1'] }],
          },
          topology: { codes: ['EDGE_ONLY'], evidence_ids: ['E1'] },
          actuation: { codes: ['AUTO'], evidence_ids: ['E1'] },
          runtime_measurements: {
            status: 'CODED',
            items: [
              { dimension: 'LATENCY', metric_type: 'LAT_CYCLE', value: '1.2', unit: 'ms', statistic: 'MEAN', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', deployed: true, location: 'Table 1', evidence_ids: ['E1'] },
              { dimension: 'MEMORY', metric_type: 'MEM_RAM', value: '64', unit: 'kB', statistic: 'MAX', scope: 'DEVICE', measured_on: 'HOST', phase: 'RUNTIME', device_ref: 'H1', location: 'Table 1', evidence_ids: ['E1'] },
            ],
          },
          power_source: { codes: ['MAINS'], evidence_ids: ['E1'] },
          test_setting: { codes: ['LAB'], evidence_ids: ['E1'] },
          data_model: { codes: ['RAW'], evidence_ids: ['E1'] },
        },
      };
      const derivedDb1 = deriveCodingVariablesV2(payloadDb1, codebook230);
      sqlite
        .prepare(`UPDATE coding_records SET protocol_version_id = ?, payload_json = ?, derived_json = ? WHERE id = 'cod-db-1-hum'`)
        .run(pv2Id, JSON.stringify(payloadDb1), JSON.stringify(derivedDb1));

      // Align other coded records in fixture to pv2Id with valid 2.3.0 payload
      const emptyDerived = deriveCodingVariablesV2({ evidence: [], fields: {} }, codebook230);
      sqlite
        .prepare(`UPDATE coding_records SET protocol_version_id = ?, derived_json = ? WHERE id != 'cod-db-1-hum' AND project_id = ?`)
        .run(pv2Id, JSON.stringify(emptyDerived), projectId);

      const anatomyRes = await handleGetVisualAnatomy(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/visual/anatomy?protocolVersionId=${pv2Id}`),
        container
      );
      expect(anatomyRes.status).toBe(200);
      const anatomy = (await anatomyRes.json()) as {
        template: { fileName: string; templateId: string; templateVersion: string; sha256: string };
        scenes: Array<{
          recordId: string;
          coderType: string;
          rings: Array<{ dimension: string; status: string }>;
        }>;
        cohort: { totalStudies: number; rmnCounts: Array<{ dimension: string; R: number; M: number; N: number }> };
      };

      expect(anatomy.template.fileName).toBe('edge-dt-anatomy.v2.yaml');
      expect(anatomy.template.templateId).toBe('edge-dt-anatomy');
      expect(anatomy.template.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(anatomy.scenes.length).toBeGreaterThanOrEqual(2);

      // Compare against coding_wide.csv & rmn_synthesis.csv & PRISMA
      const wideCsv = exportCodingWideCsv(container, projectId, pv2Id);
      const rmnRes = exportRmnSynthesis(container, projectId, pv2Id);
      const prismaRes = getPrismaFlowDiagram(container, projectId, pv2Id);
      if (!rmnRes.ok || !prismaRes.ok) throw new Error('M5.51 export failed');

      const wideLines = wideCsv.split(/\r?\n/).filter(Boolean);
      const wideHeaders = wideLines[0]!.split(',');
      const rmnLines = rmnRes.value.csv.split(/\r?\n/).filter(Boolean);
      const rmnHeaders = rmnLines[0]!.split(',');

      for (const scene of anatomy.scenes) {
        const wRow = wideLines.slice(1).map((l) => l.split(',')).find((cols) => cols[0] === scene.recordId)!;
        const rRow = rmnLines.slice(1).map((l) => l.split(',')).find((cols) => cols[1] === scene.recordId)!;
        expect(wRow).toBeDefined();
        expect(rRow).toBeDefined();
        expect(wRow[wideHeaders.indexOf('coder_type')]).toBe(scene.coderType);

        for (const ring of scene.rings) {
          expect(ring.status).toBe(wRow[wideHeaders.indexOf(`status_${ring.dimension}`)]);
          const rmnColName =
            ring.dimension === 'COMPUTE_UTIL'
              ? 'Status_Compute_Util'
              : `Status_${ring.dimension[0]}${ring.dimension.slice(1).toLowerCase()}`;
          expect(ring.status).toBe(rRow[rmnHeaders.indexOf(rmnColName)]);
        }
      }

      const prismaRmn = prismaRes.value.metrics.rmnDimensionCounts!;
      for (const dimCount of anatomy.cohort.rmnCounts) {
        const key = dimCount.dimension as keyof typeof prismaRmn;
        expect({ R: dimCount.R, M: dimCount.M, N: dimCount.N }).toEqual(prismaRmn[key]);
      }

      // Single-study ?record= fetch preserves full cohort while returning 1 scene, and unknown record returns 404
      const singleRes = await handleGetVisualAnatomy(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/visual/anatomy?record=${anatomy.scenes[0]!.recordId}`),
        container
      );
      expect(singleRes.status).toBe(200);
      const singleJson = (await singleRes.json()) as { scenes: unknown[]; cohort: { totalStudies: number } };
      expect(singleJson.scenes).toHaveLength(1);
      expect(singleJson.cohort.totalStudies).toBe(anatomy.cohort.totalStudies);

      const missingRecRes = await handleGetVisualAnatomy(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/visual/anatomy?protocolVersionId=${pv2Id}&record=no-such-rec`),
        container
      );
      expect(missingRecRes.status).toBe(404);

      // Missing protocol version on a coding record throws explicit error
      sqlite
        .prepare(`UPDATE coding_records SET protocol_version_id = 'pv-deleted' WHERE record_id = 'db-1' AND project_id = ?`)
        .run(projectId);
      await expect(
        handleGetVisualAnatomy(
          projectId,
          new Request(`http://127.0.0.1/api/projects/${projectId}/visual/anatomy?protocolVersionId=${pv2Id}`),
          container
        )
      ).rejects.toThrow(/Protocol version pv-deleted not found/);
    } finally {
      container.close();
    }
  });
});
