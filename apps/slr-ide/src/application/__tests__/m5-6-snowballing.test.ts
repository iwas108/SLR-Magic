import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppContainer } from '@/infra/container';
import { createContainer } from '@/infra/container';
import {
  closeSnowballIteration,
  executeSnowballImport,
  getSnowballWorkbench,
} from '../use-cases/snowball-use-cases';
import { getValidationWorkbench } from '../use-cases/validation-use-cases';
import { MISSING_BENCHMARK_STUDIES } from '@/domain/snowballing/missing-benchmarks';

describe('Milestone M5.6 Snowballing citation chasing engine', () => {
  let container: AppContainer;
  const projectId = 'proj-m5-6';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    const now = container.clock.nowIso();
    container.projects.insert({
      id: projectId,
      name: 'M5.6 Snowballing Benchmark SLR',
      description: 'Testing citation chasing with 46 benchmark studies',
      createdAt: now,
      updatedAt: now,
    });
  });

  afterEach(() => {
    container.close();
  });

  it('strictly selects only human Stage 2 confirmed includes with no fallback', async () => {
    const now = container.clock.nowIso();
    const insert = (id: string, title: string) => {
      container.dbHandle.sqlite
        .prepare(
          `INSERT INTO records (id, project_id, title, title_norm, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(id, projectId, title, title.toLowerCase().replace(/[^a-z0-9]/g, ''), now, now);
    };

    insert('rec-benchmark-only', 'Benchmark Record Without Human Decision');
    insert('rec-s1-human', 'Human Stage 1 Included Record');
    insert('rec-s2-human-inc', 'Human Stage 2 Included Record');
    insert('rec-s2-human-exc', 'Human Stage 2 Excluded Record');
    insert('rec-s2-blind-inc', 'Blind Audit Stage 2 Included Record');

    // Benchmark tag only
    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO record_tags (id, project_id, record_id, tag, created_at)
         VALUES ('tag-bench', ?, 'rec-benchmark-only', 'benchmark', ?)`
      )
      .run(projectId, now);

    // Human Stage 1 inclusion
    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, rationale, created_at)
         VALUES ('dec-1', ?, 'rec-s1-human', 'STAGE_1', 'STANDARD', 'INCLUDE', 'S1 pass', ?)`
      )
      .run(projectId, now);

    // Human Stage 2 inclusion (standard)
    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, rationale, created_at)
         VALUES ('dec-2', ?, 'rec-s2-human-inc', 'STAGE_2', 'STANDARD', 'INCLUDE', 'S2 pass', ?)`
      )
      .run(projectId, now);

    // Human Stage 2 exclusion
    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, rationale, created_at)
         VALUES ('dec-3', ?, 'rec-s2-human-exc', 'STAGE_2', 'STANDARD', 'EXCLUDE', 'S2 exclude', ?)`
      )
      .run(projectId, now);

    // Human Stage 2 blind audit inclusion (must NOT count as confirmed standard seed)
    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, rationale, created_at)
         VALUES ('dec-4', ?, 'rec-s2-blind-inc', 'STAGE_2', 'BLIND_AUDIT', 'INCLUDE', 'Blind audit score', ?)`
      )
      .run(projectId, now);

    const wb = await getSnowballWorkbench(container, projectId);
    expect(wb.ok).toBe(true);
    if (!wb.ok) return;

    // Strictly rec-s2-human-inc is eligible (1 seed out of 4 records)
    expect(wb.value.seeds.length).toBe(1);
    expect(wb.value.seeds[0]?.recordId).toBe('rec-s2-human-inc');
    expect(wb.value.seeds[0]?.isChased).toBe(false);
  });

  it('keeps Iteration 1 open across batches and tracks backward/forward import dates', async () => {
    const now = container.clock.nowIso();
    const seedId = 'rec-seed-alpha';
    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO records (id, project_id, title, title_norm, created_at, updated_at)
         VALUES (?, ?, 'Seed Alpha Study', 'seedalphastudy', ?, ?)`
      )
      .run(seedId, projectId, now, now);

    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, rationale, created_at)
         VALUES ('dec-seed', ?, ?, 'STAGE_2', 'NORMAL', 'INCLUDE', 'Confirmed', ?)`
      )
      .run(projectId, seedId, now);

    // Batch 1: Backward citations for seed
    const csv1 = 'Title,Authors,Year,DOI\nBackward Ref 1,Author A,2021,10.1000/b1\nBackward Ref 2,Author B,2020,10.1000/b2';
    const res1 = await executeSnowballImport(container, projectId, {
      seedRecordId: seedId,
      direction: 'BACKWARD',
      fileName: 'seed_back.csv',
      fileContent: csv1,
    });
    expect(res1.ok).toBe(true);
    if (!res1.ok) return;
    expect(res1.value.iterationNumber).toBe(1);

    // Verify seed now has backwardImportDate
    const wb1 = await getSnowballWorkbench(container, projectId);
    expect(wb1.ok).toBe(true);
    if (!wb1.ok) return;
    expect(wb1.value.iterationStatus.isOpen).toBe(true);
    expect(wb1.value.iterationStatus.activeIteration).toBe(1);
    const s1 = wb1.value.seeds.find((s) => s.recordId === seedId);
    expect(s1?.backwardImportDate).not.toBeNull();
    expect(s1?.forwardImportDate).toBeNull();
    expect(s1?.isChased).toBe(false);

    // Batch 2: Forward citations for same seed (iteration stays 1)
    const csv2 = 'Title,Authors,Year,DOI\nForward Citation 1,Author C,2024,10.1000/f1';
    const res2 = await executeSnowballImport(container, projectId, {
      seedRecordId: seedId,
      direction: 'FORWARD',
      fileName: 'seed_fwd.csv',
      fileContent: csv2,
    });
    expect(res2.ok).toBe(true);
    if (!res2.ok) return;
    expect(res2.value.iterationNumber).toBe(1);

    const wb2 = await getSnowballWorkbench(container, projectId);
    if (!wb2.ok) return;
    const s2 = wb2.value.seeds.find((s) => s.recordId === seedId);
    expect(s2?.backwardImportDate).not.toBeNull();
    expect(s2?.forwardImportDate).not.toBeNull();
    expect(s2?.isChased).toBe(true);

    // Close iteration 1 explicitly
    const closeRes = await closeSnowballIteration(container, projectId);
    expect(closeRes.ok).toBe(true);

    const wb3 = await getSnowballWorkbench(container, projectId);
    if (!wb3.ok) return;
    expect(wb3.value.iterationStatus.isOpen).toBe(false);
    expect(wb3.value.iterationStatus.activeIteration).toBe(2);
  });

  it('tags recovered missing benchmark studies and updates recall stats', async () => {
    const now = container.clock.nowIso();
    const seedId = 'rec-seed-beta';
    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO records (id, project_id, title, title_norm, created_at, updated_at)
         VALUES (?, ?, 'Seed Beta Study', 'seedbetastudy', ?, ?)`
      )
      .run(seedId, projectId, now, now);

    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, rationale, created_at)
         VALUES ('dec-beta', ?, ?, 'STAGE_2', 'NORMAL', 'INCLUDE', 'Confirmed', ?)`
      )
      .run(projectId, seedId, now);

    // Import includes Chen 2025 and Puerto-Santana 2022 (2 of the 6 missing benchmarks)
    const chen = MISSING_BENCHMARK_STUDIES[0]!;
    const puerto = MISSING_BENCHMARK_STUDIES[1]!;

    const csvContent = [
      'Title,Authors,Year,DOI',
      `"${chen.title}","${chen.authors}",${chen.year},${chen.doi}`,
      `"${puerto.title}","${puerto.authors}",${puerto.year},${puerto.doi}`,
      '"Some Other Ordinary Paper","Smith, J.",2023,10.1000/other',
    ].join('\n');

    const importRes = await executeSnowballImport(container, projectId, {
      seedRecordId: seedId,
      direction: 'BACKWARD',
      fileName: 'chen_puerto_refs.csv',
      fileContent: csvContent,
    });

    expect(importRes.ok).toBe(true);
    if (!importRes.ok) return;
    expect(importRes.value.newRecordsCount).toBe(3);

    // Verify benchmark tags were inserted for the 2 missing benchmarks
    const tagged = container.dbHandle.sqlite
      .prepare(
        `SELECT record_id, tag FROM record_tags WHERE project_id = ? AND tag IN ('benchmark', 'citation_chasing_benchmark')`
      )
      .all(projectId) as Array<{ record_id: string; tag: string }>;

    expect(tagged.some((t) => t.tag === 'citation_chasing_benchmark')).toBe(true);

    // Check validation benchmark recall report
    const valWb = getValidationWorkbench(container, projectId);
    expect(valWb.ok).toBe(true);
    if (!valWb.ok) return;

    expect(valWb.value.benchmarkRecall.citationChasingRecoveredCount).toBe(2);
    expect(valWb.value.benchmarkRecall.totalBenchmarks).toBe(2);
    const recoveredChen = valWb.value.benchmarkRecall.items.find((i) => i.title === chen.title);
    expect(recoveredChen?.isCitationChasing).toBe(true);
  });

  it('performs large scale forward-citation import (5,000 rows) efficiently', async () => {
    const now = container.clock.nowIso();
    const seedId = 'rec-seed-gamma';
    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO records (id, project_id, title, title_norm, created_at, updated_at)
         VALUES (?, ?, 'Large Seed Study', 'largeseedstudy', ?, ?)`
      )
      .run(seedId, projectId, now, now);

    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, rationale, created_at)
         VALUES ('dec-gamma', ?, ?, 'STAGE_2', 'NORMAL', 'INCLUDE', 'Confirmed', ?)`
      )
      .run(projectId, seedId, now);

    // Build 5,000 citation lines in Scopus CSV format
    const lines = ['Authors,Title,Year,DOI'];
    for (let i = 0; i < 5000; i++) {
      lines.push(`"Author ${i}","Forward Citation Study Number ${i}",2023,10.2000/large.${i}`);
    }
    const bigCsv = lines.join('\n');

    const start = Date.now();
    const res = await executeSnowballImport(container, projectId, {
      seedRecordId: seedId,
      direction: 'FORWARD',
      fileName: 'scopus_forward_5000.csv',
      fileContent: bigCsv,
    });
    const duration = Date.now() - start;

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.totalCitations).toBe(5000);
    expect(res.value.newRecordsCount).toBe(5000);
    // Should complete comfortably in < 15,000ms in in-memory SQLite
    expect(duration).toBeLessThan(15000);

    // Fast count check
    const totalRecords = container.identification.listRecords(projectId).length;
    expect(totalRecords).toBe(5001); // 1 seed + 5000 new
  });
});
