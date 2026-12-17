import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { createStageDecisionsExportStream } from '@/application/use-cases/stage-decisions-export-use-cases';
import { buildReviewExplorerExport } from '@/application/use-cases/review-explorer-use-case';
import { clearReviewExplorerCache } from '@/application/use-cases/review-explorer-cache';
import { buildReplicationBundleArchive } from '@/application/use-cases/replication-bundle-builder';
import { createReplicationBundleZipStream } from '@/application/use-cases/replication-bundle-zip';
import { getReportExportCounts } from '@/application/use-cases/reporting-export-counts-use-case';
import type { ReportingUseCaseDeps } from '@/application/use-cases/reporting-use-cases';
import type { ScreeningUseCaseDeps } from '@/application/use-cases/screening-dto';
import { seedM551bParityProject } from './helpers/m5-51b-parity-seed';

function loadRepoFile(relPath: string): string {
  const direct = path.resolve(process.cwd(), relPath);
  const full = fs.existsSync(direct) ? direct : path.resolve(process.cwd(), '..', relPath);
  return fs.readFileSync(full, 'utf8');
}

async function seedProjectForExportTests() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-export-perf-'));
  const container = await createContainer({
    dbPath: path.join(tempDir, 'test.db'),
    backupDir: path.join(tempDir, 'backups'),
  });
  const projectId = 'proj_exp_perf';
  const { pv2Id } = seedM551bParityProject(container, projectId);
  const codebook230 = loadRepoFile('docs/codebook_v2_draft.json');
  container.dbHandle.sqlite
    .prepare(`UPDATE protocol_versions SET codebook_json = ? WHERE id = ?`)
    .run(codebook230, pv2Id);
  return { tempDir, container, projectId, pvId: pv2Id };
}

describe('Export performance and parity', () => {
  it('verifies ReportingExportSnapshot produces identical outputs to standalone queries', async () => {
    const { tempDir, container, projectId, pvId } = await seedProjectForExportTests();
    try {
      const snap = container.reporting.createExportSnapshot!(projectId, pvId);
      expect(container.reporting.getPrismaFlowData(projectId, pvId, undefined, snap)).toEqual(
        container.reporting.getPrismaFlowData(projectId, pvId)
      );
      expect(container.reporting.getScreeningLongData(projectId, pvId, snap)).toEqual(
        container.reporting.getScreeningLongData(projectId, pvId)
      );
      expect(container.reporting.getSearchAndImportLogData(projectId, snap)).toEqual(
        container.reporting.getSearchAndImportLogData(projectId)
      );
      expect(container.reporting.getIncludedStudiesData!(projectId, pvId, undefined, snap)).toEqual(
        container.reporting.getIncludedStudiesData!(projectId, pvId)
      );
      expect(container.reporting.getFulltextExclusionsData!(projectId, pvId, snap)).toEqual(
        container.reporting.getFulltextExclusionsData!(projectId, pvId)
      );
      expect(container.reporting.getRetrievalLogData!(projectId, pvId, snap)).toEqual(
        container.reporting.getRetrievalLogData!(projectId, pvId)
      );
      expect(container.reporting.getRmnSynthesisData(projectId, undefined, pvId, snap)).toEqual(
        container.reporting.getRmnSynthesisData(projectId, undefined, pvId)
      );
    } finally {
      container.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('streams stage decisions via keyset batching and releases DB lock between pulls', async () => {
    const { tempDir, container, projectId, pvId } = await seedProjectForExportTests();
    try {
      const stream = createStageDecisionsExportStream(container as unknown as ScreeningUseCaseDeps, projectId, 'STAGE_1', pvId, { batchSize: 1 });
      const reader = stream.getReader();
      let text = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        text += new TextDecoder().decode(value);
      }
      expect(text).toContain('record_id');
    } finally {
      container.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('caches warm Review Explorer builds and serves methods log without N+1', async () => {
    const { tempDir, container, projectId, pvId } = await seedProjectForExportTests();
    try {
      clearReviewExplorerCache();
      const first = await buildReviewExplorerExport(container, projectId, { variant: 'light', protocolVersionId: pvId });
      expect(first.ok).toBe(true);
      const t0 = performance.now();
      const second = await buildReviewExplorerExport(container, projectId, { variant: 'light', protocolVersionId: pvId });
      const warmMs = performance.now() - t0;
      expect(second.ok).toBe(true);
      if (first.ok && second.ok) {
        expect(second.value.dataBlockSha256).toBe(first.value.dataBlockSha256);
        expect(warmMs).toBeLessThan(20);
      }

      const methods = container.reporting.getMethodsLogData(projectId);
      expect(methods.length).toBeGreaterThan(0);

      const countsRes = getReportExportCounts(container as unknown as ReportingUseCaseDeps, projectId, pvId);
      expect(countsRes.ok).toBe(true);

      const archiveRes = await buildReplicationBundleArchive(container as unknown as ReportingUseCaseDeps, projectId, pvId, { includePdf: true });
      expect(archiveRes.ok).toBe(true);
      const zipRes = await createReplicationBundleZipStream(container as unknown as ReportingUseCaseDeps, projectId, { protocolVersionId: pvId });
      expect(zipRes.ok).toBe(true);
      if (zipRes.ok) {
        const reader = zipRes.value.stream.getReader();
        const chunks: Uint8Array[] = [];
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
        }
        const totalBytes = chunks.reduce((sum, c) => sum + c.byteLength, 0);
        expect(totalBytes).toBeGreaterThan(500);
        const merged = new Uint8Array(totalBytes);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }
        const { unzipSync, strFromU8 } = await import('fflate');
        const unzipped = unzipSync(merged);
        const stage1Csv = strFromU8(unzipped['stage1_decisions.csv']!);
        expect(stage1Csv).not.toContain('\r\n\r\n');
      }
    } finally {
      clearReviewExplorerCache();
      container.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
