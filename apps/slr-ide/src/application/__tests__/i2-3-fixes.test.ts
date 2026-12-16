import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { isFileEligibleForScreening } from '@/domain/fulltext/pdf-checks';
import {
  recordFileCheckDecision,
  runFileCheckForStoredFile,
  runMissingFileChecks,
  storeFullTextFile,
} from '../use-cases/fulltext-ingest';
import { getFullTextWorkbench } from '../use-cases/fulltext-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { listEligibleCanonicalRecordsForStage } from '../use-cases/run-stage-helper';

describe('I2.3 Fixes: Checks Gate, Run Checks, All Attached View, Reject File', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let _frozenProtocolId: string;
  let rec1Id: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-i2-3-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });

    const pRes = createProject(container, { name: 'I2.3 Test Project', description: 'Testing fixes' });
    if (!pRes.ok) throw new Error('Failed to create project');
    projectId = pRes.value.id;

    const sRes = seedProtocolFromDocs(container, projectId);
    if (!sRes.ok) throw new Error('Failed to seed protocol');
    const fRes = freezeProtocol(container, projectId, sRes.value.id);
    if (!fRes.ok) throw new Error('Failed to freeze protocol');
    _frozenProtocolId = fRes.value.id;

    const rRes = createManualRecord(container, projectId, {
      title: 'Digital Twin for Predictive Maintenance on Edge Microcontrollers',
      authors: 'Smith, J.',
      year: '2026',
      doi: '10.1109/EDGE.2026.101',
      abstract: 'An edge digital twin architecture for microcontrollers.',
    });
    if (!rRes.ok) throw new Error('Failed to create record');
    rec1Id = rRes.value.recordId!;
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('Fix 3: missing file_checks row = needs check (blocked from Stage 2), Run checks adds check row', { timeout: 30000 }, async () => {
    // 1. Ingest a file without file_checks row (simulating pre-migration 0008 state)
    const ingestRes = await storeFullTextFile(container, {
      projectId,
      recordId: rec1Id,
      fileName: 'valid_edge_dt.pdf',
      relativePath: 'pdfs/valid_edge_dt.pdf',
      matchedBy: 'MANUAL',
      source: 'MANUAL',
      rawContent: '%PDF-1.4\n' + 'Digital Twin for Predictive Maintenance on Edge Microcontrollers\n'.repeat(1000),
      preExtracted: {
        pageCount: 3,
        metadataDoi: '10.1109/EDGE.2026.101',
        pages: [
          { pageNumber: 1, textRaw: 'Digital Twin for Predictive Maintenance on Edge Microcontrollers\n'.repeat(30) },
          { pageNumber: 2, textRaw: 'Section 2 Methodology and Hardware Deployment\n'.repeat(30) },
          { pageNumber: 3, textRaw: 'Section 3 Results and Evaluation\n'.repeat(30) },
        ],
      },
    });
    expect(ingestRes.ok).toBe(true);
    if (!ingestRes.ok) return;

    const fileId = ingestRes.value.file.id;

    // Delete check to simulate un-checked file
    container.dbHandle.sqlite.prepare('DELETE FROM file_checks WHERE file_id = ?').run(fileId);

    // Verify isFileEligibleForScreening returns false when check is missing
    const latestCheck = container.fulltexts.findLatestCheckByFile(projectId, fileId);
    expect(latestCheck).toBeNull();
    expect(isFileEligibleForScreening(latestCheck)).toBe(false);

    // Blocked from Stage 2
    const eligibleBefore = listEligibleCanonicalRecordsForStage(container, projectId, 'STAGE_2');
    expect(eligibleBefore.find((r) => r.id === rec1Id)).toBeUndefined();

    // 2. Execute "Run checks" action for stored file
    const runRes = runFileCheckForStoredFile(container, projectId, fileId);
    expect(runRes.ok).toBe(true);
    if (!runRes.ok) return;

    expect(runRes.value.status).toBe('OK');
    expect(runRes.value.fileId).toBe(fileId);

    // Verify it added the file_checks row without changing the file
    const checkAfter = container.fulltexts.findLatestCheckByFile(projectId, fileId);
    expect(checkAfter).not.toBeNull();
    expect(checkAfter?.status).toBe('OK');
    expect(isFileEligibleForScreening(checkAfter)).toBe(true);

    // Also verify runMissingFileChecks
    const missingRes = runMissingFileChecks(container, projectId);
    expect(missingRes.ok).toBe(true);
    if (missingRes.ok) expect(missingRes.value.checkedCount).toBe(0); // already checked
  });

  it('Fix 6: All attached files view returns attached files even before Stage 1 (reportsSought = 0)', { timeout: 30000 }, async () => {
    // Attach file to record (Stage 1 not yet run, reportsSought = 0)
    const ingestRes = await storeFullTextFile(container, {
      projectId,
      recordId: rec1Id,
      fileName: 'imported_study.pdf',
      relativePath: 'pdfs/imported_study.pdf',
      matchedBy: 'V1_IMPORT',
      source: 'V1_IMPORT',
      rawContent: '%PDF-1.4\n' + 'Digital Twin for Predictive Maintenance on Edge Microcontrollers\n'.repeat(30),
    });
    expect(ingestRes.ok).toBe(true);

    // Default ALL_SOUGHT returns 0 items because Stage 1 hasn't been run
    const wbDefault = getFullTextWorkbench(container, projectId, { filter: 'ALL_SOUGHT' });
    expect(wbDefault.ok).toBe(true);
    if (wbDefault.ok) {
      expect(wbDefault.value.prismaCounts.reportsSought).toBe(0);
      expect(wbDefault.value.items).toHaveLength(0);
      expect(wbDefault.value.totalAttachedFiles).toBe(1);
    }

    // ALL_ATTACHED returns the attached file
    const wbAttached = getFullTextWorkbench(container, projectId, { filter: 'ALL_ATTACHED' });
    expect(wbAttached.ok).toBe(true);
    if (wbAttached.ok) {
      expect(wbAttached.value.items).toHaveLength(1);
      expect(wbAttached.value.items[0]?.record.id).toBe(rec1Id);
      expect(wbAttached.value.items[0]?.retrieval.activeFile?.fileName).toBe('imported_study.pdf');
    }
  });

  it('Fix 7: Reject file (needs a new PDF) never uses file, retains file on disk/DB, shows Needs new PDF', { timeout: 30000 }, async () => {
    const ingestRes = await storeFullTextFile(container, {
      projectId,
      recordId: rec1Id,
      fileName: 'wrong_study.pdf',
      relativePath: 'pdfs/wrong_study.pdf',
      matchedBy: 'MANUAL',
      source: 'MANUAL',
      rawContent: '%PDF-1.4\nWrong document content completely unrelated.',
    });
    expect(ingestRes.ok).toBe(true);
    if (!ingestRes.ok) return;

    const fileId = ingestRes.value.file.id;

    // Reject file with human decision fact
    const decRes = recordFileCheckDecision(container, projectId, {
      fileId,
      action: 'REJECT',
      note: 'Wrong study entirely, needs a new PDF.',
    });
    expect(decRes.ok).toBe(true);

    // 1. File is NOT deleted from database
    const fileInDb = container.fulltexts.findFileById(projectId, fileId);
    expect(fileInDb).not.toBeNull();

    // 2. isFileEligibleForScreening is false for rejected file
    const check = container.fulltexts.findLatestCheckByFile(projectId, fileId);
    const decision = container.fulltexts.findLatestDecisionByFile(projectId, fileId);
    expect(decision?.action).toBe('REJECT');
    expect(isFileEligibleForScreening(check, decision)).toBe(false);

    // 3. Workbench item reflects REJECT decision
    const wb = getFullTextWorkbench(container, projectId, { filter: 'ALL_ATTACHED' });
    expect(wb.ok).toBe(true);
    if (wb.ok) {
      expect(wb.value.items[0]?.fileDecision?.action).toBe('REJECT');
    }
  });
});
