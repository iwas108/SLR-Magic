import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { createOrUpdateStage3_4PilotSample } from '../use-cases/pilot-sample-use-cases';
import { getStage1ReviewWorkbench } from '../use-cases/review-use-cases';
import { getValidationWorkbench } from '../use-cases/validation-use-cases';
import { handleGetCodingWorkbench } from '@/api/coding-handlers';
import { setupFrozenProtocol, setupRecordsWithFiles } from './m5-3-stage2-setup';

describe('M5.24 Pilot Scoring and Queue Fixes', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m524-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('filters Stage 3 Review queue by PILOT_SAMPLE in exact sample order', () => {
    const projRes = createProject(container, { name: 'M5.24 Review Pilot Filter' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const projectId = projRes.value.id;
    const pv = setupFrozenProtocol(container, projectId);
    const records = setupRecordsWithFiles(container, projectId, 6);
    const ids = records.map((r) => r.id);

    // Human Stage 2 INCLUDE for all records
    for (let i = 0; i < ids.length; i++) {
      container.screening.insertHumanDecision(projectId, {
        id: `hd-${i}`,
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
        rationale: 'Included at stage 2',
        createdAt: `2026-01-0${i + 1}T00:00:00Z`,
      });
    }

    // Pilot sample drawn with specific order: record 3, then record 1, then record 5
    const pilotIds = [ids[3]!, ids[1]!, ids[5]!];
    const sampleRes = createOrUpdateStage3_4PilotSample(container, projectId, {
      recordIds: pilotIds,
    });
    expect(sampleRes.ok).toBe(true);

    // Query Stage 3 Review Workbench with filter: 'PILOT_SAMPLE'
    const wbRes = getStage1ReviewWorkbench(container, projectId, {
      stage: 'STAGE_3',
      filter: 'PILOT_SAMPLE',
      protocolVersionId: pv,
    });
    expect(wbRes.ok).toBe(true);
    if (!wbRes.ok) return;

    // Items should match pilotIds exactly in length and order
    expect(wbRes.value.items.map((it) => it.record.id)).toEqual(pilotIds);
  });

  it('computes Stage 3/4 pilot progress correctly in Validation Workbench', () => {
    const projRes = createProject(container, { name: 'M5.24 Validation Progress' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const projectId = projRes.value.id;
    setupFrozenProtocol(container, projectId);
    const records = setupRecordsWithFiles(container, projectId, 5);
    const ids = records.map((r) => r.id);

    for (let i = 0; i < ids.length; i++) {
      container.screening.insertHumanDecision(projectId, {
        id: `hd-s2-${i}`,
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
        rationale: 'Included',
        createdAt: '2026-01-01T00:00:00Z',
      });
    }

    const pilotIds = [ids[0]!, ids[1]!, ids[2]!];
    createOrUpdateStage3_4PilotSample(container, projectId, { recordIds: pilotIds });

    // 1 record has human QA decision with scores
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-s3-1',
      projectId,
      recordId: ids[0]!,
      stage: 'STAGE_3',
      mode: 'STANDARD',
      sampleId: null,
      decision: 'INCLUDE',
      primaryCode: null,
      allCodes: [],
      qaScoresJson: JSON.stringify({ QA1: 1.0, QA2: 1.0, QA3: 1.0, QA4: 1.0, QA5: 1.0, QA6: 1.0, QA7: 1.0, QA8: 1.0 }),
      qaTotal: 8.0,
      qaBand: 'HIGH',
      rationale: 'Good study',
      createdAt: '2026-01-02T00:00:00Z',
    });

    // 1 record has human coding, 2 have AI coding
    const dummyDerived = {
      status_LATENCY: 'N' as const,
      status_MEMORY: 'N' as const,
      status_ENERGY: 'N' as const,
      status_THERMAL: 'N' as const,
      status_NETWORK: 'N' as const,
      status_COMPUTE_UTIL: 'N' as const,
      status_SIZE_MASS: 'N' as const,
      lowest_twin_tier: 'T0',
      agri_label: 'NONE',
      hil_flag: false,
    };
    container.coding.insertCodingRecord(projectId, {
      id: 'cr-human-1',
      projectId,
      recordId: ids[1]!,
      coderType: 'HUMAN',
      coderId: 'user-1',
      protocolVersionId: 'pv-1',
      codebookVersion: '1.0.0',
      codebookSha256: 'sha-1',
      promptTemplateId: 'stage4_v1',
      promptHash: 'ph-1',
      llmAuditLogId: null,
      status: 'VALID',
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: dummyDerived,
      payload: { evidence: [], fields: {} },
      supersededBy: null,
      createdAt: '2026-01-02T00:00:00Z',
    });

    container.coding.insertCodingRecord(projectId, {
      id: 'cr-ai-1',
      projectId,
      recordId: ids[0]!,
      coderType: 'AI',
      coderId: 'gemini',
      protocolVersionId: 'pv-1',
      codebookVersion: '1.0.0',
      codebookSha256: 'sha-1',
      promptTemplateId: 'stage4_v1',
      promptHash: 'ph-1',
      llmAuditLogId: null,
      status: 'VALID',
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: dummyDerived,
      payload: { evidence: [], fields: {} },
      supersededBy: null,
      createdAt: '2026-01-02T00:00:00Z',
    });

    container.coding.insertCodingRecord(projectId, {
      id: 'cr-ai-2',
      projectId,
      recordId: ids[1]!,
      coderType: 'AI',
      coderId: 'gemini',
      protocolVersionId: 'pv-1',
      codebookVersion: '1.0.0',
      codebookSha256: 'sha-1',
      promptTemplateId: 'stage4_v1',
      promptHash: 'ph-1',
      llmAuditLogId: null,
      status: 'VALID',
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: dummyDerived,
      payload: { evidence: [], fields: {} },
      supersededBy: null,
      createdAt: '2026-01-02T00:00:00Z',
    });

    const valRes = getValidationWorkbench(container, projectId);
    expect(valRes.ok).toBe(true);
    if (!valRes.ok) return;

    expect(valRes.value.stage3_4PilotProgress).toEqual({
      stage3: {
        humanScoredCount: 1,
        aiRunCount: 0,
        total: 3,
      },
      stage4: {
        humanScoredCount: 1,
        aiRunCount: 2,
        total: 3,
      },
    });
  });

  it('exposes pilotRecordIds in Coding Workbench handler', async () => {
    const projRes = createProject(container, { name: 'M5.24 Coding Workbench Pilot' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const projectId = projRes.value.id;
    setupFrozenProtocol(container, projectId);
    const records = setupRecordsWithFiles(container, projectId, 4);
    const ids = records.map((r) => r.id);

    for (let i = 0; i < ids.length; i++) {
      container.screening.insertHumanDecision(projectId, {
        id: `hd-s2-${i}`,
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
        rationale: 'Included',
        createdAt: '2026-01-01T00:00:00Z',
      });
    }

    const pilotIds = [ids[2]!, ids[0]!];
    createOrUpdateStage3_4PilotSample(container, projectId, { recordIds: pilotIds });

    const req = new Request(`http://localhost/api/projects/${projectId}/coding`);
    const resp = await handleGetCodingWorkbench(projectId, req, container);
    expect(resp.status).toBe(200);
    const data = (await resp.json()) as { pilotRecordIds?: string[] };
    expect(data.pilotRecordIds).toEqual(pilotIds);
  });
});
