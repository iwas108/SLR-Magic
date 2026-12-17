import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as containerModule from '@/infra/container';
import { createContainer, type AppContainer } from '@/infra/container';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { GET } from '@/app/api/projects/[id]/fulltexts/files/[fileId]/route';

describe('PDF streaming route and path safety', () => {
  let tmpDir: string;
  let testPdfPath: string;
  let origPdfRoot: string | undefined;

  function seedProjectAndRecord(container: AppContainer, projectId: string) {
    const now = new Date().toISOString();
    container.projects.insert({
      id: projectId,
      name: 'PDF Test Project',
      description: '',
      createdAt: now,
      updatedAt: now,
    });
    createManualRecord(container, projectId, {
      title: 'Test Paper',
      doi: '10.1000/1',
    });
    const records = container.identification.listRecords(projectId);
    return { now, recordId: records[0]?.id ?? 'rec-1' };
  }

  function insertFile(
    container: AppContainer,
    projectId: string,
    recordId: string,
    fileId: string,
    relativePath: string,
    fileName = 'test.pdf'
  ) {
    const full = path.resolve(process.env.SLR_PDF_ROOT || '', relativePath);
    const size = fs.existsSync(full) ? fs.statSync(full).size : 100;
    container.fulltexts.insertFileWithTextsAndEvent(
      projectId,
      {
        id: fileId,
        projectId,
        recordId,
        relativePath,
        fileName,
        fileSha256: 'sha-mock',
        sizeBytes: size,
        pageCount: 1,
        matchedBy: 'MANUAL',
        createdAt: new Date().toISOString(),
      },
      [],
      {
        id: `ev-${fileId}`,
        projectId,
        recordId,
        status: 'RETRIEVED',
        source: 'MANUAL',
        notRetrievedReason: null,
        fileId,
        detailJson: '{}',
        createdAt: new Date().toISOString(),
      }
    );
  }

  beforeAll(() => {
    origPdfRoot = process.env.SLR_PDF_ROOT;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-pdf-test-'));
    process.env.SLR_PDF_ROOT = tmpDir;

    const pdfDir = path.join(tmpDir, 'pdfs');
    fs.mkdirSync(pdfDir, { recursive: true });
    testPdfPath = path.join(pdfDir, 'test-paper.pdf');
    fs.writeFileSync(testPdfPath, '%PDF-1.4 test pdf content with enough bytes for range tests 1234567890');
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

  it('serves a stored PDF with 200 OK and inline disposition', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    vi.spyOn(containerModule, 'getDefaultContainer').mockResolvedValue(container);
    const { recordId } = seedProjectAndRecord(container, 'p-pdf-1');
    insertFile(container, 'p-pdf-1', recordId, 'f-good', 'pdfs/test-paper.pdf', 'Jyeniskhan_2023.pdf');

    const req = new Request('http://127.0.0.1:3000/api/projects/p-pdf-1/fulltexts/files/f-good');
    const res = await GET(req, { params: Promise.resolve({ id: 'p-pdf-1', fileId: 'f-good' }) });

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(res.headers.get('Content-Disposition')).toContain('inline; filename="Jyeniskhan_2023.pdf"');
    expect(res.headers.get('Accept-Ranges')).toBe('bytes');
    const buf = Buffer.from(await res.arrayBuffer());
    expect(buf.toString()).toContain('%PDF-1.4');
    container.close();
  });

  it('supports Range requests with 206 Partial Content', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    vi.spyOn(containerModule, 'getDefaultContainer').mockResolvedValue(container);
    const { recordId } = seedProjectAndRecord(container, 'p-pdf-1');
    insertFile(container, 'p-pdf-1', recordId, 'f-range', 'pdfs/test-paper.pdf');

    const req = new Request('http://127.0.0.1:3000/api/projects/p-pdf-1/fulltexts/files/f-range', {
      headers: { Range: 'bytes=0-7' },
    });
    const res = await GET(req, { params: Promise.resolve({ id: 'p-pdf-1', fileId: 'f-range' }) });

    expect(res.status).toBe(206);
    expect(res.headers.get('Content-Range')).toBe(`bytes 0-7/${fs.statSync(testPdfPath).size}`);
    expect(res.headers.get('Content-Length')).toBe('8');
    const chunk = Buffer.from(await res.arrayBuffer());
    expect(chunk.toString()).toBe('%PDF-1.4');
    container.close();
  });

  it('refuses to serve when PLAYWRIGHT=1 and SLR_PDF_ROOT is unset', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    vi.spyOn(containerModule, 'getDefaultContainer').mockResolvedValue(container);
    const { recordId } = seedProjectAndRecord(container, 'p-pdf-1');
    insertFile(container, 'p-pdf-1', recordId, 'f-pw', 'pdfs/test-paper.pdf');

    const savedPw = process.env.PLAYWRIGHT;
    const savedRoot = process.env.SLR_PDF_ROOT;
    process.env.PLAYWRIGHT = '1';
    delete process.env.SLR_PDF_ROOT;

    try {
      const req = new Request('http://127.0.0.1:3000/api/projects/p-pdf-1/fulltexts/files/f-pw');
      const res = await GET(req, { params: Promise.resolve({ id: 'p-pdf-1', fileId: 'f-pw' }) });
      expect(res.status).toBe(404);
    } finally {
      if (savedPw !== undefined) process.env.PLAYWRIGHT = savedPw;
      else delete process.env.PLAYWRIGHT;
      if (savedRoot !== undefined) process.env.SLR_PDF_ROOT = savedRoot;
    }
    container.close();
  });

  it('refuses to serve when VITEST is set and SLR_PDF_ROOT is unset', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    vi.spyOn(containerModule, 'getDefaultContainer').mockResolvedValue(container);
    const { recordId } = seedProjectAndRecord(container, 'p-pdf-1');
    insertFile(container, 'p-pdf-1', recordId, 'f-vitest', 'pdfs/test-paper.pdf');

    const savedRoot = process.env.SLR_PDF_ROOT;
    delete process.env.SLR_PDF_ROOT;

    try {
      const req = new Request('http://127.0.0.1:3000/api/projects/p-pdf-1/fulltexts/files/f-vitest');
      const res = await GET(req, { params: Promise.resolve({ id: 'p-pdf-1', fileId: 'f-vitest' }) });
      expect(res.status).toBe(404);
    } finally {
      if (savedRoot !== undefined) process.env.SLR_PDF_ROOT = savedRoot;
    }
    container.close();
  });

  it('refuses absolute paths with 404', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    vi.spyOn(containerModule, 'getDefaultContainer').mockResolvedValue(container);
    const { recordId } = seedProjectAndRecord(container, 'p-pdf-1');
    insertFile(container, 'p-pdf-1', recordId, 'f-abs', path.resolve(testPdfPath));

    const req = new Request('http://127.0.0.1:3000/api/projects/p-pdf-1/fulltexts/files/f-abs');
    const res = await GET(req, { params: Promise.resolve({ id: 'p-pdf-1', fileId: 'f-abs' }) });
    expect(res.status).toBe(404);
    container.close();
  });

  it('refuses paths outside pdfs/ and pdf_library/ (e.g. data/ or .env)', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    vi.spyOn(containerModule, 'getDefaultContainer').mockResolvedValue(container);
    const { recordId } = seedProjectAndRecord(container, 'p-pdf-1');
    insertFile(container, 'p-pdf-1', recordId, 'f-data', 'data/test.db');
    insertFile(container, 'p-pdf-1', recordId, 'f-env', '.env');

    const reqData = new Request('http://127.0.0.1:3000/api/projects/p-pdf-1/fulltexts/files/f-data');
    const resData = await GET(reqData, { params: Promise.resolve({ id: 'p-pdf-1', fileId: 'f-data' }) });
    expect(resData.status).toBe(404);

    const reqEnv = new Request('http://127.0.0.1:3000/api/projects/p-pdf-1/fulltexts/files/f-env');
    const resEnv = await GET(reqEnv, { params: Promise.resolve({ id: 'p-pdf-1', fileId: 'f-env' }) });
    expect(resEnv.status).toBe(404);
    container.close();
  });

  it('refuses symlink breakout with 404', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    vi.spyOn(containerModule, 'getDefaultContainer').mockResolvedValue(container);
    const { recordId } = seedProjectAndRecord(container, 'p-pdf-1');

    const symlinkRel = 'pdfs/symlink-breakout.pdf';
    const symlinkAbs = path.join(tmpDir, 'pdfs', 'symlink-breakout.pdf');
    const outsideTarget = path.join(os.tmpdir(), 'slr-outside-canary.txt');
    fs.writeFileSync(outsideTarget, 'outside Canary content');

    let createdSymlink = false;
    const origRealpathSync = fs.realpathSync.bind(fs);
    try {
      fs.symlinkSync(outsideTarget, symlinkAbs);
      createdSymlink = true;
    } catch {
      // Windows unprivileged fallback: simulate breakout via realpathSync spy
      vi.spyOn(fs, 'existsSync').mockImplementation((p) => String(p).includes('symlink-breakout') || fs.existsSync(p));
      vi.spyOn(fs, 'realpathSync').mockImplementation((p) => {
        if (String(p).includes('symlink-breakout')) return outsideTarget;
        return origRealpathSync(p);
      });
    }

    insertFile(container, 'p-pdf-1', recordId, 'f-symlink', symlinkRel);
    const req = new Request('http://127.0.0.1:3000/api/projects/p-pdf-1/fulltexts/files/f-symlink');
    const res = await GET(req, { params: Promise.resolve({ id: 'p-pdf-1', fileId: 'f-symlink' }) });

    expect(res.status).toBe(404);
    if (createdSymlink && fs.existsSync(symlinkAbs)) fs.unlinkSync(symlinkAbs);
    if (fs.existsSync(outsideTarget)) fs.unlinkSync(outsideTarget);
    container.close();
  });

  it('refuses path traversal attempts and missing files with 404', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    vi.spyOn(containerModule, 'getDefaultContainer').mockResolvedValue(container);
    const { recordId } = seedProjectAndRecord(container, 'p-pdf-1');

    insertFile(container, 'p-pdf-1', recordId, 'f-traversal', 'pdfs/../../etc/passwd');
    insertFile(container, 'p-pdf-1', recordId, 'f-missing', 'pdfs/non-existent.pdf');

    const reqTrav = new Request('http://127.0.0.1:3000/api/projects/p-pdf-1/fulltexts/files/f-traversal');
    const resTrav = await GET(reqTrav, { params: Promise.resolve({ id: 'p-pdf-1', fileId: 'f-traversal' }) });
    expect(resTrav.status).toBe(404);
    expect(await resTrav.text()).toContain('outside allowed folder');

    const reqMiss = new Request('http://127.0.0.1:3000/api/projects/p-pdf-1/fulltexts/files/f-missing');
    const resMiss = await GET(reqMiss, { params: Promise.resolve({ id: 'p-pdf-1', fileId: 'f-missing' }) });
    expect(resMiss.status).toBe(404);
    expect(await resMiss.text()).toContain('missing on disk');

    const reqWrongP = new Request('http://127.0.0.1:3000/api/projects/p-other/fulltexts/files/f-good');
    const resWrongP = await GET(reqWrongP, { params: Promise.resolve({ id: 'p-other', fileId: 'f-good' }) });
    expect(resWrongP.status).toBe(404);
    expect(await resWrongP.text()).toContain('no row');

    container.close();
  });
});
