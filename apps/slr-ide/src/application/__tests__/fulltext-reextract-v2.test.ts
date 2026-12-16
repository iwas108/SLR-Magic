import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import {
  previewReextractFullTextsV2,
  reextractFullTextsV2,
} from '../use-cases/fulltext-reextract-use-cases';
import { CURRENT_EXTRACTOR_VERSION } from '../use-cases/quote-reverification-types';

describe('Re-extract full texts v2 & Run Extractor Metadata (B4)', () => {
  let tempDir: string;
  let pdfRootDir: string;
  let container: AppContainer;
  let projectId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-reextract-test-'));
    pdfRootDir = path.join(tempDir, 'pdfs');
    fs.mkdirSync(pdfRootDir, { recursive: true });
    process.env.SLR_PDF_ROOT = tempDir;

    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });

    const proj = createProject(container, {
      name: 'Fulltext Re-extract Test',
      description: 'Testing B4 project-level re-extraction',
    });
    if (!proj.ok) throw new Error('Failed to create project');
    projectId = proj.value.id;
  });

  afterEach(() => {
    container.close();
    delete process.env.SLR_PDF_ROOT;
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  function seedFile(fileId: string, relPath: string, v1Text?: string, v2Text?: string) {
    const now = new Date().toISOString();
    const diskPath = path.join(tempDir, relPath);
    fs.mkdirSync(path.dirname(diskPath), { recursive: true });
    fs.writeFileSync(diskPath, 'dummy pdf binary');

    container.sqlite
      .prepare('INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, created_at, updated_at) VALUES (?, ?, ?, ?, 2024, \'Author\', \'Venue\', ?, ?, ?)')
      .run(`rec-${fileId}`, projectId, `Paper ${fileId}`, `paper ${fileId}`, `10.1234/${fileId}`, now, now);

    container.sqlite
      .prepare('INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 1024, 1, \'MANUAL\', ?)')
      .run(fileId, projectId, `rec-${fileId}`, relPath, `${fileId}.pdf`, `sha-${fileId}`, now);

    container.sqlite
      .prepare('INSERT INTO retrieval_events (id, project_id, record_id, status, source, file_id, detail_json, created_at) VALUES (?, ?, ?, \'RETRIEVED\', \'MANUAL\', ?, \'{}\', ?)')
      .run(`evt-${fileId}`, projectId, `rec-${fileId}`, fileId, now);

    container.sqlite
      .prepare('INSERT INTO file_checks (id, project_id, file_id, status, reasons_json, matched_rule, settings_json, settings_hash, checked_at) VALUES (?, ?, ?, \'OK\', \'[]\', \'DOI\', \'{}\', \'hash\', ?)')
      .run(`chk-${fileId}`, projectId, fileId, now);

    if (v1Text) {
      container.sqlite
        .prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 1, ?, ?, ?)')
        .run(`${fileId}-p1-v1`, projectId, fileId, v1Text, v1Text, now);
    }
    if (v2Text) {
      container.sqlite
        .prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 2, ?, ?, ?)')
        .run(`${fileId}-p1-v2`, projectId, fileId, v2Text, v2Text, now);
    }
  }

  it('previews attached files needing v2 extraction', async () => {
    seedFile('f1', 'pdfs/f1.pdf', 'v1 text only');
    seedFile('f2', 'pdfs/f2.pdf', 'v1 text', 'v2 text already');

    const previewRes = await previewReextractFullTextsV2(container, projectId);
    expect(previewRes.ok).toBe(true);
    if (!previewRes.ok) return;

    expect(previewRes.value.totalAttachedFiles).toBe(2);
    expect(previewRes.value.filesNeedingV2).toBe(1);
    expect(previewRes.value.filesAlreadyV2).toBe(1);
    expect(previewRes.value.needingV2Files).toEqual([
      { fileId: 'f1', recordId: 'rec-f1', fileName: 'f1.pdf' },
    ]);
  });

  it('is insert-only and idempotent across executions', async () => {
    seedFile('f1', 'pdfs/f1.pdf', 'v1 text only');
    seedFile('f2', 'pdfs/f2.pdf', 'v1 text', 'v2 text already');

    const mockExtractor = async () => ({
      pages: [{ pageNumber: 1, textRaw: 'Newly extracted v2 page text.' }],
    });

    const run1 = await reextractFullTextsV2({ ...container, extractPdfPages: mockExtractor }, projectId);
    expect(run1.ok).toBe(true);
    if (!run1.ok) return;
    expect(run1.value.totalFiles).toBe(2);
    expect(run1.value.reextractedCount).toBe(1);
    expect(run1.value.skippedCount).toBe(1);

    const v1Texts = container.fulltexts.listFileTextsByFile(projectId, 'f1', 1);
    expect(v1Texts).toHaveLength(1);
    expect(v1Texts[0]?.textRaw).toBe('v1 text only');

    const v2Texts = container.fulltexts.listFileTextsByFile(projectId, 'f1', CURRENT_EXTRACTOR_VERSION);
    expect(v2Texts).toHaveLength(1);
    expect(v2Texts[0]?.textRaw).toBe('Newly extracted v2 page text.');

    const run2 = await reextractFullTextsV2({ ...container, extractPdfPages: mockExtractor }, projectId);
    expect(run2.ok).toBe(true);
    if (!run2.ok) return;
    expect(run2.value.reextractedCount).toBe(0);
    expect(run2.value.skippedCount).toBe(2);

    const events = container.auditEvents.listByProject(projectId);
    expect(events.filter((e) => e.eventType === 'FULLTEXT_REEXTRACTED_V2').length).toBeGreaterThanOrEqual(1);
  });

  it('stores and retrieves extractorVersion in run metadata', async () => {
    const pv = await seedProtocolFromDocs(container, projectId);
    if (!pv.ok) throw new Error('Protocol seed failed');
    const runId = 'test-run-meta';
    const now = new Date().toISOString();
    container.sqlite
      .prepare('INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, status, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, total_jobs, prompt_sha256, schema_sha256, created_at) VALUES (?, ?, ?, \'STAGE_2\', \'PILOT\', \'COMPLETED\', \'MOCK\', \'mock-model\', \'LOW\', 1, 0, 10, 1, \'psha\', \'ssha\', ?)')
      .run(runId, projectId, pv.value.id, now);

    container.auditEvents.insertProjectScoped(projectId, {
      id: 'audit-run-meta', eventType: 'RUN_STARTED', entityType: 'run', entityId: runId,
      payloadJson: JSON.stringify({ stage: 'STAGE_2', extractorVersion: CURRENT_EXTRACTOR_VERSION }),
      createdAt: now,
    });

    const run = container.screening.findRunById(projectId, runId);
    expect(run?.extractorVersion).toBe(CURRENT_EXTRACTOR_VERSION);
    const found = container.screening.listRuns(projectId).find((r) => r.id === runId);
    expect(found?.extractorVersion).toBe(CURRENT_EXTRACTOR_VERSION);
  });

  it('records v1 vs v2 file counts per run and in preview for a mixed project (Item 7)', async () => {
    const { freezeProtocol } = await import('../use-cases/protocol-use-cases');
    const { previewStage1Run } = await import('../use-cases/run-preview-use-cases');
    const { startStage1Run } = await import('../use-cases/run-use-cases');

    const pv = await seedProtocolFromDocs(container, projectId);
    if (!pv.ok) throw new Error('Protocol seed failed');
    const frozen = freezeProtocol(container, projectId, pv.value.id);
    if (!frozen.ok) throw new Error('Protocol freeze failed');

    // Seed 2 files: f1 has only v1 text, f2 has v1 and v2 text
    seedFile('f1', 'pdfs/f1.pdf', 'v1 text only for f1');
    seedFile('f2', 'pdfs/f2.pdf', 'v1 text for f2', 'v2 text for f2');

    // Mark both records as Stage 1 Human INCLUDE so they are in scope for Stage 2
    const now = new Date().toISOString();
    for (const recId of ['rec-f1', 'rec-f2']) {
      container.screening.insertHumanDecision(projectId, {
        id: `hd-${recId}`, projectId, protocolVersionId: pv.value.id, recordId: recId,
        stage: 'STAGE_1', mode: 'STANDARD', sampleId: null, decision: 'INCLUDE', primaryCode: 'NONE',
        allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
        rationale: 'Included for Stage 2 test', createdAt: now,
      });
    }

    const previewRes = await previewStage1Run(container, projectId, {
      stage: 'STAGE_2', protocolVersionId: pv.value.id, provider: 'MOCK',
      modelId: 'mock-stage2', thinkingLevel: 'LOW', targetScope: 'ALL_UNSCREENED',
    });
    expect(previewRes.ok).toBe(true);
    if (!previewRes.ok) return;
    expect(previewRes.value.targetRecordCount).toBe(2);
    expect(previewRes.value.extractorV1FilesCount).toBe(1);
    expect(previewRes.value.extractorV2FilesCount).toBe(1);

    const startRes = await startStage1Run(container, projectId, {
      stage: 'STAGE_2', protocolVersionId: pv.value.id, runKind: 'PILOT', provider: 'MOCK',
      modelId: 'mock-stage2', thinkingLevel: 'LOW', concurrency: 1, minDelayMs: 0,
      budgetCapUsd: 0, targetScope: 'ALL_UNSCREENED',
    });
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;

    const run = container.screening.findRunById(projectId, startRes.value.id);
    expect(run?.extractorVersion).toBe(CURRENT_EXTRACTOR_VERSION);
    expect(run?.extractorV1FilesCount).toBe(1);
    expect(run?.extractorV2FilesCount).toBe(1);
  });

  it('normalizes textNorm with normalizeTextForQuoteMatch in reextractFullTextsV2 and stamps extractorVersion=2 on new ingests (Item 9)', async () => {
    const { storeFullTextFile } = await import('../use-cases/fulltext-ingest');
    const { normalizeTextForQuoteMatch } = await import('@/domain/screening/quote-verifier');

    seedFile('f1', 'pdfs/f1.pdf', 'v1 text only');
    const rawWithLigaturesAndSmartQuotes = 'The “real-\ntime” ﬁnding costs 10—20 units.';
    const runRes = await reextractFullTextsV2(
      { ...container, extractPdfPages: async () => ({ pages: [{ pageNumber: 1, textRaw: rawWithLigaturesAndSmartQuotes }], extractorVersion: 2 }) },
      projectId
    );
    expect(runRes.ok).toBe(true);
    const v2Pages = container.fulltexts.listFileTextsByFile(projectId, 'f1', 2);
    expect(v2Pages).toHaveLength(1);
    expect(v2Pages[0]?.textNorm).toBe(normalizeTextForQuoteMatch(rawWithLigaturesAndSmartQuotes));

    const now = new Date().toISOString();
    container.sqlite
      .prepare('INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, created_at, updated_at) VALUES (?, ?, ?, ?, 2024, \'Author\', \'Venue\', ?, ?, ?)')
      .run('rec-ingest', projectId, 'Ingest Paper', 'ingest paper', '10.1234/ingest', now, now);

    const stored = await storeFullTextFile(container, {
      projectId, recordId: 'rec-ingest', fileName: 'ingest.pdf', relativePath: 'pdfs/ingest.pdf',
      matchedBy: 'MANUAL', source: 'MANUAL', rawContent: Buffer.from('%PDF-1.4 dummy'),
      preExtracted: { pageCount: 1, metadataDoi: null, pages: [{ pageNumber: 1, textRaw: 'Extracted PDF page text for ingest check.' }], extractorVersion: 2 },
    });
    expect(stored.ok).toBe(true);
    if (!stored.ok) return;
    const ingestedPages = container.fulltexts.listFileTextsByFile(projectId, stored.value.file.id, 2);
    expect(ingestedPages.length).toBeGreaterThanOrEqual(1);
    expect(ingestedPages[0]?.extractorVersion).toBe(2);
  });

  it('reports per-file v1 vs v2 word-token counts, >20-letter tokens, and flags outliers (Item 11)', async () => {
    const twentyWords = Array.from({ length: 20 }, (_, i) => `word${i + 1}`).join(' ');
    seedFile('f-normal', 'pdfs/f-normal.pdf', twentyWords);
    seedFile('f-fewer', 'pdfs/f-fewer.pdf', twentyWords);
    seedFile('f-long', 'pdfs/f-long.pdf', twentyWords);

    const res = await reextractFullTextsV2(
      {
        ...container,
        extractPdfPages: async (absPath) => {
          if (absPath.endsWith('f-fewer.pdf')) {
            return { pages: [{ pageNumber: 1, textRaw: Array.from({ length: 15 }, (_, i) => `word${i + 1}`).join(' ') }] };
          }
          if (absPath.endsWith('f-long.pdf')) {
            const longWords = ['supercalifragilisticexpialidociousA', 'supercalifragilisticexpialidociousB', 'supercalifragilisticexpialidociousC', 'supercalifragilisticexpialidociousD'];
            return { pages: [{ pageNumber: 1, textRaw: [...longWords, ...Array.from({ length: 16 }, (_, i) => `word${i + 1}`)].join(' ') }] };
          }
          return { pages: [{ pageNumber: 1, textRaw: twentyWords }] };
        },
      },
      projectId
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.fileReports).toHaveLength(3);
    expect(res.value.outliers).toHaveLength(2);
    expect(res.value.fileReports.find((r) => r.fileId === 'f-normal')?.isOutlier).toBe(false);
    expect(res.value.outliers.find((r) => r.fileId === 'f-fewer')?.outlierReasons).toContain('fewer_tokens_gt_5pct');
    expect(res.value.outliers.find((r) => r.fileId === 'f-long')?.outlierReasons).toContain('long_tokens_gt_3');
  });

  it('supports batching via offset/limit and reports failure reasons (Item 8)', async () => {
    seedFile('f-ok', 'pdfs/f-ok.pdf', 'v1 text');
    seedFile('f-missing', 'pdfs/f-missing.pdf', 'v1 text');
    fs.unlinkSync(path.join(tempDir, 'pdfs/f-missing.pdf'));
    seedFile('f-empty', 'pdfs/f-empty.pdf', 'v1 text');
    seedFile('f-err', 'pdfs/f-err.pdf', 'v1 text');

    const deps = {
      ...container,
      extractPdfPages: async (absPath: string) => {
        if (absPath.endsWith('f-empty.pdf')) return { pages: [] };
        if (absPath.endsWith('f-err.pdf')) throw new Error('corrupted PDF');
        return { pages: [{ pageNumber: 1, textRaw: 'Valid extracted text.' }] };
      },
    };
    const batch1 = await reextractFullTextsV2(deps, projectId, { offset: 0, limit: 2 });
    const batch2 = await reextractFullTextsV2(deps, projectId, { offset: 2, limit: 2 });
    expect(batch1.ok && batch2.ok).toBe(true);
    if (!batch1.ok || !batch2.ok) return;
    expect(batch1.value.totalFiles).toBe(4);
    expect(batch1.value.processedCount).toBe(2);
    const allFailures = [...batch1.value.failures, ...batch2.value.failures];
    expect(allFailures).toHaveLength(3);
    expect(allFailures.find((f) => f.fileId === 'f-missing')?.reason).toBe('missing on disk');
    expect(allFailures.find((f) => f.fileId === 'f-empty')?.reason).toBe('no text layer');
    expect(allFailures.find((f) => f.fileId === 'f-err')?.reason).toBe('extraction error');
  });
});
