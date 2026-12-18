import { gzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { stripEmbeddedPdfFields } from '@slr-magic/contracts';
import { sha256Bytes } from '@/domain/shared/sha256';
import {
  computeSnapshotDataBlockSha256,
  importSnapshotFromBytes,
  importSnapshotFromText,
  importSnapshotFromUnknown,
  verifySnapshotV2Sha256,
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

  it('unpacks ZIP .slr-viewer with embedded PDFs, rejects tampered SHA-256, and strips for publication', async () => {
    const sample = buildSampleSnapshotV2();
    const pdfBytes = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
    const pdfSha = sha256Bytes(pdfBytes);
    const paperId = sample.records[0]!.id;
    const stamped = {
      ...sample,
      distributionScope: 'INTERNAL_ONLY_CONTAINS_PDFS' as const,
      embeddedPdfs: [
        {
          paperId,
          entryPath: `pdfs/${paperId}.pdf`,
          fileName: 'paper1.pdf',
          sha256: pdfSha,
          sizeBytes: pdfBytes.byteLength,
        },
      ],
    };
    const payloadBytes = new TextEncoder().encode(JSON.stringify(stamped));
    const manifest = {
      schemaVersion: '2.0.0',
      containerVersion: '1.0.0',
      format: 'slr-viewer',
      distributionScope: 'INTERNAL_ONLY_CONTAINS_PDFS',
      payloadFile: 'payload.json',
      payloadSha256: sha256Bytes(payloadBytes),
      pdfCount: 1,
      totalPdfBytes: pdfBytes.byteLength,
      pdfs: stamped.embeddedPdfs,
      createdAt: '2026-12-17T08:00:00.000Z',
    };
    const zipBytes = zipSync({
      'manifest.json': new TextEncoder().encode(JSON.stringify(manifest)),
      'payload.json': payloadBytes,
      [`pdfs/${paperId}.pdf`]: pdfBytes,
    });

    const okRes = await importSnapshotFromBytes(zipBytes);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.embeddedPdfs).toHaveLength(1);
      expect(okRes.embeddedPdfs?.[0]?.paperId).toBe(paperId);
      const clean = stripEmbeddedPdfFields(okRes.snapshot as unknown as Record<string, unknown>);
      const gzClean = gzipSync(new TextEncoder().encode(JSON.stringify(clean)));
      const reimported = await importSnapshotFromBytes(gzClean);
      expect(reimported.ok).toBe(true);
      if (reimported.ok) {
        expect(reimported.snapshot.distributionScope).toBe('PUBLICATION_SAFE');
        expect(reimported.snapshot.embeddedPdfs).toBeUndefined();
      }
    }

    const tamperedZip = zipSync({
      'manifest.json': new TextEncoder().encode(JSON.stringify(manifest)),
      'payload.json': payloadBytes,
      [`pdfs/${paperId}.pdf`]: new TextEncoder().encode('%PDF-1.4\nTAMPERED\n%%EOF\n'),
    });
    const badRes = await importSnapshotFromBytes(tamperedZip);
    expect(badRes.ok).toBe(false);
  });

  it('hydrates EXACT quote_verified, scalar values, threshold-based qaBand, and full Sankey buckets', () => {
    const sample = buildSampleSnapshotV2();
    const custom = {
      ...sample,
      protocol: {
        ...sample.protocol,
        qaRubric: [
          { code: 'rigor', title: 'Rigor', rubric: '0-5', maxScore: 5 },
          { code: 'reporting', title: 'Reporting', rubric: '0-5', maxScore: 5 },
          { code: 'bias_control', title: 'Bias', rubric: '0-5', maxScore: 5 },
        ],
        qaThresholds: { highMin: 12, moderateMin: 7 },
      },
      records: [
        { ...sample.records[0]!, id: 'p-high', finalDecision: 'INCLUDE', finalStage: 4, quality: { rigor: 5, reporting: 4, bias_control: 4 } },
        { ...sample.records[0]!, id: 'p-mod', finalDecision: 'INCLUDE', finalStage: 3, quality: { rigor: 3, reporting: 3, bias_control: 2 } },
        { ...sample.records[0]!, id: 'p-low', finalDecision: 'EXCLUDE', finalStage: 2, quality: { rigor: 1, reporting: 1, bias_control: 1 } },
      ],
    };
    const db = hydrateWorkbenchDb(custom);
    const items = (db.coding.workbench as { items: Array<{ codingRecord: { payload: { evidence: Array<{ quote_verified: string }>; fields: Record<string, { status?: string }> } } }> }).items;
    expect(items[0]?.codingRecord.payload.evidence[0]?.quote_verified).toBe('EXACT');
    expect(items[0]?.codingRecord.payload.fields.open_data?.status).toBe('CODED');
    expect(db.journey.records.find((r) => r.recordId === 'p-high')?.qaBand).toBe('HIGH');
    expect(db.journey.records.find((r) => r.recordId === 'p-high')?.buckets).toEqual(
      expect.arrayContaining(['db_sought', 'db_assessed', 's3_appraised', 's4_coded'])
    );
    expect(db.journey.records.find((r) => r.recordId === 'p-mod')?.qaBand).toBe('MODERATE');
    expect(db.journey.records.find((r) => r.recordId === 'p-mod')?.buckets).toContain('s4_pending');
    expect(db.journey.records.find((r) => r.recordId === 'p-low')?.qaBand).toBe('LOW');
    expect(db.journey.records.find((r) => r.recordId === 'p-low')?.buckets).toContain('db_excluded_s2');
  });

  it('verifies snapshot SHA-256 and synthesizes fallback Table 1, RIS, CSL-JSON, and PRISMA checklist exports', async () => {
    const sample = buildSampleSnapshotV2();
    const db = hydrateWorkbenchDb({
      ...sample,
      prismaCounts: {
        ...sample.prismaCounts,
        automationIneligible: 3,
        otherRemovedBeforeScreening: 2,
      },
    });
    expect(db.reportExports.table1_markdown).toContain('# Table 1');
    expect(db.reportExports.included_studies_ris).toContain('TY  - JOUR');
    expect(db.reportExports.prisma_checklist_md).toContain('# PRISMA 2020 Compliance Matrix');
    expect(db.prisma.metrics.databaseTotalIdentified).toBeGreaterThanOrEqual(5);

    const wbPayload = { meta: { dataBlockSha256: '' }, sample: 1 } as never;
    const expectedSha = await computeSnapshotDataBlockSha256({ ...sample, workbench: wbPayload });
    expect(expectedSha).toMatch(/^[a-f0-9]{64}$/);
    const okVerify = await verifySnapshotV2Sha256({
      ...sample,
      dataBlockSha256: expectedSha ?? undefined,
      workbench: { meta: { dataBlockSha256: expectedSha ?? '' }, sample: 1 } as never,
    });
    expect(okVerify.status).toBe('VERIFIED');
    const badVerify = await verifySnapshotV2Sha256({
      ...sample,
      dataBlockSha256: expectedSha ?? undefined,
      workbench: { meta: { dataBlockSha256: expectedSha ?? '' }, sample: 999 } as never,
    });
    expect(badVerify.status).toBe('MISMATCH');
  });
});
