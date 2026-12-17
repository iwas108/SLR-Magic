import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppContainer } from '@/infra/container';
import { createContainer } from '@/infra/container';
import {
  executeSnowballImport,
  exportSnowballCsv,
  getSnowballWorkbench,
} from '../use-cases/snowball-use-cases';

describe('M7 Snowballing application use cases', () => {
  let container: AppContainer;
  const projectId = 'proj-m7-test';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    container.projects.insert({
      id: projectId,
      name: 'M7 Snowballing Review',
      description: 'Snowballing test project',
      createdAt: container.clock.nowIso(),
      updatedAt: container.clock.nowIso(),
    });
  });

  afterEach(() => {
    container.close();
  });

  it('coordinates seed selection, backward/forward citation imports, deduplication, PRISMA metrics, and project cascade', async () => {
    // 1. Insert seed candidate records
    const now = container.clock.nowIso();
    const seed1Id = 'rec-seed-1';
    const seed2Id = 'rec-seed-2';
    const seed3Id = 'rec-seed-3';

    const insertRec = (id: string, title: string, authors: string, year: number, doi: string) => {
      container.dbHandle.sqlite
        .prepare(
          `INSERT INTO records (id, project_id, title, title_norm, authors, year, doi, doi_norm, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, projectId, title, title.toLowerCase().replace(/[^a-z0-9]/g, ''), authors, year, doi, doi.toLowerCase(), now, now);
    };

    insertRec(seed1Id, 'Digital Twin Architecture for Smart Agriculture', 'Smith, A.; Johnson, B.', 2023, '10.1109/AGRI.2023.01');
    insertRec(seed2Id, 'LoRaWAN Low Power Sensor Networks in Orchards', 'Garcia, C.', 2022, '10.1016/j.lora.2022.02');
    insertRec(seed3Id, 'Aquaculture Hydrodynamic Modeling on Edge', 'Chen, X.', 2021, '10.1145/aqua.2021.03');

    // Seed 1 is benchmark AND human Stage 2 INCLUDE
    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO record_tags (id, project_id, record_id, tag, created_at)
         VALUES (?, ?, ?, 'benchmark', ?)`
      )
      .run('tag-1', projectId, seed1Id, now);
    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, rationale, created_at)
         VALUES (?, ?, ?, 'STAGE2', 'NORMAL', 'INCLUDE', 'Benchmark confirmed eligible', ?)`
      )
      .run('dec-s1', projectId, seed1Id, now);

    // Seed 2 is human Stage 2 INCLUDE
    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, rationale, created_at)
         VALUES (?, ?, ?, 'STAGE2', 'NORMAL', 'INCLUDE', 'Eligible empirical study', ?)`
      )
      .run('dec-s2', projectId, seed2Id, now);

    // Seed 3 is human Stage 2 INCLUDE
    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, rationale, created_at)
         VALUES (?, ?, ?, 'STAGE2', 'NORMAL', 'INCLUDE', 'Empirical validation included', ?)`
      )
      .run('dec-s3', projectId, seed3Id, now);

    // 2. Query workbench - should see all 3 eligible seeds
    const wbRes1 = await getSnowballWorkbench(container, projectId);
    expect(wbRes1.ok).toBe(true);
    if (!wbRes1.ok) return;

    expect(wbRes1.value.seeds.length).toBe(3);
    const s1 = wbRes1.value.seeds.find((s) => s.recordId === seed1Id);
    expect(s1?.isBenchmark).toBe(true);
    expect(s1?.totalCitationsFound).toBe(0);

    // 3. Execute BACKWARD snowball import for Seed 1 (Scopus CSV of references)
    const backwardCsv = [
      'Authors,Title,Year,DOI',
      // Citation 1: Matches Seed 2 (existing project record)
      '"Garcia, C.",LoRaWAN Low Power Sensor Networks in Orchards,2022,10.1016/j.lora.2022.02',
      // Citation 2: Duplicate within batch of Citation 1
      '"Garcia, C.",LoRaWAN Low Power Sensor Networks in Orchards,2022,10.1016/j.lora.2022.02',
      // Citation 3: Brand new reference A
      '"Taylor, R.",Edge Computing Microcontroller Evaluation,2020,10.1000/edge2020',
      // Citation 4: Brand new reference B
      '"Williams, D.",Soil Moisture Sensor Calibration,2019,10.1000/soil2019',
    ].join('\n');

    const importRes1 = await executeSnowballImport(container, projectId, {
      seedRecordId: seed1Id,
      direction: 'BACKWARD',
      fileName: 'seed1_references_scopus.csv',
      fileContent: backwardCsv,
      notes: 'Initial backward snowballing for seed 1',
    });

    expect(importRes1.ok).toBe(true);
    if (!importRes1.ok) return;

    expect(importRes1.value.iterationNumber).toBe(1);
    expect(importRes1.value.totalCitations).toBe(4);
    expect(importRes1.value.newRecordsCount).toBe(2);
    expect(importRes1.value.duplicateRecordsCount).toBe(2); // 1 existing + 1 within batch

    // 4. Execute FORWARD snowball import for Seed 2 (cited-by export)
    const forwardCsv = [
      'Authors,Title,Year,DOI',
      // Citation 1: Matches Reference A (created in step 3 -> cross-seed citation overlap!)
      '"Taylor, R.",Edge Computing Microcontroller Evaluation,2020,10.1000/edge2020',
      // Citation 2: Brand new citing paper C
      '"Miller, K.",Autonomous Farming Fleet Orchestration,2024,10.1000/fleet2024',
    ].join('\n');

    const importRes2 = await executeSnowballImport(container, projectId, {
      seedRecordId: seed2Id,
      direction: 'FORWARD',
      fileName: 'seed2_cited_by.csv',
      fileContent: forwardCsv,
      notes: 'Forward citation chasing for seed 2',
    });

    expect(importRes2.ok).toBe(true);
    if (!importRes2.ok) return;

    expect(importRes2.value.iterationNumber).toBe(1);
    expect(importRes2.value.totalCitations).toBe(2);
    expect(importRes2.value.newRecordsCount).toBe(1);
    expect(importRes2.value.duplicateRecordsCount).toBe(1); // existing from previous step

    // 5. Query updated workbench
    const wbRes2 = await getSnowballWorkbench(container, projectId);
    expect(wbRes2.ok).toBe(true);
    if (!wbRes2.ok) return;

    expect(wbRes2.value.iterations.length).toBe(2);
    expect(wbRes2.value.links.length).toBe(5); // 3 from iteration 1, 2 from iteration 2

    const metrics = wbRes2.value.prismaMetrics;
    expect(metrics.totalSeeds).toBe(2); // seed 1 and seed 2 were processed
    expect(metrics.backwardIterations).toBe(1);
    expect(metrics.forwardIterations).toBe(1);
    expect(metrics.totalCitationsIdentified).toBe(5);
    expect(metrics.uniqueRecordsAdded).toBe(3); // Ref A, Ref B, Citing C
    expect(metrics.crossSeedOverlaps).toBe(1); // Ref A cited both

    // 6. Test CSV Exports
    const linksExport = await exportSnowballCsv(container, projectId, 'links');
    expect(linksExport.ok).toBe(true);
    if (!linksExport.ok) return;
    expect(linksExport.value.csv).toContain('Link_ID,Iteration_Number,Direction');
    expect(linksExport.value.csv).toContain('Digital Twin Architecture for Smart Agriculture');
    expect(linksExport.value.csv).toContain('Edge Computing Microcontroller Evaluation');

    const prismaExport = await exportSnowballCsv(container, projectId, 'prisma');
    expect(prismaExport.ok).toBe(true);
    if (!prismaExport.ok) return;
    expect(prismaExport.value.csv).toContain('Metric,Count');
    expect(prismaExport.value.csv).toContain('Total Citations Identified,5');

    // 7. Verify project cascade delete
    container.projects.update(projectId, {
      ...container.projects.findById(projectId)!,
      id: projectId,
    });
    container.dbHandle.sqlite
      .prepare('DELETE FROM projects WHERE id = ?')
      .run(projectId);

    const remainingIterations = container.dbHandle.sqlite
      .prepare('SELECT count(*) as count FROM snowball_iterations WHERE project_id = ?')
      .get(projectId) as { count: number };
    expect(remainingIterations.count).toBe(0);

    const remainingLinks = container.dbHandle.sqlite
      .prepare('SELECT count(*) as count FROM snowball_links WHERE project_id = ?')
      .get(projectId) as { count: number };
    expect(remainingLinks.count).toBe(0);
  });

  it('rejects invalid inputs gracefully', async () => {
    const invalidProj = await getSnowballWorkbench(container, 'non-existent-proj');
    expect(invalidProj.ok).toBe(false);

    const missingSeed = await executeSnowballImport(container, projectId, {
      seedRecordId: '',
      direction: 'BACKWARD',
      fileName: 'test.csv',
      fileContent: 'Authors,Title\nSmith,A',
    });
    expect(missingSeed.ok).toBe(false);

    const emptyContent = await executeSnowballImport(container, projectId, {
      seedRecordId: 'rec-1',
      direction: 'BACKWARD',
      fileName: 'test.csv',
      fileContent: '   ',
    });
    expect(emptyContent.ok).toBe(false);

    const noRows = await executeSnowballImport(container, projectId, {
      seedRecordId: 'rec-1',
      direction: 'BACKWARD',
      fileName: 'test.csv',
      fileContent: 'Authors,Title\n',
    });
    expect(noRows.ok).toBe(false);

    const importNonExistent = await executeSnowballImport(
      container,
      'non-existent-proj',
      {
        seedRecordId: 'rec-1',
        direction: 'BACKWARD',
        fileName: 'test.csv',
        fileContent: 'Authors,Title\nSmith,Valid Title',
      }
    );
    expect(importNonExistent.ok).toBe(false);

    const exportNonExistent = await exportSnowballCsv(
      container,
      'non-existent-proj',
      'links'
    );
    expect(exportNonExistent.ok).toBe(false);
  });

  it('supports RIS and BibTeX file formats with format hints', async () => {
    const now = container.clock.nowIso();
    const seedId = 'rec-seed-ris';
    container.dbHandle.sqlite
      .prepare(`INSERT INTO records (id, project_id, title, title_norm, authors, year, doi, doi_norm, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(seedId, projectId, 'Base Study for RIS', 'basestudyforris', 'Author, A.', 2021, '10.1000/risbase', '10.1000/risbase', now, now);

    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO record_tags (id, project_id, record_id, tag, created_at)
         VALUES (?, ?, ?, 'benchmark', ?)`
      )
      .run('tag-ris', projectId, seedId, now);

    // Test RIS format
    const risContent = [
      'TY  - JOUR',
      'TI  - RIS Discovered Citation Title',
      'AU  - Brown, Charlie',
      'PY  - 2022',
      'DO  - 10.1000/ris1',
      'ER  - ',
    ].join('\n');

    const risImport = await executeSnowballImport(container, projectId, {
      seedRecordId: seedId,
      direction: 'BACKWARD',
      fileName: 'references.ris',
      fileContent: risContent,
      format: 'RIS',
    });
    expect(risImport.ok).toBe(true);
    if (risImport.ok) {
      expect(risImport.value.newRecordsCount).toBe(1);
    }

    // Test BibTeX format with auto-detection
    const bibContent = [
      '@article{citing2023,',
      '  title = {BibTeX Discovered Citation Title},',
      '  author = {Davis, Emma},',
      '  year = {2023},',
      '  doi = {10.1000/bib1}',
      '}',
    ].join('\n');

    const bibImport = await executeSnowballImport(container, projectId, {
      seedRecordId: seedId,
      direction: 'FORWARD',
      fileName: 'citations.bib',
      fileContent: bibContent,
    });
    expect(bibImport.ok).toBe(true);
    if (bibImport.ok) {
      expect(bibImport.value.newRecordsCount).toBe(1);
    }
  });
});
