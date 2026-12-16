import { gzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  importSnapshotFromBytes,
  importSnapshotFromText,
  importSnapshotFromUnknown,
} from '@viewer/lib/v2/importSnapshotV2';
import { hydrateWorkbenchDb } from '@viewer/lib/v2/hydrateWorkbenchDb';
import { buildSampleSnapshotV2 } from '@viewer/lib/v2/sampleSnapshotV2';

describe('SLR-Viewer v2.0 unified IDE mirror', () => {
  it('validates the built-in sample snapshot against v2.0 schema', () => {
    const sample = buildSampleSnapshotV2();
    const res = importSnapshotFromUnknown(sample);
    expect(res.ok).toBe(true);
    expect(sample.records.length).toBeGreaterThan(20);
  });

  it('supports both plain JSON and gzip-compressed .slr-viewer files', async () => {
    const sample = buildSampleSnapshotV2();
    const json = JSON.stringify(sample);

    const plainRes = await importSnapshotFromText(json);
    expect(plainRes.ok).toBe(true);

    const gz = gzipSync(new TextEncoder().encode(json));
    const gzRes = await importSnapshotFromBytes(gz);
    expect(gzRes.ok).toBe(true);
    if (gzRes.ok) {
      expect(gzRes.snapshot.projectId).toBe(sample.projectId);
    }
  });

  it('rejects legacy v1.x snapshots cleanly', async () => {
    const legacy = await importSnapshotFromText(JSON.stringify({ version: '1.3', papers: [] }));
    expect(legacy.ok).toBe(false);
    if (!legacy.ok) {
      expect(legacy.error.title).toContain('Unsupported snapshot version');
    }
  });

  it('hydrates WorkbenchArchiveDb with IDE 2-arm PRISMA 2020 SVG and codebookMetrics', () => {
    const sample = buildSampleSnapshotV2();
    const db = hydrateWorkbenchDb(sample);
    expect(db.schemaVersion).toBe('slr-workbench-archive/2.0');
    expect(db.prisma.svg).toContain('Identification of studies via databases and registers');
    expect(db.prisma.svg).toContain('Identification of studies via other methods');
    expect(db.prisma.metrics.totalStudiesIncluded).toBeGreaterThan(0);
    expect(db.journey.records).toHaveLength(sample.records.length);
    expect(db.codebookMetrics).toBeTruthy();

    const workbench = db.coding.workbench as {
      items: Array<{ codingRecord: { payload: { fields: Record<string, unknown> } } }>;
    };
    const serializedItems = JSON.stringify(workbench.items);
    expect(serializedItems).not.toContain('[object Object]');
    const firstItem = workbench.items[0]!;
    const openDataField = firstItem.codingRecord.payload.fields.open_data as { codes?: string[] };
    expect(['YES', 'NO']).toContain(openDataField.codes?.[0]);
    const limitationField = firstItem.codingRecord.payload.fields.main_limitation as {
      codes?: string[];
      other_text?: string;
      evidence_ids?: string[];
    };
    expect(limitationField.codes).toEqual(['OTHER']);
    expect(limitationField.other_text).toBeTruthy();
    expect(limitationField.evidence_ids).toEqual(['E1']);

    expect(db.prisma.metrics.reconciliation.isConsistent).toBe(true);
    expect(db.journey.flowAll.nodes.length).toBeGreaterThan(0);
    expect(db.journey.flowAll.links.length).toBeGreaterThan(0);
    expect(db.journey.detailsByRecordId['paper-001']?.stage3?.status).toBe('ASSESSED');
    const stats = (db.coding.workbench as { stats: { totalRecords: number; codedCount: number } }).stats;
    expect(stats.totalRecords).toBe(36);
    expect(stats.codedCount).toBe(30);
  });
});
