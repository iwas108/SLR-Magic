import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createManualRecord,
  toggleRecordTag,
} from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import {
  freezeProtocol,
  seedProtocolFromDocs,
} from '@/application/use-cases/protocol-use-cases';
import { executeStage1RunStep } from '@/application/use-cases/run-executor-use-cases';
import { startStage1Run } from '@/application/use-cases/run-use-cases';
import {
  drawAuditSample,
  getValidationWorkbench,
  submitSampleBlindDecision,
} from '@/application/use-cases/validation-use-cases';
import { createContainer, type AppContainer } from '@/infra/container';

describe('M5 Validation - 20-Record Blind Exclusion Audit', () => {
  let tmpDir: string;
  let container: AppContainer;
  let projectId: string;
  let frozenProtocolId: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m5-audit-test-'));
    container = await createContainer({
      dbPath: path.join(tmpDir, 'test.sqlite'),
      backupDir: path.join(tmpDir, 'backups'),
    });
    const projRes = createProject(container, {
      name: 'M5 Validation Study',
      description: 'Testing C11 validation workbench',
    });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) throw new Error('Failed to create project');
    projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    expect(seedRes.ok).toBe(true);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
    expect(freezeRes.ok).toBe(true);
    if (!freezeRes.ok) throw new Error('Failed to freeze protocol');
    frozenProtocolId = freezeRes.value.id;
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('draws a 20-record Stage 1 exclusion audit sample, hides AI decisions until blind review completes, and computes audit FN rate', async () => {
    expect(getValidationWorkbench(container, 'missing-proj').ok).toBe(false);
    expect(
      drawAuditSample(container, {
        projectId: 'missing-proj',
        sampleType: 'STAGE1_EXCLUSION_AUDIT',
        targetSize: 5,
        seed: 's',
      }).ok
    ).toBe(false);

    for (let i = 1; i <= 22; i += 1) {
      const recRes = createManualRecord(container, projectId, {
        title: `Systematic literature review of digital twins part ${i}`,
        abstract: `This systematic review and survey synthesizes literature on digital twins (${i}).`,
        authors: 'Author A',
        year: '2025',
      });
      expect(recRes.ok).toBe(true);
    }

    for (let i = 1; i <= 2; i += 1) {
      const recRes = createManualRecord(container, projectId, {
        title: `Real-time state estimation digital twin on STM32 microcontroller ${i}`,
        abstract: `We deploy an extended Kalman filter digital twin on an STM32H7 microcontroller connected to a motor testbed with 1.8 ms latency.`,
        authors: 'Author B',
        year: '2025',
      });
      expect(recRes.ok).toBe(true);
      if (recRes.ok && recRes.value.recordId) {
        toggleRecordTag(
          container,
          projectId,
          recRes.value.recordId,
          'benchmark'
        );
      }
    }

    const startRes = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      concurrency: 2,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;
    await executeStage1RunStep(container, projectId, startRes.value.id, 30);

    const badDraw = drawAuditSample(container, {
      projectId,
      sampleType: 'STAGE1_EXCLUSION_AUDIT',
      targetSize: 20,
      seed: '   ',
    });
    expect(badDraw.ok).toBe(false);

    const drawRes = drawAuditSample(container, {
      projectId,
      sampleType: 'STAGE1_EXCLUSION_AUDIT',
      targetSize: 20,
      seed: 'audit-seed-2026-m5',
    });
    expect(drawRes.ok).toBe(true);
    if (!drawRes.ok) return;
    expect(drawRes.value.sample.targetSize).toBe(20);
    expect(drawRes.value.sample.populationSize).toBe(22);
    expect(drawRes.value.members).toHaveLength(20);

    const wbBefore = getValidationWorkbench(
      container,
      projectId,
      drawRes.value.sample.id
    );
    expect(wbBefore.ok).toBe(true);
    if (!wbBefore.ok) return;
    expect(wbBefore.value.exclusionAuditReport?.isComplete).toBe(false);
    expect(wbBefore.value.exclusionAuditReport?.completedCount).toBe(0);
    expect(wbBefore.value.selectedSampleItems[0]?.aiDecisionRevealed).toBeNull();
    expect(wbBefore.value.benchmarkRecall.totalBenchmarks).toBe(2);
    expect(wbBefore.value.benchmarkRecall.stage1Recall).toBe(1);
    expect(wbBefore.value.benchmarkRecall.stage1PassTarget).toBe(true);

    expect(
      submitSampleBlindDecision(container, {
        projectId,
        sampleId: 'missing-sample',
        recordId: drawRes.value.members[0]!.recordId,
        decision: 'INCLUDE',
      }).ok
    ).toBe(false);
    expect(
      submitSampleBlindDecision(container, {
        projectId,
        sampleId: drawRes.value.sample.id,
        recordId: 'non-member-record',
        decision: 'INCLUDE',
      }).ok
    ).toBe(false);
    expect(
      submitSampleBlindDecision(container, {
        projectId,
        sampleId: drawRes.value.sample.id,
        recordId: drawRes.value.members[0]!.recordId,
        decision: 'EXCLUDE',
        exclusionCodes: [],
      }).ok
    ).toBe(false);

    for (let i = 0; i < drawRes.value.members.length; i += 1) {
      const m = drawRes.value.members[i]!;
      const isFn = i === 0;
      const subRes = submitSampleBlindDecision(container, {
        projectId,
        sampleId: drawRes.value.sample.id,
        recordId: m.recordId,
        decision: isFn ? 'INCLUDE' : 'EXCLUDE',
        exclusionCodes: isFn ? [] : ['EC-1'],
        rationale: isFn ? 'Contains primary experiment' : 'Confirmed review',
      });
      expect(subRes.ok).toBe(true);
    }

    const wbAfter = getValidationWorkbench(
      container,
      projectId,
      drawRes.value.sample.id
    );
    expect(wbAfter.ok).toBe(true);
    if (!wbAfter.ok) return;
    expect(wbAfter.value.exclusionAuditReport?.isComplete).toBe(true);
    expect(wbAfter.value.exclusionAuditReport?.completedCount).toBe(20);
    expect(wbAfter.value.exclusionAuditReport?.falseNegativeCount).toBe(1);
    expect(wbAfter.value.exclusionAuditReport?.trueNegativeCount).toBe(19);
    expect(wbAfter.value.exclusionAuditReport?.estimatedFnRate).toBe(0.05);
    expect(wbAfter.value.selectedSampleItems[0]?.aiDecisionRevealed).toBe(
      'EXCLUDE'
    );
  });

  it('A1: records without Stage 2 data have hasStage2HumanStandard as false in candidates', async () => {
    createManualRecord(container, projectId, {
      title: 'Digital Twin Survey Paper',
      abstract: 'Abstract for test paper',
      authors: 'Author C',
      year: '2025',
    });
    const { buildStageStatusMaps } = await import(
      '@/application/use-cases/validation-workbench-helper'
    );
    const records = container.identification.listRecords(projectId);
    const statusMaps = buildStageStatusMaps({
      records,
      stage1Results: [],
      stage2Results: [],
      stage1Human: [],
      stage2Human: [],
    });
    expect(statusMaps.candidates.length).toBeGreaterThan(0);
    for (const c of statusMaps.candidates) {
      expect(c.hasStage2HumanStandard).toBe(false);
    }
  });

  it('makes promoteAuditIncludeToHumanOverride idempotent and counts seeded duplicate promotions (Item 1)', async () => {
    const { promoteAuditIncludeToHumanOverride } = await import('@/application/use-cases/validation-use-cases');
    const recRes = createManualRecord(container, projectId, {
      title: 'Systematic literature review of digital twins',
      abstract: 'This systematic review and survey synthesizes literature on digital twins.',
      authors: 'Author A', year: '2025',
    });
    expect(recRes.ok).toBe(true);
    if (!recRes.ok) return;
    const recordId = recRes.value.recordId!;

    const startRes = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId, runKind: 'PILOT', provider: 'MOCK',
      modelId: 'mock-stage1-v2', thinkingLevel: 'LOW', concurrency: 1,
      minDelayMs: 0, budgetCapUsd: 0, targetScope: 'ALL_UNSCREENED',
    });
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;
    await executeStage1RunStep(container, projectId, startRes.value.id, 10);

    const drawRes = drawAuditSample(container, {
      projectId, sampleType: 'STAGE1_EXCLUSION_AUDIT', targetSize: 1, seed: 'idempotent-promote-seed',
    });
    expect(drawRes.ok).toBe(true);
    if (!drawRes.ok) return;
    const sampleId = drawRes.value.sample.id;

    const p1 = promoteAuditIncludeToHumanOverride(container, { projectId, recordId, sampleId, stage: 'STAGE_1' });
    expect(p1.ok).toBe(true);
    if (!p1.ok) return;

    const p2 = promoteAuditIncludeToHumanOverride(container, { projectId, recordId, sampleId, stage: 'STAGE_1' });
    expect(p2.ok).toBe(true);
    if (!p2.ok) return;
    expect(p2.value.id).toBe(p1.value.id);

    const decisionsAfterIdempotent = container.screening
      .listHumanDecisions(projectId, 'STAGE_1')
      .filter((h) => h.recordId === recordId && h.mode === 'STANDARD' && h.decision === 'INCLUDE');
    expect(decisionsAfterIdempotent).toHaveLength(1);

    const wb1 = getValidationWorkbench(container, projectId, sampleId);
    expect(wb1.ok).toBe(true);
    if (!wb1.ok) return;
    expect(wb1.value.selectedSampleItems[0]?.isPromoted).toBe(true);
    expect(wb1.value.duplicatePromotionsCount).toBe(0);

    container.screening.insertHumanDecision(projectId, {
      id: 'dup-promo-row-2', projectId, recordId, stage: 'STAGE_1', mode: 'STANDARD',
      sampleId: null, decision: 'INCLUDE', primaryCode: null, allCodes: [],
      qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Promoted from exclusion audit sample (discovered false negative)',
      protocolVersionId: frozenProtocolId, createdAt: new Date().toISOString(),
    });

    const wb2 = getValidationWorkbench(container, projectId, sampleId);
    expect(wb2.ok).toBe(true);
    if (!wb2.ok) return;
    expect(wb2.value.duplicatePromotionsCount).toBe(1);
    expect(container.validation.countDuplicatePromotions?.(projectId)).toBe(1);
  });
});

