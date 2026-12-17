import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createStageDecisionsExportStream } from '../use-cases/stage-decisions-export-use-cases';
import { getStage1ReviewWorkbench } from '../use-cases/review-use-cases';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import { seedCrossSurfaceProject } from './m4-6-cross-surface-setup';

describe('m4-6 cross-surface agreement test', () => {
  it('verifies PRISMA Stage 1 counts, Review queue counts, and CSV export rows agree across all buckets', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-test-m46-agreement-'));
    const container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    const projectId = 'proj-agreement-test';
    container.projects.insert({
      id: projectId,
      name: 'Cross Surface Agreement Project',
      description: 'Testing agreement between PRISMA, Review Queue, and CSV Export',
      createdAt: '2026-10-24T00:00:00.000Z',
      updatedAt: '2026-10-24T00:00:00.000Z',
    });

    const seed = seedProtocolFromDocs(container, projectId);
    if (!seed.ok) throw new Error('Protocol seed failed');
    const pvId = seed.value.id;

    seedCrossSurfaceProject(container, projectId, pvId);

    // 1. Surface A: Review Workbench & Review Queue Counts
    const wbRes = getStage1ReviewWorkbench(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: pvId,
      limit: 100,
    });
    expect(wbRes.ok).toBe(true);
    if (!wbRes.ok) return;
    const wb = wbRes.value;
    const qCounts = wb.counts;

    // 2. Surface B: PRISMA Reporting Flow Data
    const prismaData = container.reporting.getPrismaFlowData(projectId, pvId);
    expect(prismaData).toBeDefined();

    // Check Surface A (Review Queue Counts)
    expect(qCounts.totalCanonical).toBe(10);
    expect(qCounts.screenedCount).toBe(9);
    expect(qCounts.unscreenedCount).toBe(1);
    expect(qCounts.needsHumanCount).toBe(2);
    expect(qCounts.humanReviewedCount).toBe(4); // r5, r6, r7, r8

    // Check Surface B (PRISMA Flow Metrics)
    const flow = computePrisma2020Flow(prismaData);

    expect(flow.databaseRecordsScreened).toBe(10); // 10 identified - 0 dupes
    expect(flow.stage1Screened).toBe(9); // 4 inc + 3 exc + 2 await
    expect(flow.stage1Included).toBe(4);
    expect(flow.stage1Excluded).toBe(3);
    expect(flow.stage1AwaitingHumanDecision).toBe(2);
    expect(flow.stage1NotYetScreened).toBe(1);
    expect(flow.stage1HumanReviewed).toBe(4);
    expect(flow.stage1HumanOverridden).toBe(2); // r5 and r6
    expect(flow.fulltextReportsSought).toBe(4); // sought = final includes only

    // Cross-surface Agreement between PRISMA and Review Queue:
    expect(flow.stage1Screened).toBe(qCounts.screenedCount);
    expect(flow.stage1AwaitingHumanDecision).toBe(qCounts.needsHumanCount);
    expect(flow.stage1HumanReviewed).toBe(qCounts.humanReviewedCount);
    expect(flow.stage1NotYetScreened).toBe(qCounts.unscreenedCount);

    // 3. Surface C: CSV Export
    const csvStream = createStageDecisionsExportStream(
      container,
      projectId,
      'STAGE_1',
      pvId,
      { filter: 'ALL_SCREENED' }
    );
    const reader = csvStream.getReader();
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
    const decoder = new TextDecoder('utf-8');
    const totalBytes = chunks.reduce((sum, c) => sum + c.byteLength, 0);
    const merged = new Uint8Array(totalBytes);
    let off = 0;
    for (const c of chunks) {
      merged.set(c, off);
      off += c.byteLength;
    }
    // Check UTF-8 BOM bytes (0xEF, 0xBB, 0xBF)
    expect(merged[0]).toBe(0xef);
    expect(merged[1]).toBe(0xbb);
    expect(merged[2]).toBe(0xbf);

    const csvText = decoder.decode(merged);
    const lines = csvText.trim().split('\n');
    const header = lines[0] ?? '';
    const dataRows = lines.slice(1);
    expect(dataRows.length).toBe(9); // 9 screened records exported

    const headers = header.split(',');
    const effDecIdx = headers.indexOf('effective_decision');
    const needsHumIdx = headers.indexOf('needs_human');
    const sourceIdx = headers.indexOf('effective_source');

    let csvFinalIncludes = 0;
    let csvFinalExcludes = 0;
    let csvAwaitingHuman = 0;
    let csvHumanReviewed = 0;

    for (const row of dataRows) {
      const cols = row.split(',');
      const dec = cols[effDecIdx];
      const needsHum = cols[needsHumIdx] === 'true';
      const src = cols[sourceIdx];

      if (src === 'HUMAN') csvHumanReviewed++;
      if (needsHum) {
        csvAwaitingHuman++;
      } else if (dec === 'INCLUDE') {
        csvFinalIncludes++;
      } else if (dec === 'EXCLUDE') {
        csvFinalExcludes++;
      }
    }

    // Verify CSV matches PRISMA and Review Queue exactly
    expect(csvFinalIncludes).toBe(flow.stage1Included);
    expect(csvFinalExcludes).toBe(flow.stage1Excluded);
    expect(csvAwaitingHuman).toBe(flow.stage1AwaitingHumanDecision);
    expect(csvHumanReviewed).toBe(flow.stage1HumanReviewed);

    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });
});
