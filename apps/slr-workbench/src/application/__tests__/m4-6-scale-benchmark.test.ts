import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { getStage1ReviewWorkbench } from '../use-cases/review-use-cases';
import { createBackup, verifyBackup, verifyLatestBackup } from '../use-cases/backup-use-cases';
import { formatStageDecisionRow } from '../use-cases/stage-decisions-export-use-cases';
import { seedBenchmark7600 } from './m4-6-scale-benchmark-setup';

describe('M4.6 Review Scale Benchmark (7,600 Records) & Backup Verification', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m46-bench-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'bench.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('measures 7,600 record Review load, search, filter latency and backup verification timing', async () => {
    const projRes = createProject(container, {
      name: 'Scale Benchmark Project',
      description: 'M4.6 7,600 Record Review and Backup Test',
    });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const seed = seedProtocolFromDocs(container, project.id);
    expect(seed.ok).toBe(true);
    const pvId = seed.ok ? seed.value.id : '';

    seedBenchmark7600(container, project.id, pvId);

    // 1. Benchmark: Full unpaged load (Before M4.6: all 7,600 records)
    const t0Full = performance.now();
    const fullRes = getStage1ReviewWorkbench(container, project.id, {
      stage: 'STAGE_1',
      protocolVersionId: pvId,
      limit: 7600,
    });
    const t1Full = performance.now();
    const fullDurationMs = t1Full - t0Full;
    expect(fullRes.ok).toBe(true);
    const fullJson = JSON.stringify(fullRes.ok ? fullRes.value : {});
    const fullSizeBytes = Buffer.byteLength(fullJson, 'utf8');

    // 2. Benchmark: Keyset paged first load (After M4.6: page limit 50)
    const t0Paged = performance.now();
    const pagedRes = getStage1ReviewWorkbench(container, project.id, {
      stage: 'STAGE_1',
      protocolVersionId: pvId,
      limit: 50,
    });
    const t1Paged = performance.now();
    const pagedDurationMs = t1Paged - t0Paged;
    expect(pagedRes.ok).toBe(true);
    const pagedVal = pagedRes.ok ? pagedRes.value : null;
    expect(pagedVal?.items.length).toBe(50);
    expect(pagedVal?.counts?.totalCanonical).toBe(7600);
    expect(pagedVal?.page?.totalFiltered).toBe(7600); // 7,600 screened in ALL_SCREENED
    const pagedJson = JSON.stringify(pagedVal);
    const pagedSizeBytes = Buffer.byteLength(pagedJson, 'utf8');

    // 3. Benchmark: Filter 'NEEDS_HUMAN' (After M4.6)
    const t0Filter = performance.now();
    const filterRes = getStage1ReviewWorkbench(container, project.id, {
      stage: 'STAGE_1',
      protocolVersionId: pvId,
      filter: 'NEEDS_HUMAN',
      limit: 50,
    });
    const t1Filter = performance.now();
    const filterDurationMs = t1Filter - t0Filter;
    expect(filterRes.ok).toBe(true);

    // 4. Benchmark: Search query on 7,600 records
    const t0Search = performance.now();
    const searchRes = getStage1ReviewWorkbench(container, project.id, {
      stage: 'STAGE_1',
      protocolVersionId: pvId,
      query: 'digital twin observer',
      limit: 50,
    });
    const t1Search = performance.now();
    const searchDurationMs = t1Search - t0Search;
    expect(searchRes.ok).toBe(true);

    // 5. Benchmark: Backup Creation & Verification on 7,600-record DB (target < 10s)
    const t0Backup = performance.now();
    const backupCreateRes = await createBackup(container, {
      trigger: 'MANUAL',
      notes: '7,600 Record Scale Benchmark Backup',
    });
    const t1BackupCreate = performance.now();
    expect(backupCreateRes.ok).toBe(true);

    const t0Verify = performance.now();
    const verifyRes = await verifyLatestBackup(container);
    const t1Verify = performance.now();
    expect(verifyRes.ok).toBe(true);
    expect(verifyRes.ok && verifyRes.value.integrityOk).toBe(true);
    expect(verifyRes.ok && verifyRes.value.migrationCountMatch).toBe(true);
    expect(verifyRes.ok && verifyRes.value.immutableTablesMatch).toBe(true);

    const backupCreateMs = t1BackupCreate - t0Backup;
    const backupVerifyMs = t1Verify - t0Verify;
    const totalBackupMs = t1Verify - t0Backup;
    const backupSizeBytes = backupCreateRes.ok ? backupCreateRes.value.sizeBytes : 0;

    console.log('\n================== M4.6 BENCHMARK MEASUREMENTS ==================');
    console.log(`Unpaged Full Load (Before):  ${fullDurationMs.toFixed(1)} ms | ${(fullSizeBytes / 1024).toFixed(1)} KB (${(fullSizeBytes / (1024 * 1024)).toFixed(2)} MB)`);
    console.log(`Paged First Load (After):    ${pagedDurationMs.toFixed(1)} ms | ${(pagedSizeBytes / 1024).toFixed(1)} KB`);
    console.log(`Filter Needs Human (After):  ${filterDurationMs.toFixed(1)} ms`);
    console.log(`Search Query (After):        ${searchDurationMs.toFixed(1)} ms`);
    console.log(`Backup Creation (7,600 rec): ${backupCreateMs.toFixed(1)} ms | ${(backupSizeBytes / 1024).toFixed(1)} KB`);
    console.log(`Backup Verification:         ${backupVerifyMs.toFixed(1)} ms`);
    console.log(`Total Backup + Verify:       ${(totalBackupMs / 1000).toFixed(2)} s (target < 10.0 s)`);
    console.log('=================================================================\n');

    // Invariant assertions
    expect(pagedDurationMs).toBeLessThan(1000); // First load < 1 s
    expect(pagedSizeBytes).toBeLessThan(300 * 1024); // First load < 300 KB
    expect(filterDurationMs).toBeLessThan(750); // Filter < 750 ms under full suite parallel load (typically ~90 ms)
    expect(searchDurationMs).toBeLessThan(750); // Search < 750 ms under full suite parallel load (typically ~100 ms)
    expect(totalBackupMs).toBeLessThan(10000); // Backup + verify < 10 s
  }, 90000);

  it('covers backup verification error branches and CSV row formatting branches', async () => {
    const emptyLatest = await verifyLatestBackup(container);
    expect(emptyLatest.ok).toBe(false);

    const notFoundVerify = await verifyBackup(container, 'missing-backup-id');
    expect(notFoundVerify.ok).toBe(false);

    const created = await createBackup(container, { trigger: 'MANUAL' });
    expect(created.ok).toBe(true);
    if (created.ok) {
      fs.writeFileSync(created.value.filePath, 'corrupted-not-a-sqlite-file', 'utf8');
      const failedVerify = await verifyBackup(container, created.value.id);
      expect(failedVerify.ok).toBe(false);
    }

    const rowCsv = formatStageDecisionRow({
      record_id: 'rec-1',
      title: 'Title with "quotes", commas, and\nnewlines',
      year: 2025,
      payload_json: JSON.stringify({
        criteria: {
          EC1: { status: 'VIOLATED', quote: 'A quote', reasoning: 'Reason 1' },
          EC2: { status: 'NOT_VIOLATED', quote: 'Unchecked quote', reasoning: 'Reason 2' },
        },
      }),
      quote_checks_json: JSON.stringify([
        { criterion: 'EC1', verified: true, matchType: 'EXACT' },
      ]),
      model_all_codes_json: JSON.stringify(['EC-1']),
      human_all_codes_json: JSON.stringify(['EC-2']),
      needs_human_reasons_json: JSON.stringify(['LOW_CONFIDENCE']),
      model_needs_human: 1,
      human_protocol_semver: '1.0.0',
      run_protocol_version_id: 'pv-fallback',
    });
    expect(rowCsv).toContain('"Title with ""quotes"", commas, and\nnewlines"');
    expect(rowCsv).toContain('v1.0.0');
    expect(rowCsv).toContain('pv-fallback');

    const emptyRowCsv = formatStageDecisionRow({
      record_id: 'rec-2',
      model_needs_human: null,
    });
    expect(emptyRowCsv).toContain('rec-2');
  });
});
