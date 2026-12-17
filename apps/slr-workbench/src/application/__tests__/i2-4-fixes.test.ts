import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import {
  computeSettingsHash,
  DEFAULT_PDF_CHECK_SETTINGS,
} from '@/domain/fulltext/pdf-checks';
import {
  recordFileCheckDecision,
  rerunAllFileChecks,
  storeFullTextFile,
} from '../use-cases/fulltext-ingest';
import { getFullTextWorkbench } from '../use-cases/fulltext-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { submitHumanStage1Decision } from '../use-cases/review-use-cases';
import { listEligibleCanonicalRecordsForStage } from '../use-cases/run-stage-helper';

describe('I2.4 Fixes: Stored Settings Spec Alignment, Re-Run Checks, PRISMA Rejection, and Initial Queue', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let rec1Id: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-i2-4-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });

    const pRes = createProject(container, { name: 'I2.4 Test Project', description: 'Testing I2.4 fixes' });
    if (!pRes.ok) throw new Error('Failed to create project');
    projectId = pRes.value.id;

    const sRes = seedProtocolFromDocs(container, projectId);
    if (!sRes.ok) throw new Error('Failed to seed protocol');
    const fRes = freezeProtocol(container, projectId, sRes.value.id);
    if (!fRes.ok) throw new Error('Failed to freeze protocol');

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

  it('Fix 5: stored settings match the applied spec values (5 KB / 55 KB / 0.70)', { timeout: 30000 }, async () => {
    // 1. Ingest valid file
    const ingestRes = await storeFullTextFile(container, {
      projectId,
      recordId: rec1Id,
      fileName: 'spec_check_paper.pdf',
      relativePath: 'pdfs/spec_check_paper.pdf',
      matchedBy: 'MANUAL',
      source: 'MANUAL',
      rawContent: '%PDF-1.4\n' + 'Digital Twin for Predictive Maintenance on Edge Microcontrollers\n'.repeat(1000),
      preExtracted: {
        pageCount: 3,
        metadataDoi: '10.1109/EDGE.2026.101',
        pages: [
          { pageNumber: 1, textRaw: 'Digital Twin for Predictive Maintenance on Edge Microcontrollers\n'.repeat(30) },
          { pageNumber: 2, textRaw: 'Section 2 Methodology\n'.repeat(30) },
          { pageNumber: 3, textRaw: 'Section 3 Evaluation\n'.repeat(30) },
        ],
      },
    });
    expect(ingestRes.ok).toBe(true);
    if (!ingestRes.ok) return;

    const fileId = ingestRes.value.file.id;
    const storedCheck = container.fulltexts.findLatestCheckByFile(projectId, fileId);
    expect(storedCheck).not.toBeNull();

    // 2. Parse stored settings and assert equality with DEFAULT_PDF_CHECK_SETTINGS
    const parsedSettings = JSON.parse(storedCheck!.settingsJson);
    expect(parsedSettings).toEqual(DEFAULT_PDF_CHECK_SETTINGS);
    expect(storedCheck!.settingsHash).toBe(computeSettingsHash(DEFAULT_PDF_CHECK_SETTINGS));

    // 3. Verify exact spec values
    expect(parsedSettings.minSizeKbInvalid).toBe(5);
    expect(parsedSettings.minSizeKbSuspicious).toBe(55);
    expect(parsedSettings.fuzzyTitleThreshold).toBe(0.70);
  });

  it('Fix 5: Re-run checks for all files appends new rows, preserves prior rows/decisions, and keeps outcomes identical', { timeout: 30000 }, async () => {
    // 1. Ingest file
    const ingestRes = await storeFullTextFile(container, {
      projectId,
      recordId: rec1Id,
      fileName: 'paper1.pdf',
      relativePath: 'pdfs/paper1.pdf',
      matchedBy: 'MANUAL',
      source: 'MANUAL',
      rawContent: '%PDF-1.4\n' + 'Digital Twin for Predictive Maintenance on Edge Microcontrollers\n'.repeat(1000),
      preExtracted: {
        pageCount: 3,
        metadataDoi: '10.1109/EDGE.2026.101',
        pages: [
          { pageNumber: 1, textRaw: 'Digital Twin for Predictive Maintenance on Edge Microcontrollers\n'.repeat(30) },
        ],
      },
    });
    expect(ingestRes.ok).toBe(true);
    if (!ingestRes.ok) return;

    const fileId = ingestRes.value.file.id;
    const firstCheck = container.fulltexts.findLatestCheckByFile(projectId, fileId);
    expect(firstCheck).not.toBeNull();
    const firstCheckId = firstCheck!.id;

    // Record human decision on file
    const decRes = recordFileCheckDecision(container, projectId, {
      fileId,
      action: 'CONFIRM',
      note: 'Verified by researcher',
    });
    expect(decRes.ok).toBe(true);

    const checksBefore = container.fulltexts.listFileChecks(projectId);
    expect(checksBefore).toHaveLength(1);

    // 2. Run rerunAllFileChecks
    const rerunRes = rerunAllFileChecks(container, projectId);
    expect(rerunRes.ok).toBe(true);
    if (rerunRes.ok) {
      expect(rerunRes.value.checkedCount).toBe(1);
    }

    // 3. Assert append-only: new row appended, earlier row untouched
    const checksAfter = container.fulltexts.listFileChecks(projectId);
    expect(checksAfter).toHaveLength(2);
    expect(checksAfter[0]!.id).toBe(firstCheckId);
    expect(checksAfter[1]!.id).not.toBe(firstCheckId);

    // 4. Outcomes and settings match
    expect(checksAfter[1]!.status).toBe(checksAfter[0]!.status);
    expect(checksAfter[1]!.reasonsJson).toBe(checksAfter[0]!.reasonsJson);
    expect(checksAfter[1]!.titleSimilarity).toBe(checksAfter[0]!.titleSimilarity);
    expect(checksAfter[1]!.settingsHash).toBe(checksAfter[0]!.settingsHash);

    // Human decision is preserved
    const latestDecision = container.fulltexts.findLatestDecisionByFile(projectId, fileId);
    expect(latestDecision?.action).toBe('CONFIRM');
  });

  it('Fix 3: Stage 1 include whose only file is rejected counts as sought, pending retrieval (not retrieved or assessed)', { timeout: 30000 }, async () => {
    // 1. Submit Human Stage 1 INCLUDE
    const s1Res = submitHumanStage1Decision(container, projectId, {
      recordId: rec1Id,
      decision: 'INCLUDE',
      exclusionCodes: [],
    });
    expect(s1Res.ok).toBe(true);

    // 2. Attach a file
    const ingestRes = await storeFullTextFile(container, {
      projectId,
      recordId: rec1Id,
      fileName: 'candidate.pdf',
      relativePath: 'pdfs/candidate.pdf',
      matchedBy: 'MANUAL',
      source: 'MANUAL',
      rawContent: '%PDF-1.4\n' + 'Digital Twin for Predictive Maintenance on Edge Microcontrollers\n'.repeat(100),
      preExtracted: {
        pageCount: 3,
        metadataDoi: '10.1109/EDGE.2026.101',
        pages: [
          { pageNumber: 1, textRaw: 'Digital Twin for Predictive Maintenance on Edge Microcontrollers\n'.repeat(30) },
        ],
      },
    });
    expect(ingestRes.ok).toBe(true);
    if (!ingestRes.ok) return;

    // Before reject: report is assessed (retrieved)
    const wbBefore = getFullTextWorkbench(container, projectId);
    expect(wbBefore.ok).toBe(true);
    if (wbBefore.ok) {
      expect(wbBefore.value.prismaCounts.reportsSought).toBe(1);
      expect(wbBefore.value.prismaCounts.reportsAssessed).toBe(1);
      expect(wbBefore.value.prismaCounts.reportsPendingRetrieval).toBe(0);
    }

    // 3. Reject file (needs new PDF)
    const decRes = recordFileCheckDecision(container, projectId, {
      fileId: ingestRes.value.file.id,
      action: 'REJECT',
      note: 'Wrong paper attached',
    });
    expect(decRes.ok).toBe(true);

    // 4. In PRISMA counting: counts as "sought, pending retrieval", NOT retrieved or assessed
    const wbAfter = getFullTextWorkbench(container, projectId);
    expect(wbAfter.ok).toBe(true);
    if (wbAfter.ok) {
      expect(wbAfter.value.prismaCounts.reportsSought).toBe(1);
      expect(wbAfter.value.prismaCounts.reportsAssessed).toBe(0); // NOT assessed
      expect(wbAfter.value.prismaCounts.reportsPendingRetrieval).toBe(1); // sought, pending retrieval
      expect(wbAfter.value.prismaCounts.reportsNotRetrieved).toBe(0);
    }

    // Record is blocked from Stage 2 screening
    const eligibleStage2 = listEligibleCanonicalRecordsForStage(container, projectId, 'STAGE_2');
    expect(eligibleStage2.find((r) => r.id === rec1Id)).toBeUndefined();
  });

  it('Fix 4: Full texts opens on All attached files when no reports are sought yet', { timeout: 30000 }, async () => {
    // Attach file (Stage 1 has NOT run, so reportsSought = 0)
    await storeFullTextFile(container, {
      projectId,
      recordId: rec1Id,
      fileName: 'imported.pdf',
      relativePath: 'pdfs/imported.pdf',
      matchedBy: 'V1_IMPORT',
      source: 'V1_IMPORT',
      rawContent: '%PDF-1.4\n' + 'Digital Twin for Predictive Maintenance on Edge Microcontrollers\n'.repeat(50),
      preExtracted: {
        pageCount: 2,
        metadataDoi: '10.1109/EDGE.2026.101',
        pages: [
          { pageNumber: 1, textRaw: 'Digital Twin for Predictive Maintenance on Edge Microcontrollers\n'.repeat(20) },
        ],
      },
    });

    // Calling workbench without filter opens on ALL_ATTACHED
    const wb = getFullTextWorkbench(container, projectId);
    expect(wb.ok).toBe(true);
    if (wb.ok) {
      expect(wb.value.prismaCounts.reportsSought).toBe(0);
      expect(wb.value.totalAttachedFiles).toBe(1);
      expect(wb.value.items).toHaveLength(1);
      expect(wb.value.items[0]?.record.id).toBe(rec1Id);
      expect(wb.value.items[0]?.retrieval.activeFile?.fileName).toBe('imported.pdf');
    }
  });
});
