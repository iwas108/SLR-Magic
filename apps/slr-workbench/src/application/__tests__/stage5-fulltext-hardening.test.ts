import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { attachManualFullText } from '@/application/use-cases/fulltext-manual-attach';
import { runFileCheckForStoredFile } from '@/application/use-cases/fulltext-ingest';
import { deleteFullTextFile } from '@/application/use-cases/fulltext-delete-file';
import { bulkConfirmOkFiles, reextractProjectToV3 } from '@/application/use-cases/fulltext-v3-and-bulk-use-cases';
import { isAllowedPdfSubpath } from '@/application/use-cases/pdf-storage-config';
import { createContainer } from '@/infra/container';

describe('Stage 5 Full Texts & PDF Acquisition Hardening', () => {
  const prevRoot = process.env.SLR_PDF_ROOT;
  let tempDir = '';

  afterEach(() => {
    if (prevRoot === undefined) delete process.env.SLR_PDF_ROOT;
    else process.env.SLR_PDF_ROOT = prevRoot;
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('allows pdf_library subfolders and rejects path traversal', () => {
    expect(isAllowedPdfSubpath('pdf_library/clinical/paper.pdf')).toBe(true);
    expect(isAllowedPdfSubpath('pdfs/p1/doc.pdf')).toBe(true);
    expect(isAllowedPdfSubpath('pdf_library/../secret.pdf')).toBe(false);
    expect(isAllowedPdfSubpath('/etc/passwd')).toBe(false);
  });

  it('resolves stored PDF via SLR_PDF_ROOT during file checks, deletes derived files, upgrades to v3, and bulk-confirms OK', async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-s5-'));
    process.env.SLR_PDF_ROOT = tempDir;

    const c = await createContainer({ dbPath: ':memory:' });
    const pRes = createProject(c, { name: 'Stage 5 PDF Project', description: 'FT' });
    expect(pRes.ok).toBe(true);
    if (!pRes.ok) return;
    const pid = pRes.value.id;

    const recRes = createManualRecord(c, pid, { title: 'Deep Learning in Clinical Triage', year: '2025' });
    expect(recRes.ok && Boolean(recRes.value.recordId)).toBe(true);
    if (!recRes.ok || !recRes.value.recordId) return;
    const rid = recRes.value.recordId;

    const pdfBuf = Buffer.from('%PDF-1.4\nDeep Learning in Clinical Triage\n', 'latin1');
    const attachRes = await attachManualFullText(c, pid, {
      recordId: rid,
      fileName: 'triage.pdf',
      rawContent: pdfBuf,
    });
    expect(attachRes.ok).toBe(true);
    if (!attachRes.ok) return;
    const fileId = attachRes.value.file.id;

    // Run file check resolving relative path against SLR_PDF_ROOT
    const checkRes = runFileCheckForStoredFile(c, pid, fileId);
    expect(checkRes.ok).toBe(true);

    // Upgrade to v3 layout and verify pageCount update
    const v3Res = await reextractProjectToV3(c, pid, {
      extractPageItems: async () => [
        { pageNumber: 1, pageWidth: 600, items: [{ str: 'Page 1 Clinical Triage', transform: [1, 0, 0, 1, 50, 700] }] },
        { pageNumber: 2, pageWidth: 600, items: [{ str: 'Page 2 Methods', transform: [1, 0, 0, 1, 50, 700] }] },
      ],
    });
    expect(v3Res.ok).toBe(true);
    if (v3Res.ok) expect(v3Res.value.upgradedCount).toBe(1);
    expect(c.fulltexts.findFileById(pid, fileId)?.pageCount).toBe(2);

    // Bulk confirm OK files
    if (checkRes.ok && checkRes.value.status === 'OK') {
      const bulkRes = bulkConfirmOkFiles(c, pid);
      expect(bulkRes.ok).toBe(true);
      if (bulkRes.ok) expect(bulkRes.value.confirmedCount).toBe(1);
    }

    // Derived file cleanup on delete
    const derivRel = `pdfs/${pid}/derived_${fileId}.pdf`;
    const derivAbs = path.resolve(tempDir, derivRel);
    fs.mkdirSync(path.dirname(derivAbs), { recursive: true });
    fs.writeFileSync(derivAbs, '%PDF-1.4\nderived');
    c.fileDerivatives.insertDerivative(pid, {
      id: 'deriv-1',
      projectId: pid,
      recordId: rid,
      originalFileId: fileId,
      originalSha256: attachRes.value.file.fileSha256,
      derivedSha256: 'abc',
      derivedRelPath: derivRel,
      originalSizeBytes: 100,
      derivedSizeBytes: 50,
      pageCount: 2,
      method: 'NODE_LOSSLESS',
      ladderRung: null,
      paramsJson: '{}',
      toolVersionsJson: '{}',
      validationJson: '{}',
      status: 'CONFIRMED',
      confirmedBy: 'HUMAN',
      confirmedAt: c.clock.nowIso(),
      rejectionReason: null,
      createdAt: c.clock.nowIso(),
    });

    const delRes = deleteFullTextFile(c, pid, fileId);
    expect(delRes.ok).toBe(true);
    expect(fs.existsSync(derivAbs)).toBe(false);
    expect(c.fileDerivatives.findDerivativeById(pid, 'deriv-1')).toBeNull();
  });
});
