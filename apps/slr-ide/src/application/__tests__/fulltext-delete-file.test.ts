import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import {
  attachManualFullText,
  deleteFullTextFile,
  getFullTextWorkbench,
} from '@/application/use-cases/fulltext-use-cases';
import { recordFileCheckDecision } from '@/application/use-cases/fulltext-ingest';
import { markFullTextNotRetrieved } from '@/application/use-cases/fulltext-batch-and-oa-use-cases';
import { generateUlid } from '@/domain/shared/ulid';

describe('Delete PDF Feature — Fulltext file deletion and status reset', () => {
  let tmpDir: string;
  let container: AppContainer;
  let projectId: string;
  let recordId: string;
  let frozenProtocolId: string;
  let origPdfRoot: string | undefined;

  beforeAll(async () => {
    origPdfRoot = process.env.SLR_PDF_ROOT;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-delete-pdf-test-'));
    process.env.SLR_PDF_ROOT = tmpDir;

    container = await createContainer({
      dbPath: path.join(tmpDir, 'test.db'),
      backupDir: path.join(tmpDir, 'backups'),
    });

    const p = createProject(container, { name: 'Delete PDF Test Project' });
    if (!p.ok) throw new Error('Failed to create project');
    projectId = p.value.id;

    const seed = seedProtocolFromDocs(container, projectId);
    if (!seed.ok) throw new Error('Failed to seed protocol');
    const frz = freezeProtocol(container, projectId, seed.value.id);
    if (!frz.ok) throw new Error('Failed to freeze protocol');
    frozenProtocolId = frz.value.id;

    const r = createManualRecord(container, projectId, {
      title: 'Digital Twin Battery Enclosure Optimization Method',
      authors: 'Liu, Jun',
      year: '2026',
      doi: '10.1115/1.4069678',
    });
    if (!r.ok) throw new Error('Failed to create record');
    recordId = r.value.recordId!;

    // Mark record as Stage 1 INCLUDE so it becomes a sought record
    container.screening.insertHumanDecision(projectId, {
      id: generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)),
      projectId,
      recordId,
      stage: 'STAGE_1',
      mode: 'STANDARD',
      sampleId: null,
      protocolVersionId: frozenProtocolId,
      decision: 'INCLUDE',
      primaryCode: null,
      allCodes: [],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: 'Included in title/abstract screening',
      createdAt: container.clock.nowIso(),
    });
  });

  afterAll(() => {
    container.close();
    if (origPdfRoot !== undefined) {
      process.env.SLR_PDF_ROOT = origPdfRoot;
    } else {
      delete process.env.SLR_PDF_ROOT;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('attaches a wrong PDF, confirms it is retrieved, deletes it, and verifies status switches to no PDF (SOUGHT)', async () => {
    // 1. Attach a PDF (e.g. wrong paper)
    const attachRes = await attachManualFullText(container, projectId, {
      recordId,
      fileName: 'wrong_paper.pdf',
      rawContent: '%PDF-1.4\nStatistical Design of Thermal Protection System',
    });
    expect(attachRes.ok).toBe(true);
    if (!attachRes.ok) return;
    const fileId = attachRes.value.file.id;

    // Reject the file as in the user screenshot
    const rejectRes = recordFileCheckDecision(container, projectId, {
      fileId,
      action: 'REJECT',
      note: 'wrong PDF',
    });
    expect(rejectRes.ok).toBe(true);

    // Verify workbench shows the file attached but rejected
    const wbBefore = getFullTextWorkbench(container, projectId, { selectedRecordId: recordId });
    expect(wbBefore.ok).toBe(true);
    if (!wbBefore.ok) return;
    expect(wbBefore.value.totalAttachedFiles).toBe(1);
    expect(wbBefore.value.selectedItem?.retrieval.activeFile?.id).toBe(fileId);
    expect(wbBefore.value.selectedItem?.fileDecision?.action).toBe('REJECT');

    // Verify the file exists on disk under pdfs/<projectId>/manual/...
    const diskPath = path.resolve(tmpDir, attachRes.value.file.relativePath);
    expect(fs.existsSync(diskPath)).toBe(true);

    // 2. Delete the PDF file
    const deleteRes = deleteFullTextFile(container, projectId, fileId);
    expect(deleteRes.ok).toBe(true);
    if (!deleteRes.ok) return;
    expect(deleteRes.value.recordId).toBe(recordId);
    expect(deleteRes.value.fileId).toBe(fileId);

    // 3. Verify file is soft-deleted in database (retained for audit, deletedAt populated)
    const fileRow = container.fulltexts.findFileById(projectId, fileId);
    expect(fileRow).not.toBeNull();
    expect(fileRow?.deletedAt).toBeTruthy();

    // Verify current file queries omit the deleted file
    const latestFile = container.fulltexts.findLatestFileByRecord(projectId, recordId);
    expect(latestFile).toBeNull();
    const activeFiles = container.fulltexts.listFiles(projectId);
    expect(activeFiles.some((f) => f.id === fileId)).toBe(false);

    // Verify file checks and decisions (audit rows) are PRESERVED
    const checks = container.fulltexts.findLatestCheckByFile(projectId, fileId);
    expect(checks).not.toBeNull();
    const decision = container.fulltexts.findLatestDecisionByFile(projectId, fileId);
    expect(decision).not.toBeNull();
    expect(decision?.action).toBe('REJECT');

    // For unscreened record (Stage 1 only), file_texts are removed
    const texts = container.fulltexts.listFileTextsByFile(projectId, fileId);
    expect(texts).toEqual([]);

    // Verify retrieval audit event recorded DELETE_FILE
    const events = container.fulltexts.listRetrievalEvents(projectId);
    const deleteEvent = events.find((e) => {
      if (e.recordId !== recordId) return false;
      const detail = JSON.parse(e.detailJson ?? '{}');
      return detail.action === 'DELETE_FILE';
    });
    expect(deleteEvent).toBeDefined();
    const detail = JSON.parse(deleteEvent?.detailJson ?? '{}');
    expect(detail.fileName).toBe('wrong_paper.pdf');

    // 4. Verify file is deleted from disk
    expect(fs.existsSync(diskPath)).toBe(false);

    // 5. Verify workbench now shows NO PDF attached, status SOUGHT, 0 attached files
    const wbAfter = getFullTextWorkbench(container, projectId, { selectedRecordId: recordId });
    expect(wbAfter.ok).toBe(true);
    if (!wbAfter.ok) return;
    expect(wbAfter.value.totalAttachedFiles).toBe(0);
    const item = wbAfter.value.selectedItem;
    expect(item).not.toBeNull();
    expect(item?.retrieval.status).toBe('SOUGHT');
    expect(item?.retrieval.activeFile).toBeNull();
    expect(item?.retrieval.notRetrievedReason).toBeNull();
    expect(item?.fileCheck).toBeNull();
    expect(item?.fileDecision).toBeNull();
    expect(wbAfter.value.selectedFilePages).toEqual([]);
  });

  it('handles deleteFullTextFile with non-existent project or file gracefully', () => {
    const resBadProj = deleteFullTextFile(container, 'non-existent-proj', 'non-existent-file');
    expect(resBadProj.ok).toBe(false);
    if (!resBadProj.ok) expect(resBadProj.code).toBe('NOT_FOUND');

    const resBadFile = deleteFullTextFile(container, projectId, 'non-existent-file');
    expect(resBadFile.ok).toBe(false);
    if (!resBadFile.ok) expect(resBadFile.code).toBe('NOT_FOUND');
  });

  it('resets status to SOUGHT even if record was previously marked NOT_RETRIEVED', async () => {
    // Mark record as not retrieved first
    const markRes = markFullTextNotRetrieved(container, projectId, {
      recordId,
      reason: 'NO_ACCESS',
      notes: 'Initial attempt paywalled',
    });
    expect(markRes.ok).toBe(true);

    // Attach a wrong file
    const attachRes = await attachManualFullText(container, projectId, {
      recordId,
      fileName: 'wrong2.pdf',
      rawContent: '%PDF-1.4\nWrong content',
    });
    expect(attachRes.ok).toBe(true);
    if (!attachRes.ok) return;

    // Delete the file
    const deleteRes = deleteFullTextFile(container, projectId, attachRes.value.file.id);
    expect(deleteRes.ok).toBe(true);

    // Verify status switched to SOUGHT ("no pdf") rather than reverting to NOT_RETRIEVED
    const wb = getFullTextWorkbench(container, projectId, { selectedRecordId: recordId });
    expect(wb.ok).toBe(true);
    if (!wb.ok) return;
    expect(wb.value.selectedItem?.retrieval.status).toBe('SOUGHT');
    expect(wb.value.selectedItem?.retrieval.activeFile).toBeNull();
  });
});
