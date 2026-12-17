import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { SimulatedPdfishClient } from '@/test-support/retrieval/simulated-pdfish-client';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { getPdfishConfig, pushQueueToPdfish, updatePdfishConfig } from '../use-cases/fulltext-pdfish';

describe('Direct Queue Push to PDFish', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let rec1Id: string;
  let rec2Id: string;
  let simulatedClient: SimulatedPdfishClient;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-pdfish-push-test-'));
    simulatedClient = new SimulatedPdfishClient();
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
      pdfishClient: simulatedClient,
    });
    const projRes = createProject(container, { name: 'PDFish Push Project', description: 'Push test' });
    if (!projRes.ok) throw new Error('Failed to create project');
    projectId = projRes.value.id;
    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    freezeProtocol(container, projectId, seedRes.value.id);

    const r1 = createManualRecord(container, projectId, {
      title: 'Autonomous Maintenance Robots', authors: 'Jia, Q.', year: '2026', doi: '10.1145/3829918.3829998', abstract: '',
    });
    const r2 = createManualRecord(container, projectId, {
      title: 'Digital Twins for Marine Engines', authors: 'Smith, J.', year: '2025', doi: '10.1109/TII.2025.101', abstract: '',
    });
    rec1Id = (r1 as { value: { recordId: string } }).value.recordId;
    rec2Id = (r2 as { value: { recordId: string } }).value.recordId;
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('pushes only SOUGHT records with valid DOIs, persists batchId, and handles errors', async () => {
    const missingProj = await pushQueueToPdfish(container, 'missing-proj', { uniqueFolderId: 'edge_dt_01' });
    expect(missingProj.ok).toBe(false);

    const disabledPush = await pushQueueToPdfish(container, projectId, { uniqueFolderId: 'edge_dt_01' });
    expect(disabledPush.ok).toBe(false);
    if (!disabledPush.ok) expect(disabledPush.error).toMatch(/disabled by default/i);

    updatePdfishConfig(container, { enabled: true });

    const emptyPush = await pushQueueToPdfish(container, projectId, { uniqueFolderId: 'edge_dt_01' });
    expect(emptyPush.ok).toBe(false);

    const noDoi = createManualRecord(container, projectId, {
      title: 'No DOI Pending Study', authors: 'Author, N.', year: '2025', doi: '', abstract: '',
    });
    const noDoiId = (noDoi as { value: { recordId: string } }).value.recordId;
    for (const [idx, rId] of [rec1Id, rec2Id, noDoiId].entries()) {
      container.screening.insertHumanDecision(projectId, {
        id: `hd_push_${idx}`, projectId, recordId: rId, stage: 'STAGE_1', mode: 'STANDARD',
        decision: 'INCLUDE', sampleId: null, primaryCode: 'NONE', allCodes: [],
        qaScoresJson: null, qaTotal: null, qaBand: null, rationale: '', createdAt: '2026-11-10T10:00:00.000Z',
      });
    }

    const badFolder = await pushQueueToPdfish(container, projectId, { uniqueFolderId: 'bad folder!' });
    expect(badFolder.ok).toBe(false);

    const pushRes = await pushQueueToPdfish(container, projectId, {
      uniqueFolderId: 'edge_dt_01', syncMode: 'replace_sought',
    });
    expect(pushRes.ok).toBe(true);
    if (pushRes.ok) {
      expect(pushRes.value.batchId).toBe('batch_edge_dt_01');
      expect(pushRes.value.exportedCount).toBe(2);
      expect(pushRes.value.missingDoiExcludedCount).toBe(1);
      expect(pushRes.value.summary.soughtReadyCount).toBe(2);
    }

    expect(getPdfishConfig(container).batchId).toBe('batch_edge_dt_01');
    const events = container.auditEvents.listByProject(projectId);
    expect(events.some((e) => e.eventType === 'FULLTEXT_PDFISH_QUEUE_PUSHED')).toBe(true);

    const conflictRes = await pushQueueToPdfish(container, projectId, { uniqueFolderId: 'conflict_batch' });
    expect(conflictRes.ok).toBe(false);
  });
});
