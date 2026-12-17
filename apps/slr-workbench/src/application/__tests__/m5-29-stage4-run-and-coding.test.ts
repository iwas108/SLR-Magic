import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { freezeProtocol } from '../use-cases/protocol-use-cases';
import { previewStage1Run } from '../use-cases/run-preview-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import { controlStage1Run } from '../use-cases/run-lifecycle-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { rederiveStage1Run } from '../use-cases/run-rederive-use-cases';
import { createOrUpdateStage3_4PilotSample } from '../use-cases/pilot-sample-use-cases';
import { reviewCodingRecord } from '../use-cases/coding-review-use-cases';
import { handleGetCodingWorkbench, handlePostCodingAction } from '@/api/coding-handlers';
import { writeWorkerHeartbeat } from '@/worker';
import { createRunAndJobs, insertTestResult } from './m5-1-test-helpers';
import { setupRecordsWithFiles } from './m5-3-stage2-setup';
import { buildFastScheme1ToScheme2Project, setupArgonModelAndPricing, unwrap, yieldTick } from './m5-29-setup';

describe('M5.29 Parts 2 & 3 - Stage 4 New Run & Coding Queue', () => {
  let tempDir: string;
  let container: AppContainer;
  let prevPdfRoot: string | undefined;

  beforeEach(async () => {
    prevPdfRoot = process.env.SLR_PDF_ROOT;
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m529-p23-'));
    process.env.SLR_PDF_ROOT = path.join(tempDir, 'pdfs');
    container = await createContainer({ dbPath: path.join(tempDir, 'test.db'), backupDir: path.join(tempDir, 'backups') });
  });

  afterEach(() => {
    container?.close();
    if (prevPdfRoot === undefined) delete process.env.SLR_PDF_ROOT;
    else process.env.SLR_PDF_ROOT = prevPdfRoot;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  function seedStage1And2Eligibility(projectId: string, v140Id: string, count: number) {
    const records = setupRecordsWithFiles(container, projectId, count);
    const ids = records.map((r) => r.id);
    createRunAndJobs(container, projectId, 'run-s1-v140', v140Id, 'PRODUCTION', ids, '2026-10-31T10:00:00.000Z');
    for (const rid of ids) {
      insertTestResult(container, projectId, {
        id: `res-s1-${rid}`, runId: 'run-s1-v140', recordId: rid,
        decision: 'INCLUDE', primaryCode: null, allCodes: [], nowIso: '2026-10-31T10:01:00.000Z',
      });
      container.screening.insertHumanDecision(projectId, {
        id: `hd-s2-${rid}`, projectId, recordId: rid, stage: 'STAGE_2', mode: 'STANDARD',
        sampleId: null, decision: 'INCLUDE', primaryCode: null, allCodes: [],
        qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'Included full text',
        createdAt: '2026-10-31T10:02:00.000Z',
      });
    }
    return ids;
  }

  it('Part 1 & 2a: Stage 4 preview resolves S1/S2 from inherited parents and verifies 65,536 streaming Gemini confirmation', async () => {
    const { project, v140, d141 } = await buildFastScheme1ToScheme2Project(container);
    const v141 = unwrap(freezeProtocol(container, project.id, d141.id));
    await yieldTick();
    setupArgonModelAndPricing(container);
    container.vaultSession.setUnlocked('test-pass', { GEMINI_API_KEY: 'test-key-never-called' });

    const ids = seedStage1And2Eligibility(project.id, v140.id, 2);
    const pilot = unwrap(createOrUpdateStage3_4PilotSample(container, project.id, { recordIds: ids }));
    expect(pilot.recordIds).toHaveLength(2);
    await yieldTick();

    const mockPreview = unwrap(previewStage1Run(container, project.id, {
      stage: 'STAGE_4',
      protocolVersionId: v141.id,
      runKind: 'PILOT',
      targetScope: 'STAGE3_4_PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage4',
    }));
    expect(mockPreview.maxOutputTokens).toBe(65536);
    expect(mockPreview.stream).toBe(true);
    expect(mockPreview.outputAllowanceTokens).toBe(131072);
    await yieldTick();

    const geminiPreview = unwrap(previewStage1Run(container, project.id, {
      stage: 'STAGE_4',
      protocolVersionId: v141.id,
      runKind: 'PILOT',
      targetScope: 'STAGE3_4_PILOT',
      provider: 'GEMINI',
      modelId: 'gemini-4-argon',
      thinkingLevel: 'HIGH',
      serviceTier: 'flex',
      temperature: 1.0,
      maxOutputTokens: 65536,
    }));
    expect(geminiPreview.targetRecordCount).toBe(2);
    expect(geminiPreview.maxOutputTokens).toBe(65536);
    expect(geminiPreview.stream).toBe(true);
    expect(geminiPreview.outputAllowanceTokens).toBe(131072);
    expect(geminiPreview.confirmationHash).toBeTruthy();
    await yieldTick();

    const departedFail = await startStage1Run(container, project.id, {
      stage: 'STAGE_4', protocolVersionId: v141.id, runKind: 'PILOT', targetScope: 'STAGE3_4_PILOT',
      provider: 'GEMINI', modelId: 'gemini-4-argon', thinkingLevel: 'HIGH', serviceTier: 'flex',
      temperature: 1.0, maxOutputTokens: 65536, stream: false, concurrency: 1, minDelayMs: 0, budgetCapUsd: 25,
      confirmedEstimate: { estimatedCostUsd: geminiPreview.estimatedCostUsd, confirmationHash: geminiPreview.confirmationHash! },
    });
    expect(departedFail.ok).toBe(false);
    await yieldTick();

    writeWorkerHeartbeat(container, { pid: 9999, startedAt: container.clock.nowIso(), geminiKeyAvailable: true });
    const geminiStart = unwrap(await startStage1Run(container, project.id, {
      stage: 'STAGE_4', protocolVersionId: v141.id, runKind: 'PILOT', targetScope: 'STAGE3_4_PILOT',
      provider: 'GEMINI', modelId: 'gemini-4-argon', thinkingLevel: 'HIGH', serviceTier: 'flex',
      temperature: 1.0, maxOutputTokens: 65536, stream: true, concurrency: 2, minDelayMs: 0, budgetCapUsd: 25,
      skipPreRunBackup: true,
      confirmedEstimate: { estimatedCostUsd: geminiPreview.estimatedCostUsd, confirmationHash: geminiPreview.confirmationHash! },
    }));
    expect(geminiStart.stage).toBe('STAGE_4');
    expect(geminiStart.stream).toBe(true);
    expect(geminiStart.maxOutputTokens).toBe(65536);
    expect(geminiStart.totalJobs).toBe(2);

    unwrap(controlStage1Run(container, project.id, geminiStart.id, 'CANCEL'));
  }, 120_000);

  it('Part 2b: executes Stage 4 Mock run with 65,536+stream to coding_records and re-derives cleanly', async () => {
    const { project, v140, d141 } = await buildFastScheme1ToScheme2Project(container);
    const v141 = unwrap(freezeProtocol(container, project.id, d141.id));
    await yieldTick();
    const ids = seedStage1And2Eligibility(project.id, v140.id, 2);
    unwrap(createOrUpdateStage3_4PilotSample(container, project.id, { recordIds: ids }));
    await yieldTick();

    const mockStart = unwrap(await startStage1Run(container, project.id, {
      stage: 'STAGE_4', protocolVersionId: v141.id, runKind: 'PILOT', targetScope: 'STAGE3_4_PILOT',
      provider: 'MOCK', modelId: 'mock-stage4', thinkingLevel: 'LOW', serviceTier: 'standard',
      maxOutputTokens: 65536, stream: true, concurrency: 2, minDelayMs: 0, budgetCapUsd: 0,
      skipPreRunBackup: true,
    }));
    expect(mockStart.stage).toBe('STAGE_4');
    expect(mockStart.stream).toBe(true);
    expect(mockStart.maxOutputTokens).toBe(65536);

    const stepRes = unwrap(await executeStage1RunStep(container, project.id, mockStart.id, 2));
    expect(stepRes.run.status).toBe('COMPLETED');
    expect(stepRes.run.completedJobs).toBe(2);

    expect(container.coding.listAllCurrent(project.id).length).toBe(2);
    expect(rederiveStage1Run(container, project.id, mockStart.id).ok).toBe(true);
  }, 120_000);

  it('Part 2 & 3: gates legacy coding action:run in production, loads Coding queue across schemes with PILOT_SAMPLE and saves blind human coding before AI exists', async () => {
    const { project, v140, d141 } = await buildFastScheme1ToScheme2Project(container);
    const v141 = unwrap(freezeProtocol(container, project.id, d141.id));
    const ids = seedStage1And2Eligibility(project.id, v140.id, 6);
    unwrap(createOrUpdateStage3_4PilotSample(container, project.id, { recordIds: ids.slice(0, 2) }));

    const wbResBefore = await handleGetCodingWorkbench(project.id, new Request(`http://127.0.0.1/api/projects/${project.id}/coding`), container);
    expect(wbResBefore.status).toBe(200);
    const wbBefore = (await wbResBefore.json()) as {
      stats: { totalRecords: number; aiCodedCount: number; humanCodedCount: number };
      pilotRecordIds: string[];
      items: Array<{ record: { id: string }; pilotBlindPending: boolean; codingRecord: { coderType: string } | null }>;
    };
    expect(wbBefore.stats.totalRecords).toBe(6);
    expect(wbBefore.stats.aiCodedCount).toBe(0);
    expect(wbBefore.items).toHaveLength(6);
    expect(wbBefore.pilotRecordIds).toHaveLength(2);
    expect(wbBefore.items.filter((i) => wbBefore.pilotRecordIds.includes(i.record.id) && i.pilotBlindPending)).toHaveLength(2);
    expect(wbBefore.items.every((i) => i.codingRecord === null)).toBe(true);

    const pilotRecordId = ids[0]!;
    const completeFields: Record<string, unknown> = {};
    for (const f of (v141.codebook as unknown as { fields: ReadonlyArray<{ id: string; type: string; codes?: ReadonlyArray<{ code: string }> }> }).fields) {
      if (f.type === 'item_list') completeFields[f.id] = { status: 'NR', items: [] };
      else if (f.type === 'measurement' || f.id === 'trial_duration') completeFields[f.id] = { value: null, status: 'NR', unit: null, raw: null, evidence_ids: [] };
      else completeFields[f.id] = { codes: [f.codes?.some((c) => c.code === 'NR') ? 'NR' : (f.codes?.[0]?.code ?? 'NR')], evidence_ids: ['ev-1'] };
    }
    const savedHuman = reviewCodingRecord(container, {
      projectId: project.id,
      recordId: pilotRecordId,
      reviewerId: 'researcher',
      protocolVersionId: v141.id,
      payload: {
        evidence: [{ id: 'ev-1', quote: 'Digital twin accuracy measured on edge node', location: 'page 1', quote_verified: 'EXACT' }],
        fields: {
          ...(completeFields as Record<string, never>),
          twin_label: { codes: ['DT_SELF'], evidence_ids: ['ev-1'] },
        },
      },
    });
    expect(savedHuman.coderType).toBe('HUMAN');
    expect(savedHuman.protocolVersionId).toBe(v141.id);

    const wbResAfter = await handleGetCodingWorkbench(project.id, new Request(`http://127.0.0.1/api/projects/${project.id}/coding`), container);
    const wbAfter = (await wbResAfter.json()) as typeof wbBefore;
    const pilotItem = wbAfter.items.find((i) => i.record.id === pilotRecordId)!;
    expect(pilotItem.codingRecord?.coderType).toBe('HUMAN');
    expect(pilotItem.pilotBlindPending).toBe(false);
    expect(wbAfter.stats.aiCodedCount).toBe(0);
    expect(wbAfter.stats.humanCodedCount).toBe(1);

    const origEnv = process.env.NODE_ENV;
    const origPw = process.env.PLAYWRIGHT;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      delete process.env.PLAYWRIGHT;
      const blockedResp = await handlePostCodingAction(
        project.id,
        new Request(`http://127.0.0.1/api/projects/${project.id}/coding`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'run', protocolVersionId: v141.id, modelId: 'mock-stage4', thinkingLevel: 'HIGH', provider: 'MOCK' }),
        }),
        container
      );
      expect(blockedResp.status).toBe(400);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = origEnv;
      if (origPw === undefined) delete process.env.PLAYWRIGHT;
      else process.env.PLAYWRIGHT = origPw;
    }
  });
});
