import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { getIdentificationOverview } from '../use-cases/dedupe-and-records-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { getPrismaFlowDiagram } from '../use-cases/reporting-use-cases';
import { createSearchEntry, importBatchToProject } from '../use-cases/search-and-import-use-cases';
import {
  addSnowballSeedNote,
  linkBulkCitationImports,
} from '../use-cases/snowball-bulk-chase-use-cases';
import {
  closeSnowballIteration,
  getSnowballWorkbench,
} from '../use-cases/snowball-use-cases';

describe('M5.42 Snowballing bulk import linking & seed notes', () => {
  let container: AppContainer;
  let projectId: string;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    const projRes = createProject(container, {
      name: 'M5.42 Bulk Chase Project',
      description: 'Test linking bulk citation imports to Stage 2 seeds',
    });
    if (!projRes.ok) throw new Error('Project creation failed');
    projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Protocol seed failed');
    const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!freezeRes.ok) throw new Error('Protocol freeze failed');
  });

  afterEach(() => {
    container.close();
  });

  it('includes snowball_seed_chases and snowball_seed_notes tables in v2 baseline schema', () => {
    const sqlText = fs.readFileSync(path.join(process.cwd(), 'drizzle', '0000_v2_baseline.sql'), 'utf8');
    expect(sqlText).toContain('CREATE TABLE `snowball_seed_chases`');
    expect(sqlText).toContain('CREATE TABLE `snowball_seed_notes`');
  });

  it('links bulk backward & forward batches to DOI seeds without altering records/PRISMA, leaves no-DOI seed not chased with note, and allows closing Iteration 1', async () => {
    const sDb = createSearchEntry(container, projectId, { sourceDb: 'Scopus', searchArm: 'S1', searchDate: '2026-10-15', hitsReported: 3 });
    const sBack = createSearchEntry(container, projectId, { sourceDb: 'Citation chasing', searchArm: 'BACKWARD_CITATION', searchDate: '2026-11-27', hitsReported: 2 });
    const sFwd = createSearchEntry(container, projectId, { sourceDb: 'Citation chasing', searchArm: 'FORWARD_CITATION', searchDate: '2026-11-27', hitsReported: 1 });
    if (!sDb.ok || !sBack.ok || !sFwd.ok) throw new Error('Search setup failed');

    const dbCsv = [
      'Authors,Title,Year,Source title,DOI,Abstract',
      '"Smith, A.","Seed One With DOI",2025,"IEEE IoT","10.1109/SEED.1","Abstract 1"',
      '"Doe, B.","Seed Two With DOI",2024,"ACM TECS","10.1145/SEED.2","Abstract 2"',
      '"Lee, C.","Seed Without DOI Study",2023,"Workshop","","Abstract 3"',
    ].join('\n');
    const bDb = importBatchToProject(container, projectId, { searchId: sDb.value.id, fileName: 'scopus_s1.csv', fileContent: dbCsv });
    const bBack = importBatchToProject(container, projectId, {
      searchId: sBack.value.id,
      fileName: 'snowball_backward_2026-11-27_import.csv',
      fileContent: 'Authors,Title,Year,Source title,DOI,Abstract\n"Ref, X.","Bulk Backward Candidate",2021,"Sensors","10.3390/BULK.B1","Abstract B1"',
    });
    const bFwd = importBatchToProject(container, projectId, {
      searchId: sFwd.value.id,
      fileName: 'snowball_forward_2026-11-27_import.csv',
      fileContent: 'Authors,Title,Year,Source title,DOI,Abstract\n"Cite, Y.","Bulk Forward Candidate",2026,"IEEE Trans.","10.1109/BULK.F1","Abstract F1"',
    });
    if (!bDb.ok || !bBack.ok || !bFwd.ok) throw new Error('Import setup failed');

    const allRecs = container.identification.listRecords(projectId);
    const seed1 = allRecs.find((r) => r.title === 'Seed One With DOI')!;
    const seed2 = allRecs.find((r) => r.title === 'Seed Two With DOI')!;
    const seedNoDoi = allRecs.find((r) => r.title === 'Seed Without DOI Study')!;

    const now = container.clock.nowIso();
    for (const [idx, rec] of [seed1, seed2, seedNoDoi].entries()) {
      container.dbHandle.sqlite
        .prepare(`INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, rationale, created_at) VALUES (?, ?, ?, 'STAGE_2', 'STANDARD', 'INCLUDE', 'Confirmed seed', ?)`)
        .run(`hd-seed-${idx}`, projectId, rec.id, now);
    }

    const identBefore = getIdentificationOverview(container, projectId);
    const prismaBefore = getPrismaFlowDiagram(container, projectId);
    const sourcesBefore = container.identification.listRecordSources(projectId);
    const recordsCountBefore = container.identification.listRecords(projectId).length;
    expect(identBefore.ok && prismaBefore.ok).toBe(true);

    // Link bulk backward + forward batches to all current includes with DOI
    const linkRes = await linkBulkCitationImports(container, projectId, {
      assignments: [
        { batchId: bBack.value.batch.id, direction: 'BACKWARD' },
        { batchId: bFwd.value.batch.id, direction: 'FORWARD' },
      ],
      seedSelectionMode: 'ALL_WITH_DOI',
      notes: 'Iteration 1 bulk citation chasing',
    });
    expect(linkRes.ok).toBe(true);
    if (!linkRes.ok) return;
    expect(linkRes.value.iterationNumber).toBe(1);
    expect(linkRes.value.linkedSeedsCount).toBe(2);
    expect(linkRes.value.excludedNoDoiSeedIds).toEqual([seedNoDoi.id]);
    expect(linkRes.value.insertedCount).toBe(4);
    expect(linkRes.value.skippedExistingCount).toBe(0);

    // Idempotent re-link does not duplicate rows
    const linkAgain = await linkBulkCitationImports(container, projectId, {
      assignments: [{ batchId: bBack.value.batch.id, direction: 'BACKWARD' }],
      seedSelectionMode: 'ALL_WITH_DOI',
    });
    expect(linkAgain.ok).toBe(true);
    if (linkAgain.ok) {
      expect(linkAgain.value.insertedCount).toBe(0);
      expect(linkAgain.value.skippedExistingCount).toBe(2);
    }

    // Cannot explicitly link seed without DOI
    const explicitNoDoi = await linkBulkCitationImports(container, projectId, {
      assignments: [{ batchId: bBack.value.batch.id, direction: 'BACKWARD' }],
      seedSelectionMode: 'EXPLICIT_IDS',
      seedRecordIds: [seedNoDoi.id],
    });
    expect(explicitNoDoi.ok).toBe(false);

    // Save note on no-DOI seed
    const noteRes = await addSnowballSeedNote(container, projectId, {
      seedRecordId: seedNoDoi.id,
      note: 'No DOI available; remains not chased in Iteration 1.',
    });
    expect(noteRes.ok).toBe(true);

    const wb = await getSnowballWorkbench(container, projectId);
    expect(wb.ok).toBe(true);
    if (!wb.ok) return;

    const wbS1 = wb.value.seeds.find((s) => s.recordId === seed1.id)!;
    const wbS2 = wb.value.seeds.find((s) => s.recordId === seed2.id)!;
    const wbNoDoi = wb.value.seeds.find((s) => s.recordId === seedNoDoi.id)!;

    expect(wbS1.isChased).toBe(true);
    expect(wbS1.backwardBulkChase?.batchId).toBe(bBack.value.batch.id);
    expect(wbS1.backwardBulkChase?.chasedDate).toBe('2026-11-27');
    expect(wbS1.forwardBulkChase?.batchId).toBe(bFwd.value.batch.id);
    expect(wbS1.forwardBulkChase?.chasedDate).toBe('2026-11-27');
    expect(wbS2.isChased).toBe(true);

    expect(wbNoDoi.isChased).toBe(false);
    expect(wbNoDoi.backwardBulkChase).toBeNull();
    expect(wbNoDoi.forwardBulkChase).toBeNull();
    expect(wbNoDoi.seedNote).toBe(
      'No DOI available; remains not chased in Iteration 1.'
    );

    expect(
      wb.value.availableImportBatches.find(
        (b) => b.batchId === bBack.value.batch.id
      )?.suggestedDirection
    ).toBe('BACKWARD');
    expect(
      wb.value.availableImportBatches.find(
        (b) => b.batchId === bFwd.value.batch.id
      )?.suggestedDirection
    ).toBe('FORWARD');

    // Close Iteration 1
    const closeRes = await closeSnowballIteration(container, projectId);
    expect(closeRes.ok).toBe(true);
    if (closeRes.ok) {
      expect(closeRes.value.isOpen).toBe(false);
      expect(closeRes.value.activeIteration).toBe(2);
    }

    // Verify zero re-import and zero PRISMA / source / arm changes
    const identAfter = getIdentificationOverview(container, projectId);
    const prismaAfter = getPrismaFlowDiagram(container, projectId);
    const sourcesAfter = container.identification.listRecordSources(projectId);
    expect(container.identification.listRecords(projectId).length).toBe(
      recordsCountBefore
    );
    expect(sourcesAfter).toEqual(sourcesBefore);
    if (identBefore.ok && identAfter.ok) {
      expect(identAfter.value.prismaReport).toEqual(identBefore.value.prismaReport);
    }
    if (prismaBefore.ok && prismaAfter.ok) {
      expect(prismaAfter.value.metrics).toEqual(prismaBefore.value.metrics);
    }

    // Append-only audit events recorded
    const events = container.auditEvents.listByProject(projectId);
    const bulkEvents = events.filter(
      (e) => e.eventType === 'SNOWBALL_BULK_IMPORT_LINKED'
    );
    expect(bulkEvents).toHaveLength(2);
    expect(
      bulkEvents.some(
        (e) =>
          e.payloadJson.includes(bBack.value.batch.id) &&
          e.payloadJson.includes(bFwd.value.batch.id)
      )
    ).toBe(true);

    const noteEvent = events.find(
      (e) => e.eventType === 'SNOWBALL_SEED_NOTE_ADDED'
    );
    expect(noteEvent).toBeDefined();
    expect(noteEvent?.entityId).toBe(seedNoDoi.id);
  });

  it('validates error paths for linkBulkCitationImports and addSnowballSeedNote', async () => {
    const missingProj = await linkBulkCitationImports(container, 'no-proj', {
      assignments: [{ batchId: 'b1', direction: 'BACKWARD' }],
      seedSelectionMode: 'ALL_WITH_DOI',
    });
    expect(missingProj.ok).toBe(false);

    const noAssign = await linkBulkCitationImports(container, projectId, {
      assignments: [],
      seedSelectionMode: 'ALL_WITH_DOI',
    });
    expect(noAssign.ok).toBe(false);

    const dupAssign = await linkBulkCitationImports(container, projectId, {
      assignments: [
        { batchId: 'b1', direction: 'BACKWARD' },
        { batchId: 'b1', direction: 'BACKWARD' },
      ],
      seedSelectionMode: 'ALL_WITH_DOI',
    });
    expect(dupAssign.ok).toBe(false);

    const missingBatch = await linkBulkCitationImports(container, projectId, {
      assignments: [{ batchId: 'missing-batch', direction: 'BACKWARD' }],
      seedSelectionMode: 'ALL_WITH_DOI',
    });
    expect(missingBatch.ok).toBe(false);

    const noteMissingProj = await addSnowballSeedNote(container, 'no-proj', {
      seedRecordId: 's1',
      note: 'hello',
    });
    expect(noteMissingProj.ok).toBe(false);

    const noteEmpty = await addSnowballSeedNote(container, projectId, {
      seedRecordId: 's1',
      note: '   ',
    });
    expect(noteEmpty.ok).toBe(false);

    const noteMissingSeed = await addSnowballSeedNote(container, projectId, {
      seedRecordId: 'non-seed',
      note: 'hello',
    });
    expect(noteMissingSeed.ok).toBe(false);
  });
});
