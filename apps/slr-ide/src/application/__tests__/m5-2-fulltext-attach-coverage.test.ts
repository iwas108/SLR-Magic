import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import {
  bulkMatchFullTextFolder,
  markFullTextNotRetrieved,
} from '../use-cases/fulltext-batch-and-oa-use-cases';
import { attachManualFullText } from '../use-cases/fulltext-manual-attach';

describe('M5.2 Full text manual attach and mark not-retrieved coverage', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m5-attach-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });

    const projRes = createProject(container, {
      name: 'M5.2 Attach Coverage Project',
      description: 'Coverage tests',
    });
    if (!projRes.ok) throw new Error('Failed to create project');
    projectId = projRes.value.id;
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it('covers manual attach validation and mark not-retrieved branches', async () => {
    const recRes = createManualRecord(container, projectId, {
      title: 'Branch Coverage Test Record',
      authors: 'Author, Test',
      year: '2025',
      doi: '10.1000/branch.test',
      venue: 'Testing',
      abstract: '',
    });
    expect(recRes.ok).toBe(true);
    if (!recRes.ok) return;

    // Missing fileName
    const badNameRes = await attachManualFullText(container, projectId, {
      recordId: 'rec_01',
      fileName: '   ',
      rawContent: 'Some valid content',
    });
    expect(badNameRes.ok).toBe(false);

    // Empty content string
    const badContentRes1 = await attachManualFullText(container, projectId, {
      recordId: 'rec_01',
      fileName: 'test.pdf',
      rawContent: '   ',
    });
    expect(badContentRes1.ok).toBe(false);

    // Empty content Buffer
    const badContentRes2 = await attachManualFullText(container, projectId, {
      recordId: 'rec_01',
      fileName: 'test.pdf',
      rawContent: Buffer.alloc(0),
    });
    expect(badContentRes2.ok).toBe(false);

    // Non-existent project for bulk folder match
    const noProjRes = await bulkMatchFullTextFolder(container, 'non_existent_proj');
    expect(noProjRes.ok).toBe(false);

    // Mark not retrieved invalid reason
    const badReasonRes = markFullTextNotRetrieved(container, projectId, {
      recordId: recRes.value.recordId!,
      reason: 'INVALID_REASON' as unknown as 'NO_ACCESS',
    });
    expect(badReasonRes.ok).toBe(false);

    // Mark not retrieved valid reason
    const goodReasonRes = markFullTextNotRetrieved(container, projectId, {
      recordId: recRes.value.recordId!,
      reason: 'NO_ACCESS',
      notes: 'No institutional subscription',
    });
    expect(goodReasonRes.ok).toBe(true);

    // Non-existent record for mark not-retrieved
    const noRecRes = markFullTextNotRetrieved(container, projectId, {
      recordId: 'non_existent_rec',
      reason: 'NO_ACCESS',
    });
    expect(noRecRes.ok).toBe(false);
  });

  it('covers validation, filter, and error branches in folder match and unpaywall', async () => {
    const { validatePdfLibraryFolderPath, acceptFolderMatchProposals } = await import(
      '../use-cases/fulltext-folder-match'
    );
    const { lookupUnpaywallForRecord, batchLookupUnpaywall } = await import(
      '../use-cases/fulltext-unpaywall'
    );

    // Path outside pdf_library
    const badPathRes = validatePdfLibraryFolderPath(container, '../../outside/folder');
    expect(badPathRes.ok).toBe(false);

    // Accept proposals on non-existent project
    const noProjAccept = await acceptFolderMatchProposals(container, 'non_existent', {
      folderPath: 'pdf_library',
      proposals: [],
    });
    expect(noProjAccept.ok).toBe(false);

    // Accept proposals with invalid path
    const badPathAccept = await acceptFolderMatchProposals(container, projectId, {
      folderPath: '../../outside/folder',
      proposals: [],
    });
    expect(badPathAccept.ok).toBe(false);

    // Accept proposals with non-existent file
    const ghostFileAccept = await acceptFolderMatchProposals(container, projectId, {
      folderPath: 'pdf_library',
      proposals: [{
        fileName: 'ghost_file_does_not_exist.pdf',
        recordId: 'rec_ghost',
        matchedBy: 'FILENAME_DOI',
      }],
    });
    expect(ghostFileAccept.ok).toBe(true);
    if (ghostFileAccept.ok) {
      expect(ghostFileAccept.value.acceptedCount).toBe(0);
    }

    // Lookup unpaywall non-existent project
    const noProjOa = await lookupUnpaywallForRecord(container, 'no_proj', { recordId: 'rec_x' });
    expect(noProjOa.ok).toBe(false);

    // Lookup unpaywall non-existent record
    const noRecOa = await lookupUnpaywallForRecord(container, projectId, { recordId: 'no_rec' });
    expect(noRecOa.ok).toBe(false);

    // Lookup unpaywall record without DOI
    const noDoiRec = createManualRecord(container, projectId, {
      title: 'No DOI Record',
      authors: 'Author, N.',
      year: '2025',
      doi: '',
      venue: 'Venue',
      abstract: '',
    });
    expect(noDoiRec.ok).toBe(true);
    if (noDoiRec.ok) {
      const recId = noDoiRec.value.recordId!;
      const noDoiLookup = await lookupUnpaywallForRecord(container, projectId, {
        recordId: recId,
        contactEmail: 'researcher@example.org',
      });
      expect(noDoiLookup.ok).toBe(false);

      // Missing contact email
      const noEmailLookup = await lookupUnpaywallForRecord(container, projectId, {
        recordId: recId,
      });
      expect(noEmailLookup.ok).toBe(false);
    }

    // Batch lookup unpaywall non-existent project
    const noProjBatch = await batchLookupUnpaywall(container, 'no_proj');
    expect(noProjBatch.ok).toBe(false);

    // Batch lookup unpaywall aborted signal
    const ac = new AbortController();
    ac.abort();
    const abortedBatch = await batchLookupUnpaywall(
      container,
      projectId,
      { contactEmail: 'test@example.org', delayMs: 0 },
      { signal: ac.signal }
    );
    expect(abortedBatch.ok).toBe(true);

    // B10: validatePdfLibraryFolderPath resolves to <repo>/pdf_library without bypass
    const origPdfRoot = process.env.SLR_PDF_ROOT;
    try {
      delete process.env.SLR_PDF_ROOT;
      const { REPO_ROOT } = await import('../use-cases/pdf-storage-config');
      const defaultDeps = { ...container, pdfLibraryDir: undefined };
      const resolvedPathRes = validatePdfLibraryFolderPath(defaultDeps);
      expect(resolvedPathRes.ok).toBe(true);
      if (resolvedPathRes.ok) {
        expect(resolvedPathRes.value).toBe(path.resolve(REPO_ROOT, 'pdf_library'));
        expect(resolvedPathRes.value.toLowerCase()).not.toContain(`${path.sep}app${path.sep}pdf_library`);
      }
    } finally {
      if (origPdfRoot) process.env.SLR_PDF_ROOT = origPdfRoot;
    }

    // A6 & A7: acceptFolderMatchProposals with methodFilter skips ambiguous and low-confidence proposals
    const ambiguousProp = {
      fileName: 'ghost.pdf',
      recordId: 'rec_ghost',
      matchedBy: 'FILENAME_DOI' as const,
      isAmbiguous: true,
      confidence: 'AMBIGUOUS' as const,
    };
    const lowConfProp = {
      fileName: 'ghost2.pdf',
      recordId: 'rec_ghost2',
      matchedBy: 'TITLE_SIMILARITY' as const,
      isAmbiguous: false,
      confidence: 'LOW_CONFIDENCE' as const,
    };
    const bulkSkipRes = await acceptFolderMatchProposals(container, projectId, {
      folderPath: 'pdf_library',
      methodFilter: 'ALL',
      proposals: [ambiguousProp, lowConfProp],
    });
    expect(bulkSkipRes.ok).toBe(true);
    if (bulkSkipRes.ok) {
      expect(bulkSkipRes.value.acceptedCount).toBe(0);
    }
  });
});

