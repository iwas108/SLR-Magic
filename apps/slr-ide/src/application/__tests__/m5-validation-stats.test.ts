import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import {
  createProject,
  deleteProject,
} from '@/application/use-cases/project-use-cases';
import {
  freezeProtocol,
  seedProtocolFromDocs,
} from '@/application/use-cases/protocol-use-cases';
import { submitHumanStage1Decision } from '@/application/use-cases/review-use-cases';
import { executeStage1RunStep } from '@/application/use-cases/run-executor-use-cases';
import { startStage1Run } from '@/application/use-cases/run-use-cases';
import {
  classifyV1Disagreement,
  drawAuditSample,
  getValidationWorkbench,
  submitSampleBlindDecision,
} from '@/application/use-cases/validation-use-cases';
import type { CodingDerivedVariables } from '@/domain/coding/types';
import { createContainer, type AppContainer } from '@/infra/container';
import { sampleMembersTable, samplesTable } from '@/infra/db/schema';

describe('M5 Validation - Repeat-Run, Intra-Rater, v1 Comparison & Delete Cascade', () => {
  let tmpDir: string;
  let container: AppContainer;
  let projectId: string;
  let frozenProtocolId: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m5-stats-test-'));
    container = await createContainer({
      dbPath: path.join(tmpDir, 'test.sqlite'),
      backupDir: path.join(tmpDir, 'backups'),
    });
    const projRes = createProject(container, {
      name: 'M5 Validation Stats Study',
      description: 'Testing C11 validation statistics',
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

  it('computes repeat-run, intra-rater, and v1 reference disagreement classification', async () => {
    const recRes = createManualRecord(container, projectId, {
      title: 'Edge digital twin observer on Raspberry Pi for wind turbine',
      abstract:
        'We implement a Kalman observer digital twin on a Raspberry Pi 4 connected to a physical wind turbine testbed with 4 ms runtime latency.',
      authors: 'Author C',
      year: '2025',
    });
    expect(recRes.ok).toBe(true);
    if (!recRes.ok || !recRes.value.recordId) return;
    const recordId = recRes.value.recordId;

    for (let r = 1; r <= 2; r += 1) {
      const run = await startStage1Run(container, projectId, {
        protocolVersionId: frozenProtocolId,
        runKind: r === 1 ? 'PILOT' : 'REPEAT_SAMPLE',
        provider: 'MOCK',
        modelId: 'mock-stage1-v2',
        thinkingLevel: 'LOW',
        concurrency: 1,
        minDelayMs: 0,
        budgetCapUsd: 0,
        targetScope: r === 1 ? 'CUSTOM_LIMIT' : 'REPEAT_SAMPLE',
        maxRecords: 10,
      });
      if (run.ok) {
        await executeStage1RunStep(container, projectId, run.value.id, 10);
      }
    }

    submitHumanStage1Decision(container, projectId, {
      recordId,
      decision: 'INCLUDE',
      exclusionCodes: [],
      rationale: 'Standard review include',
    });

    const intraDraw = drawAuditSample(container, {
      projectId,
      sampleType: 'INTRA_RATER',
      stage: 'STAGE_1',
      targetSize: 1,
      seed: 'intra-seed-1',
    });
    expect(intraDraw.ok).toBe(true);
    if (intraDraw.ok) {
      const intraSub = submitSampleBlindDecision(container, {
        projectId,
        sampleId: intraDraw.value.sample.id,
        recordId,
        decision: 'INCLUDE',
        rationale: 'Second blind pass by same rater',
      });
      expect(intraSub.ok).toBe(true);
    }

    const s2Draw = drawAuditSample(container, {
      projectId,
      sampleType: 'STAGE2_PILOT',
      stage: 'STAGE_2',
      targetSize: 1,
      seed: 's2-pilot-seed',
    });
    expect(s2Draw.ok).toBe(true);
    if (s2Draw.ok) {
      const s2Sub = submitSampleBlindDecision(container, {
        projectId,
        sampleId: s2Draw.value.sample.id,
        recordId,
        decision: 'EXCLUDE',
        exclusionCodes: ['EC-5'],
        rationale: 'Stage 2 blind pilot exclusion',
      });
      expect(s2Sub.ok).toBe(true);
      const wbS2 = getValidationWorkbench(
        container,
        projectId,
        s2Draw.value.sample.id
      );
      expect(wbS2.ok).toBe(true);
    }

    expect(
      classifyV1Disagreement(container, {
        projectId,
        recordId: 'missing-rec',
        stage: 'STAGE_1',
        disagreementLabel: 'V1_ERROR',
      }).ok
    ).toBe(false);

    container.identification.insertReferenceDecisions(projectId, [
      {
        id: 'ref-v1-1',
        projectId,
        recordId,
        sourceLabel: 'v1_ai',
        stage: 'STAGE_1',
        decision: 'EXCLUDE',
        exclusionCode: 'EC-3',
        disagreementLabel: null,
        notes: '',
        createdAt: '2026-10-17T00:00:00.000Z',
      },
    ]);

    const classifyRes = classifyV1Disagreement(container, {
      projectId,
      recordId,
      stage: 'STAGE_1',
      disagreementLabel: 'INTENDED_D1_D5',
      notes: 'Observer-based twin included under Decision D1',
    });
    expect(classifyRes.ok).toBe(true);

    const wb = getValidationWorkbench(container, projectId);
    expect(wb.ok).toBe(true);
    if (!wb.ok) return;
    expect(wb.value.repeatRunStage1.matrix.total).toBe(1);
    expect(wb.value.repeatRunStage1.percentAgreement).toBe(1);
    expect(wb.value.intraRaterStage1.matrix.total).toBe(1);
    expect(wb.value.intraRaterStage1.percentAgreement).toBe(1);
    expect(wb.value.v1ComparisonStage1.disagreementCounts.INTENDED_D1_D5).toBe(1);

    const delRes = deleteProject(container, { projectId });
    expect(delRes.ok).toBe(true);
    const remainingSamples = container.dbHandle.db
      .select()
      .from(samplesTable)
      .all();
    const remainingMembers = container.dbHandle.db
      .select()
      .from(sampleMembersTable)
      .all();
    expect(remainingSamples).toHaveLength(0);
    expect(remainingMembers).toHaveLength(0);
  });

  it('computes blind coding sample agreement in validation workbench', async () => {
    const recRes = createManualRecord(container, projectId, {
      title: 'Edge digital twin architecture',
      authors: 'A. Researcher',
      year: '2024',
      venue: 'IEEE Trans',
    });
    expect(recRes.ok).toBe(true);
    if (!recRes.ok || !recRes.value.recordId) return;
    const recordId = recRes.value.recordId;

    const now = container.clock.nowIso();
    const sampleId = 'sample-bc-1';
    container.validation.insertSampleWithMembers(
      projectId,
      {
        id: sampleId,
        projectId,
        sampleType: 'BLIND_CODING',
        stage: 'STAGE_4',
        seed: 'seed-coding-sample',
        targetSize: 1,
        populationSize: 1,
        createdAt: now,
      },
      [
        {
          id: 'sm-bc-1',
          projectId,
          sampleId,
          recordId,
          sampleOrder: 1,
          createdAt: now,
        },
      ]
    );

    container.coding.insertCodingRecord(projectId, {
      id: 'code-ai-1',
      projectId,
      recordId,
      protocolVersionId: null,
      coderType: 'AI',
      coderId: 'mock-llm',
      codebookVersion: 'v1.0.0',
      codebookSha256: 'sha',
      promptTemplateId: 'tpl',
      promptHash: 'phash',
      llmAuditLogId: null,
      payload: { evidence: [], fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: [] } } },
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: {} as unknown as CodingDerivedVariables,
      status: 'VALID',
      supersededBy: null,
      createdAt: now,
    });

    container.coding.insertCodingRecord(projectId, {
      id: 'code-human-1',
      projectId,
      recordId,
      protocolVersionId: null,
      coderType: 'HUMAN',
      coderId: 'researcher-1',
      codebookVersion: 'v1.0.0',
      codebookSha256: 'sha',
      promptTemplateId: 'tpl',
      promptHash: 'phash',
      llmAuditLogId: null,
      payload: { evidence: [], fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: [] } } },
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: {} as unknown as CodingDerivedVariables,
      status: 'VALID',
      supersededBy: null,
      createdAt: now,
    });

    const wb = getValidationWorkbench(container, projectId);
    expect(wb.ok).toBe(true);
    if (!wb.ok) return;
    expect(wb.value.codingCheckReport).not.toBeNull();
    expect(wb.value.codingCheckReport?.totalPapers).toBe(1);
    expect(wb.value.codingCheckReport?.items.length).toBe(18);
  });
});
