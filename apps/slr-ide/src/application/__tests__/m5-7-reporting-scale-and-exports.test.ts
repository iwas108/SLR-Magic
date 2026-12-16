import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppContainer } from '@/infra/container';
import { createContainer } from '@/infra/container';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import {
  exportDeduplicationLog,
  exportEvidenceQuotes,
  exportMethodsLog,
  exportRmnSynthesis,
  exportScreeningLong,
  exportSearchAndImportLog,
  exportValidationResults,
  getPrismaFlowDiagram,
  getPrismaFlowPdf,
  getReplicationBundle,
  assertReplicationBundleSecurity,
} from '../use-cases/reporting-use-cases';

describe('M5.7 Reporting scale at 7,598 records, synthesis exports, and replication bundle', () => {
  let container: AppContainer;
  const projectId = 'proj-m5-7-scale';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    container.projects.insert({
      id: projectId,
      name: 'Digital Twin Scale Project',
      description: 'PRISMA 2020 Reporting Scale Benchmark (7,598 records)',
      createdAt: container.clock.nowIso(),
      updatedAt: container.clock.nowIso(),
    });
    seedProtocolFromDocs(container, projectId);
  });

  afterEach(() => {
    container.close();
  });

  it('loads PRISMA 2020 flow from SQL at 7,598 records in under 150ms', () => {
    const now = container.clock.nowIso();
    const totalRecords = 7598;

    // 1. Insert Search & Import Batch with automation removals
    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO searches (id, project_id, source_db, search_arm, prisma_column, platform_interface, search_date, hits_reported, created_at)
         VALUES ('s-ieee', ?, 'IEEE Xplore', 'S1', 'DATABASES', 'IEEE Advanced', '2026-10-01', 5000, ?)`
      )
      .run(projectId, now);

    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO searches (id, project_id, source_db, search_arm, prisma_column, platform_interface, search_date, hits_reported, created_at)
         VALUES ('s-cab', ?, 'CAB Abstracts', 'S1', 'DATABASES', 'CAB Direct', '2026-10-01', 2000, ?)`
      )
      .run(projectId, now);

    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO import_batches (id, project_id, search_id, format, file_name, file_sha256, rows_in_file, rows_invalid, rows_dup_within_file, rows_dup_existing, rows_inserted, automation_removed_count, automation_removed_reason, other_removed_count, created_at)
         VALUES ('b-ieee', ?, 's-ieee', 'IEEE_CSV', 'ieee_export.csv', 'sha_ieee', 5000, 0, 0, 0, 2377, 2623, 'AUTOMATION_DATE_LIMIT', 0, ?)`
      )
      .run(projectId, now);

    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO import_batches (id, project_id, search_id, format, file_name, file_sha256, rows_in_file, rows_invalid, rows_dup_within_file, rows_dup_existing, rows_inserted, automation_removed_count, automation_removed_reason, other_removed_count, created_at)
         VALUES ('b-cab', ?, 's-cab', 'CAB_CSV', 'cab_export.csv', 'sha_cab', 1000, 0, 0, 0, 531, 469, 'AUTOMATION_LANGUAGE_FILTER', 0, ?)`
      )
      .run(projectId, now);

    // 2. Batch insert 7,598 records using a transaction for instant setup
    const insertSourceRow = container.dbHandle.sqlite.prepare(
      `INSERT INTO source_rows (id, project_id, batch_id, row_index, raw_title, raw_row_json, created_at)
       VALUES (?, ?, 'b-ieee', ?, ?, '{}', ?)`
    );

    const insertRec = container.dbHandle.sqlite.prepare(
      `INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, primary_study_record_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const insertSource = container.dbHandle.sqlite.prepare(
      `INSERT INTO record_sources (id, project_id, batch_id, source_row_id, record_id, status, created_at)
       VALUES (?, ?, 'b-ieee', ?, ?, 'PRIMARY', ?)`
    );

    container.dbHandle.sqlite.transaction(() => {
      for (let i = 1; i <= totalRecords; i++) {
        const recId = `rec-${i}`;
        const rowId = `row-${i}`;
        const studyGroup = i === 2 ? 'rec-1' : null;
        insertSourceRow.run(rowId, projectId, i, `Record Title ${i}`, now);
        insertRec.run(
          recId,
          projectId,
          `Record Title ${i}`,
          `record title ${i}`,
          2024,
          'Test Author',
          'Test Conference',
          `10.1000/dt.${i}`,
          studyGroup,
          now,
          now
        );
        insertSource.run(`src-${i}`, projectId, rowId, recId, now);
      }
    })();

    // 3. Measure PRISMA flow query execution time at scale
    // Warm-up call to eliminate JIT/v8 compilation overhead under heavy test-runner load
    getPrismaFlowDiagram(container, projectId);
    const startTime = performance.now();
    const result = getPrismaFlowDiagram(container, projectId);
    const durationMs = performance.now() - startTime;

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Verify scale performance (< 150 ms target)
    expect(durationMs).toBeLessThan(150);

    // Verify computed metrics
    expect(result.value.metrics.databaseRecordsScreened).toBe(totalRecords);
    expect(result.value.metrics.databaseAutomationRemoved).toBe(3092);
    expect(result.value.metrics.databaseAutomationBreakdown).toHaveLength(2);
    expect(result.value.svg).toContain('<svg');
  });

  it('generates all individual synthesis exports with publication-ready schemas', () => {
    // 1. Search and import log
    const searchLog = exportSearchAndImportLog(container, projectId);
    expect(searchLog.ok).toBe(true);
    if (searchLog.ok) {
      expect(searchLog.value.fileName).toContain('search_and_import_log.csv');
      expect(searchLog.value.csv).toContain('Search_ID,Source_Database,Search_Arm');
    }

    // 2. Deduplication log
    const dedupeLog = exportDeduplicationLog(container, projectId);
    expect(dedupeLog.ok).toBe(true);
    if (dedupeLog.ok) {
      expect(dedupeLog.value.fileName).toContain('deduplication_log.csv');
      expect(dedupeLog.value.csv).toContain('Record_ID,Identification_Arm,Title,Year,DOI,Matched_By,Status');
    }

    // 3. Screening long
    const screeningLong = exportScreeningLong(container, projectId);
    expect(screeningLong.ok).toBe(true);
    if (screeningLong.ok) {
      expect(screeningLong.value.fileName).toContain('screening_long.csv');
      expect(screeningLong.value.csv).toContain('Record_ID,Identification_Arm,Title,Authors,Year,DOI');
    }

    // 4. Evidence quotes
    const quotes = exportEvidenceQuotes(container, projectId);
    expect(quotes.ok).toBe(true);
    if (quotes.ok) {
      expect(quotes.value.fileName).toContain('evidence_quotes.csv');
      expect(quotes.value.csv).toContain('Record_ID');
    }

    // 5. RMN synthesis
    const rmn = exportRmnSynthesis(container, projectId);
    expect(rmn.ok).toBe(true);
    if (rmn.ok) {
      expect(rmn.value.fileName).toContain('rmn_synthesis.csv');
      expect(rmn.value.csv).toContain('Study_ID,Record_ID,Title,Year,DOI,Authors,Venue,Status_Latency');
    }

    // 6. Validation results
    const validation = exportValidationResults(container, projectId);
    expect(validation.ok).toBe(true);
    if (validation.ok) {
      expect(validation.value.fileName).toContain('validation_results.csv');
      expect(validation.value.csv).toContain('Category,Metric,Cohort,N,K,Estimate');
    }

    // 7. Methods log
    const methods = exportMethodsLog(container, projectId);
    expect(methods.ok).toBe(true);
    if (methods.ok) {
      expect(methods.value.fileName).toContain('methods_log.json');
      const parsed = JSON.parse(methods.value.json);
      expect(parsed).toHaveProperty('stages');
      expect(parsed).toHaveProperty('methodsLog');
    }
  });

  it('builds replication bundle archive with prompts, schemas, codebook, manifest, and strict security guards', async () => {
    const pdfRes = await getPrismaFlowPdf(container, projectId);
    expect(pdfRes.ok).toBe(true);
    if (pdfRes.ok) {
      expect(Buffer.from(pdfRes.value.pdfBytes.slice(0, 5)).toString('ascii')).toBe('%PDF-');
    }
    const missingPdfRes = await getPrismaFlowPdf(container, 'missing-proj');
    expect(missingPdfRes.ok).toBe(false);

    const bundleRes = await getReplicationBundle(container, projectId);
    expect(bundleRes.ok).toBe(true);
    if (!bundleRes.ok) return;

    const { manifest, bundleFiles, bundleFileEncodings } = bundleRes.value;

    // 1. Manifest verification
    expect(manifest.projectId).toBe(projectId);
    expect(manifest.manifestVersion).toBe('1.0');
    expect(manifest.files.length).toBeGreaterThan(5);

    // Every file in bundleFiles is listed in manifest with correct SHA-256
    for (const file of manifest.files) {
      expect(bundleFiles).toHaveProperty(file.path);
      expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(file.sizeBytes).toBeGreaterThan(0);
    }

    // 2. Contains active protocol prompts, schemas, codebook, SVG and vector PDF (never PNG)
    expect(bundleFiles['protocol/protocol_hashes.json']).toBeDefined();
    expect(bundleFiles['protocol/stage1_system.md']).toBeDefined();
    expect(bundleFiles['protocol/stage1_schema.json']).toBeDefined();
    expect(Object.keys(bundleFiles).some((k) => k.startsWith('protocol/codebook_v'))).toBe(true);
    expect(bundleFiles['prisma_2020_flow.svg']).toBeDefined();
    expect(bundleFiles['prisma_2020_flow.pdf']).toBeDefined();
    expect(bundleFiles['prisma_2020_flow.png']).toBeUndefined();
    expect(bundleFileEncodings['prisma_2020_flow.pdf']).toBe('base64');
    const pdfBytes = Buffer.from(bundleFiles['prisma_2020_flow.pdf']!, 'base64');
    expect(pdfBytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    const pdfManifestEntry = manifest.files.find((f) => f.path === 'prisma_2020_flow.pdf');
    expect(pdfManifestEntry?.sizeBytes).toBe(pdfBytes.byteLength);
    expect(pdfManifestEntry?.sha256).toBe(crypto.createHash('sha256').update(pdfBytes).digest('hex'));
    expect(bundleFiles['replication_manifest.json']).toBeDefined();

    // 3. Security Assertions: no PDFs, no binary data, no API keys, no researcher email
    assertReplicationBundleSecurity(bundleFiles, 'researcher@university.edu');

    // 4. Test that assertReplicationBundleSecurity detects and prevents copyright or credential leaks
    expect(() => {
      assertReplicationBundleSecurity({
        ...bundleFiles,
        'papers/study1.pdf': '%PDF-1.4 binary content',
      });
    }).toThrow(/must never contain PDF files/);

    expect(() => {
      assertReplicationBundleSecurity({
        ...bundleFiles,
        'leak.txt': '%PDF-1.7 start of pdf',
      });
    }).toThrow(/binary PDF content detected/);

    expect(() => {
      assertReplicationBundleSecurity({
        ...bundleFiles,
        'config.txt': 'AIzaSyD-1234567890abcdefghijklmnopqrstuv',
      });
    }).toThrow(/potential API key or secret detected/);

    expect(() => {
      assertReplicationBundleSecurity(
        {
          ...bundleFiles,
          'settings_export.txt': 'Contact author: test.researcher@lab.edu',
        },
        'test.researcher@lab.edu'
      );
    }).toThrow(/researcher email detected/);
  });
});
