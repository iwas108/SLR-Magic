import fs from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleGetReplicationBundleZip } from '@/api/reporting-bundle-zip-handler';
import { handleExportReport } from '@/api/reporting-handlers';
import { compileDecisionsLogMarkdown } from '@/domain/reporting/decisions-log';
import { sha256Hex } from '@/domain/shared/sha256';
import type { AppContainer } from '@/infra/container';
import { createContainer } from '@/infra/container';
import { readExpectedDecisionsRangeFromDocs } from '@/test-support/decisions-log-docs-helper';
import { buildReplicationBundleArchive } from '../use-cases/replication-bundle-builder';
import { resolveDocsDirForExport } from '../use-cases/reporting-additional-exports-use-cases';
import { seedM551bParityProject } from './helpers/m5-51b-parity-seed';

function parsePublishedDecisionsTable(markdown: string): Array<{
  readonly id: string;
  readonly date: string;
  readonly dateSource: string;
  readonly stage: string;
  readonly decision: string;
  readonly example: string;
  readonly effect: string;
}> {
  const rows: Array<{
    readonly id: string;
    readonly date: string;
    readonly dateSource: string;
    readonly stage: string;
    readonly decision: string;
    readonly example: string;
    readonly effect: string;
  }> = [];

  for (const rawLine of markdown.replace(/\r\n/g, '\n').split('\n')) {
    if (!rawLine.startsWith('| D')) continue;
    const cells = rawLine
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    expect(cells, `expected 7 table columns in row: ${rawLine}`).toHaveLength(7);
    rows.push({
      id: cells[0]!,
      date: cells[1]!,
      dateSource: cells[2]!,
      stage: cells[3]!,
      decision: cells[4]!,
      example: cells[5]!,
      effect: cells[6]!,
    });
  }
  return rows;
}

describe('Published Methodological Decisions Log (D1–D41, incl. D34b) & Bundle Dual Export', () => {
  let container: AppContainer;
  const projectId = 'proj-decisions-published';
  let pv2Id = '';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    const seeded = seedM551bParityProject(container, projectId);
    pv2Id = seeded.pv2Id;
  });

  afterEach(() => {
    container.close();
  });

  it('exports both decisions_log.md (published) and decisions_log_as_recorded.md in archive builder, ZIP, and standalone endpoint', async () => {
    const docsDir = resolveDocsDirForExport();
    const publishedDoc = `${fs.readFileSync(path.join(docsDir, 'DECISIONS_LOG_PUBLISHED.md'), 'utf8').replace(/\r\n/g, '\n').trim()}\n`;
    const expectedAsRecorded = compileDecisionsLogMarkdown({
      readmeMd: fs.readFileSync(path.join(docsDir, 'prompts_v2', 'README.md'), 'utf8').replace(/\r\n/g, '\n'),
      d11d12Md: fs.readFileSync(path.join(docsDir, 'DECISIONS_D11_D12.md'), 'utf8').replace(/\r\n/g, '\n'),
      codebookV2DecisionsMd: fs.readFileSync(path.join(docsDir, 'CODEBOOK_V2_DECISIONS.md'), 'utf8').replace(/\r\n/g, '\n'),
    });

    // 1. Archive builder contains both files and references both in README + manifest
    const bundleRes = await buildReplicationBundleArchive(container, projectId, pv2Id);
    expect(bundleRes.ok).toBe(true);
    if (!bundleRes.ok) return;

    const { bundleFiles, manifest } = bundleRes.value;
    expect(bundleFiles['decisions_log.md']).toBe(publishedDoc);
    expect(bundleFiles['decisions_log_as_recorded.md']).toBe(expectedAsRecorded);
    expect(bundleFiles['decisions_log.md']).not.toBe(bundleFiles['decisions_log_as_recorded.md']);
    expect(bundleFiles['README.md']).toContain('decisions_log.md');
    expect(bundleFiles['README.md']).toContain('decisions_log_as_recorded.md');

    const manifestPaths = manifest.files.map((f) => f.path);
    expect(manifestPaths).toContain('decisions_log.md');
    expect(manifestPaths).toContain('decisions_log_as_recorded.md');

    // 2. Streamed ZIP contains both files with matching SHA-256 digests in manifest
    const zipRes = await handleGetReplicationBundleZip(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/bundle/zip?protocolVersionId=${pv2Id}`),
      container
    );
    expect(zipRes.status).toBe(200);
    const entries = unzipSync(new Uint8Array(await zipRes.arrayBuffer()));
    const dec = new TextDecoder();
    expect(dec.decode(entries['decisions_log.md'])).toBe(publishedDoc);
    expect(dec.decode(entries['decisions_log_as_recorded.md'])).toBe(expectedAsRecorded);

    const zipManifest = JSON.parse(dec.decode(entries['replication_manifest.json'])) as {
      files: Array<{ path: string; sha256: string }>;
    };
    for (const fileName of ['decisions_log.md', 'decisions_log_as_recorded.md']) {
      const entryBytes = entries[fileName];
      const mf = zipManifest.files.find((f) => f.path === fileName);
      expect(mf).toBeDefined();
      expect(sha256Hex(dec.decode(entryBytes))).toBe(mf?.sha256);
    }

    // 3. Standalone download (?type=decisions_log) serves the published log
    const standaloneRes = await handleExportReport(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=decisions_log`),
      container
    );
    expect(standaloneRes.status).toBe(200);
    expect(await standaloneRes.text()).toBe(publishedDoc);
  });

  it('verifies every ID D1–D41 (+D34b) has a non-empty Date, Date source, and past-tense publication wording', () => {
    const docsDir = resolveDocsDirForExport();
    const published = fs.readFileSync(path.join(docsDir, 'DECISIONS_LOG_PUBLISHED.md'), 'utf8').replace(/\r\n/g, '\n');

    expect(published).toContain('# Methodological Decisions Log (D1–D41)');
    expect(published).toContain('decisions_log_as_recorded.md');
    expect(published).not.toMatch(/Recommended:|If you prefer|set it now|Open for Stage 2|\bTODO\b|Option \(a\)/i);

    const rows = parsePublishedDecisionsTable(published);
    const expectedIds = readExpectedDecisionsRangeFromDocs().ids;
    expect(expectedIds).toHaveLength(42);
    expect(rows.map((r) => r.id)).toEqual(expectedIds);

    const idxD34 = rows.findIndex((r) => r.id === 'D34');
    expect(rows[idxD34 + 1]?.id).toBe('D34b');

    for (const row of rows) {
      expect(row.date.length, `${row.id} missing Date`).toBeGreaterThan(0);
      expect(row.date, `${row.id} Date missing year 2026`).toContain('2026');
      expect(row.dateSource.length, `${row.id} missing Date source`).toBeGreaterThan(0);
      expect(row.stage.length, `${row.id} missing Stage`).toBeGreaterThan(0);
      expect(row.decision.length, `${row.id} missing Decision`).toBeGreaterThan(0);
      expect(row.example.length, `${row.id} missing Example`).toBeGreaterThan(0);
      expect(row.effect.length, `${row.id} missing Effect`).toBeGreaterThan(0);
    }
  });
});
