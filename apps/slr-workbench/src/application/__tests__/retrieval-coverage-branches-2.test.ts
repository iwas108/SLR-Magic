import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { SimulatedPdfishClient } from '@/test-support/retrieval/simulated-pdfish-client';
import { createProject } from '@/application/use-cases/project-use-cases';
import { importPdfishRecords, updatePdfishConfig } from '@/application/use-cases/fulltext-pdfish';
import { acceptFolderMatchProposals } from '@/application/use-cases/fulltext-folder-match';
import { getFullTextWorkbench } from '@/application/use-cases/fulltext-use-cases';

describe('Retrieval Additional Branch Coverage Tests', () => {
  let tempDir: string;
  let container: AppContainer;
  let simulatedClient: SimulatedPdfishClient;
  let projectId: string;
  const recId = '01JREC00000000000000000099';

  let origPdfRoot: string | undefined;

  beforeAll(async () => {
    origPdfRoot = process.env.SLR_PDF_ROOT;
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-retrieval-cov2-'));
    process.env.SLR_PDF_ROOT = tempDir;
    simulatedClient = new SimulatedPdfishClient();
    const libDir = path.join(tempDir, 'pdf_library');
    fs.mkdirSync(libDir, { recursive: true });
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
      pdfLibraryDir: libDir,
      pdfishClient: simulatedClient,
    });

    const proj = createProject(container, { name: 'Cov Project 2' });
    if (!proj.ok) throw new Error('Project creation failed');
    projectId = proj.value.id;
    updatePdfishConfig(container, { enabled: true });

    const now = new Date().toISOString();
    container.sqlite.prepare(`
      INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, doi_norm, created_at, updated_at)
      VALUES (?, ?, 'Title 99', 'title 99', 2024, 'Author', 'Venue', '10.1000/99', '10.1000/99', ?, ?)
    `).run(recId, projectId, now, now);
  });

  afterAll(() => {
    if (origPdfRoot) process.env.SLR_PDF_ROOT = origPdfRoot;
    else delete process.env.SLR_PDF_ROOT;
    try { container.close(); } catch { /* ignore */ }
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  it('covers importPdfishRecords missing record and download error with onProgress', async () => {
    let progressTicks = 0;
    // 1. Missing record in project
    const res1 = await importPdfishRecords(
      container,
      projectId,
      { recordIds: ['non-existent-rec'] },
      {
        onProgress: () => { progressTicks += 1; },
      }
    );
    expect(res1.ok).toBe(true);
    expect(progressTicks).toBe(1);

    // 2. Download throws error
    simulatedClient.downloadPdf = async () => {
      throw new Error('Connection reset by peer');
    };
    const res2 = await importPdfishRecords(
      container,
      projectId,
      { recordIds: [recId] },
      {
        onProgress: () => { progressTicks += 1; },
      }
    );
    expect(res2.ok).toBe(true);
    expect(progressTicks).toBe(2);
    if (res2.ok) {
      expect(res2.value.errors.length).toBe(1);
      expect(res2.value.errors[0]?.reason).toContain('Connection reset');
    }
  });

  it('covers acceptFolderMatchProposals filter branches and non-existent files', async () => {
    let progressTicks = 0;
    const res = await acceptFolderMatchProposals(
      container,
      projectId,
      {
        folderPath: undefined,
        methodFilter: 'DOI',
        proposals: [
          // Ambiguous item with filter
          { fileName: 'ambig.pdf', recordId: recId, isAmbiguous: true, matchedBy: 'FILENAME_DOI' },
          // TITLE_SIMILARITY with DOI filter
          { fileName: 'title.pdf', recordId: recId, matchedBy: 'TITLE_SIMILARITY' },
          // Missing file on disk
          { fileName: 'missing.pdf', recordId: recId, matchedBy: 'FILENAME_DOI' },
        ],
      },
      {
        onProgress: () => { progressTicks += 1; },
      }
    );
    expect(res.ok).toBe(true);
    expect(progressTicks).toBe(3);

    // Also test methodFilter: 'TITLE_SIMILARITY' skipping FILENAME_DOI
    let ticks2 = 0;
    const res2 = await acceptFolderMatchProposals(
      container,
      projectId,
      {
        folderPath: undefined,
        methodFilter: 'TITLE_SIMILARITY',
        proposals: [
          { fileName: 'doi-match.pdf', recordId: recId, matchedBy: 'FILENAME_DOI' },
        ],
      },
      {
        onProgress: () => { ticks2 += 1; },
      }
    );
    expect(res2.ok).toBe(true);
    expect(ticks2).toBe(1);
  });

  it('populates hygiene and pageCount for both selected and unselected visible items in getFullTextWorkbench', () => {
    const recA = '01JREC0000000000000000000A';
    const recB = '01JREC0000000000000000000B';
    const now = new Date().toISOString();

    container.sqlite.prepare(`
      INSERT OR REPLACE INTO records (id, project_id, title, title_norm, year, authors, venue, doi, doi_norm, created_at, updated_at)
      VALUES (?, ?, 'Title A', 'title a', 2024, 'Author A', 'Venue', '10.1000/a', '10.1000/a', ?, ?),
             (?, ?, 'Title B', 'title b', 2024, 'Author B', 'Venue', '10.1000/b', '10.1000/b', ?, ?)
    `).run(recA, projectId, now, now, recB, projectId, now, now);

    const fileA = '01JFILE000000000000000000A';
    const fileB = '01JFILE000000000000000000B';

    container.sqlite.prepare(`
      INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at)
      VALUES (?, ?, ?, 'pdfs/a.pdf', 'a.pdf', 'shaA', 1024, 2, 'MANUAL', ?),
             (?, ?, ?, 'pdfs/b.pdf', 'b.pdf', 'shaB', 2048, 5, 'MANUAL', ?)
    `).run(fileA, projectId, recA, now, fileB, projectId, recB, now);

    container.sqlite.prepare(`
      INSERT INTO retrieval_events (id, project_id, record_id, status, source, file_id, detail_json, created_at)
      VALUES ('evA', ?, ?, 'RETRIEVED', 'MANUAL', ?, '{}', ?),
             ('evB', ?, ?, 'RETRIEVED', 'MANUAL', ?, '{}', ?)
    `).run(projectId, recA, fileA, now, projectId, recB, fileB, now);

    const longTextA = 'word '.repeat(1050);
    const longTextB = 'sample '.repeat(1200);

    container.sqlite.prepare(`
      INSERT INTO file_texts (id, project_id, file_id, page_number, text_raw, text_norm, extractor_version, created_at)
      VALUES ('txtA1', ?, ?, 1, ?, ?, 1, ?),
             ('txtB1', ?, ?, 1, ?, ?, 1, ?)
    `).run(projectId, fileA, longTextA, longTextA.toLowerCase(), now, projectId, fileB, longTextB, longTextB.toLowerCase(), now);

    const wbRes = getFullTextWorkbench(container, projectId, { filter: 'ALL_ATTACHED', selectedRecordId: recA });
    expect(wbRes.ok).toBe(true);
    if (!wbRes.ok) return;

    const itemA = wbRes.value.items.find((i) => i.record.id === recA);
    const itemB = wbRes.value.items.find((i) => i.record.id === recB);

    expect(itemA).toBeDefined();
    expect(itemB).toBeDefined();

    // Verify selected item A
    expect(itemA?.retrieval.activeFile?.pageCount).toBe(2);
    expect(itemA?.retrieval.hygiene?.pageCount).toBe(1);
    expect(itemA?.retrieval.hygiene?.isShortText).toBe(false);
    expect(itemA?.retrieval.hygiene?.flags).toEqual([]);

    // Verify unselected item B: must NOT be flagged as short or 0 pages!
    expect(itemB?.retrieval.activeFile?.pageCount).toBe(5);
    expect(itemB?.retrieval.hygiene?.pageCount).toBe(1);
    expect(itemB?.retrieval.hygiene?.isShortText).toBe(false);
    expect(itemB?.retrieval.hygiene?.flags).toEqual([]);
  });
});
