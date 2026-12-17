import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createContainer } from '@/infra/container';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { attachManualFullText } from '@/application/use-cases/fulltext-use-cases';
import {
  assertIsolatedPdfRootConfigured,
  findRepoRoot,
  isTestRunnerActive,
  logResolvedPdfRootOnce,
  persistRawContent,
  REPO_ROOT,
} from '@/application/use-cases/pdf-storage-config';

describe('PDF storage and safe manual-upload', () => {
  let tmpDir: string;
  let origPdfRoot: string | undefined;

  beforeAll(() => {
    origPdfRoot = process.env.SLR_PDF_ROOT;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-pdf-manual-test-'));
    process.env.SLR_PDF_ROOT = tmpDir;
  });

  afterAll(() => {
    vi.restoreAllMocks();
    if (origPdfRoot !== undefined) {
      process.env.SLR_PDF_ROOT = origPdfRoot;
    } else {
      delete process.env.SLR_PDF_ROOT;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('persistRawContent refuses when PLAYWRIGHT=1 and SLR_PDF_ROOT is not set', () => {
    const savedPw = process.env.PLAYWRIGHT;
    const savedRoot = process.env.SLR_PDF_ROOT;
    process.env.PLAYWRIGHT = '1';
    delete process.env.SLR_PDF_ROOT;

    try {
      const res = persistRawContent('pdfs/test.pdf', Buffer.from('%PDF-1.4'));
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain('without SLR_PDF_ROOT');
      }
    } finally {
      if (savedPw !== undefined) process.env.PLAYWRIGHT = savedPw;
      else delete process.env.PLAYWRIGHT;
      if (savedRoot !== undefined) process.env.SLR_PDF_ROOT = savedRoot;
    }
  });

  it('persistRawContent refuses when VITEST is set and SLR_PDF_ROOT is not set', () => {
    const savedRoot = process.env.SLR_PDF_ROOT;
    delete process.env.SLR_PDF_ROOT;

    try {
      const res = persistRawContent('pdfs/test.pdf', Buffer.from('%PDF-1.4'));
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain('PDF operations forbidden under test without SLR_PDF_ROOT');
      }
    } finally {
      if (savedRoot !== undefined) process.env.SLR_PDF_ROOT = savedRoot;
    }
  });

  it('treats empty VITEST="" with PLAYWRIGHT unset as non-test and allows PDF operations without SLR_PDF_ROOT', () => {
    const savedVitest = process.env.VITEST;
    const savedPw = process.env.PLAYWRIGHT;
    const savedRoot = process.env.SLR_PDF_ROOT;
    process.env.VITEST = '';
    delete process.env.PLAYWRIGHT;
    delete process.env.SLR_PDF_ROOT;

    try {
      expect(isTestRunnerActive()).toBe(false);
      expect(assertIsolatedPdfRootConfigured()).toBeNull();
    } finally {
      if (savedVitest !== undefined) process.env.VITEST = savedVitest;
      else delete process.env.VITEST;
      if (savedPw !== undefined) process.env.PLAYWRIGHT = savedPw;
      else delete process.env.PLAYWRIGHT;
      if (savedRoot !== undefined) process.env.SLR_PDF_ROOT = savedRoot;
      else delete process.env.SLR_PDF_ROOT;
    }
  });

  it('resolves repo root by walking up to package.json and .git, even from another working directory', () => {
    const origCwd = process.cwd();
    const expectedRoot = REPO_ROOT;

    try {
      // Switch working directory to OS temp dir
      process.chdir(os.tmpdir());

      // findRepoRoot() without arguments walks up from module dir, NOT process.cwd()
      const resolved = findRepoRoot();
      expect(path.resolve(resolved)).toBe(path.resolve(expectedRoot));
      expect(fs.existsSync(path.join(resolved, 'package.json'))).toBe(true);
      expect(fs.existsSync(path.join(resolved, '.git'))).toBe(true);
    } finally {
      process.chdir(origCwd);
    }
  });

  it('resolves repo root via process.cwd() fallback when startDir is a virtual Turbopack path (/ROOT/...)', () => {
    const resolved = findRepoRoot('/ROOT/app/src/application/use-cases');
    expect(path.resolve(resolved)).toBe(path.resolve(REPO_ROOT));
    expect(fs.existsSync(path.join(resolved, 'package.json'))).toBe(true);
    expect(fs.existsSync(path.join(resolved, '.git'))).toBe(true);
  });

  it('respects SLR_REPO_ROOT override when provided', () => {
    const savedEnv = process.env.SLR_REPO_ROOT;
    const fakeRoot = path.resolve(os.tmpdir(), 'fake-slr-root');
    process.env.SLR_REPO_ROOT = fakeRoot;

    try {
      const resolved = findRepoRoot();
      expect(path.resolve(resolved)).toBe(fakeRoot);
    } finally {
      if (savedEnv !== undefined) process.env.SLR_REPO_ROOT = savedEnv;
      else delete process.env.SLR_REPO_ROOT;
    }
  });

  it('logs resolved PDF root once per context without duplicate spam', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    logResolvedPdfRootOnce('Web');
    logResolvedPdfRootOnce('Web');
    expect(logSpy).toHaveBeenCalledTimes(1);
    expect(logSpy.mock.calls[0]?.[0]).toContain('[Web] Resolved PDF root:');
    logSpy.mockRestore();
  });

  it('persistRawContent refuses paths outside allowed prefixes', () => {
    const res1 = persistRawContent('data/database.db', Buffer.from('data'));
    expect(res1.ok).toBe(false);
    const res2 = persistRawContent('.env', Buffer.from('SECRET=1'));
    expect(res2.ok).toBe(false);
  });

  it('stores a new manual upload under pdfs/<projectId>/manual/<rec8>_<sha12>.pdf', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const now = new Date().toISOString();
    const projectId = 'p-man-1';
    container.projects.insert({ id: projectId, name: 'P', description: '', createdAt: now, updatedAt: now });
    createManualRecord(container, projectId, { title: 'Paper 1', doi: '10.1000/1' });
    const record = container.identification.listRecords(projectId)[0]!;

    const pdfContent = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');
    const expectedSha256 = crypto.createHash('sha256').update(pdfContent).digest('hex');
    const expectedSha12 = expectedSha256.slice(0, 12);
    const expectedRec8 = record.id.slice(-8);

    const attachRes = await attachManualFullText(container, projectId, {
      recordId: record.id,
      fileName: 'Original Name With Spaces.pdf',
      rawContent: pdfContent,
    });

    expect(attachRes.ok).toBe(true);
    if (attachRes.ok) {
      expect(attachRes.value.file.fileName).toBe('Original Name With Spaces.pdf');
      const expectedRel = `pdfs/${projectId}/manual/${expectedRec8}_${expectedSha12}.pdf`;
      expect(attachRes.value.file.relativePath).toBe(expectedRel);

      const diskPath = path.resolve(tmpDir, expectedRel);
      expect(fs.existsSync(diskPath)).toBe(true);
      expect(fs.readFileSync(diskPath)).toEqual(pdfContent);
    }
    container.close();
  });

  it('reuses the existing file if target exists with the same SHA-256', { timeout: 30000 }, async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const now = new Date().toISOString();
    const projectId = 'p-man-2';
    container.projects.insert({ id: projectId, name: 'P', description: '', createdAt: now, updatedAt: now });
    createManualRecord(container, projectId, { title: 'Paper 2', doi: '10.1000/2' });
    const record = container.identification.listRecords(projectId)[0]!;

    const pdfContent = Buffer.from('%PDF-1.4 paper 2 content here');
    const expectedSha12 = crypto.createHash('sha256').update(pdfContent).digest('hex').slice(0, 12);
    const expectedRec8 = record.id.slice(-8);
    const expectedRel = `pdfs/${projectId}/manual/${expectedRec8}_${expectedSha12}.pdf`;
    const diskPath = path.resolve(tmpDir, expectedRel);

    // Pre-create disk file with identical content
    fs.mkdirSync(path.dirname(diskPath), { recursive: true });
    fs.writeFileSync(diskPath, pdfContent);

    const attachRes = await attachManualFullText(container, projectId, {
      recordId: record.id,
      fileName: 'UploadReuse.pdf',
      rawContent: pdfContent,
    });

    expect(attachRes.ok).toBe(true);
    expect(fs.readFileSync(diskPath)).toEqual(pdfContent);
    container.close();
  });

  it('returns CONFLICT error and does not insert DB row if target exists with different SHA-256', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const now = new Date().toISOString();
    const projectId = 'p-man-3';
    container.projects.insert({ id: projectId, name: 'P', description: '', createdAt: now, updatedAt: now });
    createManualRecord(container, projectId, { title: 'Paper 3', doi: '10.1000/3' });
    const record = container.identification.listRecords(projectId)[0]!;

    const newPdfContent = Buffer.from('%PDF-1.4 new content for paper 3');
    const newSha12 = crypto.createHash('sha256').update(newPdfContent).digest('hex').slice(0, 12);
    const expectedRec8 = record.id.slice(-8);
    const expectedRel = `pdfs/${projectId}/manual/${expectedRec8}_${newSha12}.pdf`;
    const diskPath = path.resolve(tmpDir, expectedRel);

    // Pre-create disk file with conflicting different content at the same target path
    const conflictingContent = Buffer.from('%PDF-1.4 DIFFERENT preexisting content');
    fs.mkdirSync(path.dirname(diskPath), { recursive: true });
    fs.writeFileSync(diskPath, conflictingContent);

    const attachRes = await attachManualFullText(container, projectId, {
      recordId: record.id,
      fileName: 'Conflict.pdf',
      rawContent: newPdfContent,
    });

    expect(attachRes.ok).toBe(false);
    if (!attachRes.ok) {
      expect(attachRes.code).toBe('CONFLICT');
      expect(attachRes.error).toContain('different content hash');
    }

    // Disk file was not overwritten
    expect(fs.readFileSync(diskPath)).toEqual(conflictingContent);

    // No file row was created in DB
    const files = container.fulltexts.listFiles(projectId);
    expect(files.length).toBe(0);
    container.close();
  });

  it('fails visibly on write failure and creates no file row in DB', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const now = new Date().toISOString();
    const projectId = 'p-man-4';
    container.projects.insert({ id: projectId, name: 'P', description: '', createdAt: now, updatedAt: now });
    createManualRecord(container, projectId, { title: 'Paper 4', doi: '10.1000/4' });
    const record = container.identification.listRecords(projectId)[0]!;

    const pdfContent = Buffer.from('%PDF-1.4 write error content');

    // Spy on fs.writeFileSync to throw an error simulating restricted disk / disk full
    const writeSpy = vi.spyOn(fs, 'writeFileSync').mockImplementationOnce(() => {
      throw new Error('ENOSPC: no space left on device');
    });

    const attachRes = await attachManualFullText(container, projectId, {
      recordId: record.id,
      fileName: 'NoSpace.pdf',
      rawContent: pdfContent,
    });

    expect(attachRes.ok).toBe(false);
    if (!attachRes.ok) {
      expect(attachRes.code).toBe('VALIDATION_ERROR');
      expect(attachRes.error).toContain('Failed writing file');
      expect(attachRes.error).toContain('ENOSPC');
    }

    // No file row was created in DB
    const files = container.fulltexts.listFiles(projectId);
    expect(files.length).toBe(0);

    writeSpy.mockRestore();
    container.close();
  });
});
