import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { createOrUpdateStage3_4PilotSample } from '../use-cases/pilot-sample-use-cases';
import { getStage1ReviewWorkbench } from '../use-cases/review-use-cases';
import { setupFrozenProtocol, setupRecordsWithFiles } from './m5-3-stage2-setup';

describe('M5.25 Queue Count Filter Tests', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m525-qc-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('correctly filters queue count to 10 when pilot sample has 10 records and total canonical is 18', () => {
    const projRes = createProject(container, { name: 'M5.25 Queue Count Filter' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const projectId = projRes.value.id;
    const pvId = setupFrozenProtocol(container, projectId);
    const records = setupRecordsWithFiles(container, projectId, 18);
    const ids = records.map((r) => r.id);

    // Human Stage 2 INCLUDE for all records
    for (let i = 0; i < ids.length; i++) {
      container.screening.insertHumanDecision(projectId, {
        id: `hd-s2-queue-${i}`,
        projectId,
        recordId: ids[i]!,
        stage: 'STAGE_2',
        mode: 'STANDARD',
        sampleId: null,
        decision: 'INCLUDE',
        primaryCode: null,
        allCodes: [],
        qaScoresJson: null,
        qaTotal: null,
        qaBand: null,
        rationale: 'Stage 2 Include',
        createdAt: `2026-01-01T00:00:0${i % 10}Z`,
      });
    }

    // Pick first 10 records for pilot sample
    const pilotIds = ids.slice(0, 10);
    const sampleRes = createOrUpdateStage3_4PilotSample(container, projectId, {
      recordIds: pilotIds,
    });
    expect(sampleRes.ok).toBe(true);

    // Query review queue with PILOT_SAMPLE filter
    const wbRes = getStage1ReviewWorkbench(container, projectId, {
      stage: 'STAGE_3',
      filter: 'PILOT_SAMPLE',
      protocolVersionId: pvId,
    });
    expect(wbRes.ok).toBe(true);
    if (!wbRes.ok) return;

    expect(wbRes.value.counts.pilotSampleCount).toBe(10);
    expect(wbRes.value.page?.totalFiltered).toBe(10);
    expect(wbRes.value.items.length).toBe(10);
  });
});
