import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import {
  seedProtocolFromDocs,
  freezeProtocol,
  createDraftFromParent,
  updateProtocolDraft,
} from '../use-cases/protocol-use-cases';
import { previewStage1Run, startStage1Run } from '../use-cases/run-use-cases';
import { drawStage2Pilot } from '../use-cases/stage2-pilot-helper';
import {
  setupRecordsWithFiles,
  setupStage2ReferenceDecisions,
} from './m5-3-stage2-setup';
import type { ExclusionCode } from '@/domain/screening/types';

function unwrap<T>(res: { ok: boolean; value?: T; error?: unknown }): T {
  if (!res.ok || res.value === undefined) {
    throw new Error(`Unwrap failed: ${JSON.stringify(res)}`);
  }
  return res.value;
}

describe('M5.12 Mandate 4 Verification: Pilot Re-run and Skipped Records', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m512-m4-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('verifies Mandate 4: pilot re-run targets persisted sample, lists skipped records with reasons, and persists sampleId and sourceRunId', async () => {
    const project = unwrap(createProject(container, { name: 'Mandate 4 Pilot Rerun' }));
    const seed = unwrap(seedProtocolFromDocs(container, project.id));
    const v100 = unwrap(freezeProtocol(container, project.id, seed.id));

    const draft110 = unwrap(
      createDraftFromParent(container, project.id, v100.id, {
        bumpKind: 'minor',
        changeNote: 'Baseline v1.1.0',
      })
    );
    const v110 = unwrap(freezeProtocol(container, project.id, draft110.id));

    // Setup 60 records with files: 20 includes and 40 exclusions
    const records = setupRecordsWithFiles(container, project.id, 60);
    setupStage2ReferenceDecisions(container, project.id, records, 20);

    // Draw Stage 2 pilot sample
    const draw = unwrap(
      drawStage2Pilot(container, project.id, {
        seed: 'pilot-seed-42',
        overrideReason: 'Testing pilot with available 20 includes',
      })
    );
    expect(draw.sample.targetSize).toBe(60);

    // Start Stage 2 pilot run on v1.1.0
    const run110 = unwrap(
      await startStage1Run(container, project.id, {
        protocolVersionId: v110.id,
        stage: 'STAGE_2',
        runKind: 'PILOT',
        provider: 'MOCK',
        modelId: 'mock-model',
        thinkingLevel: 'LOW',
        concurrency: 1,
        minDelayMs: 0,
        budgetCapUsd: 10,
        targetScope: 'STAGE2_PILOT_82',
      })
    );
    expect(run110.sampleId).toBe(draw.sample.id);

    // Create v1.2.0 inheriting Stage 1, own Stage 2
    const draft120 = unwrap(
      createDraftFromParent(container, project.id, v110.id, {
        bumpKind: 'minor',
        changeNote: 'Stage 2 prompt revised',
      })
    );
    unwrap(
      updateProtocolDraft(container, project.id, draft120.id, {
        prompts: {
          ...draft120.prompts,
          stage2: {
            systemPrompt: `${v110.prompts.stage2.systemPrompt}\nExtra fulltext rules.`,
            userPrompt: v110.prompts.stage2.userPrompt,
          },
        },
      })
    );
    const v120 = unwrap(freezeProtocol(container, project.id, draft120.id));

    const futureIso = new Date(Date.now() + 100000).toISOString();
    // 1. Record 4 is human-excluded in Stage 1
    container.screening.insertHumanDecision(project.id, {
      id: 'hd-s1-rec-s2-004',
      projectId: project.id,
      recordId: 'rec-s2-004',
      stage: 'STAGE_1',
      protocolVersionId: v110.id,
      mode: 'STANDARD',
      decision: 'EXCLUDE',
      primaryCode: 'EC-1' as ExclusionCode,
      allCodes: ['EC-1' as ExclusionCode],
      qaScoresJson: '{}',
      qaTotal: null,
      qaBand: null,
      rationale: 'Not empirical study',
      sampleId: null,
      createdAt: futureIso,
    });

    // 2. Record 5 has its file marked as REJECT (failed PDF check)
    const file5 = container.fulltexts.findLatestFileByRecord(project.id, 'rec-s2-005');
    expect(file5).toBeDefined();
    if (file5) {
      container.fulltexts.insertFileCheckDecision(project.id, {
        id: 'fc-dec-rec-s2-005-reject',
        projectId: project.id,
        fileId: file5.id,
        action: 'REJECT',
        note: 'Corrupt PDF rejected',
        actor: 'researcher',
        createdAt: futureIso,
      });
    }

    // Preview Stage 2 pilot re-run on v1.2.0
    const prev = unwrap(
      previewStage1Run(container, project.id, {
        protocolVersionId: v120.id,
        stage: 'STAGE_2',
        provider: 'MOCK',
        modelId: 'mock-stage2',
        targetScope: 'STAGE2_PILOT_82',
      })
    );

    expect(prev.sampleId).toBe(draw.sample.id);
    expect(prev.sourceRunId).toBe(run110.id);
    expect(prev.targetRecordCount).toBe(58);
    expect(prev.skippedRecords).toBeDefined();
    expect(prev.skippedRecords?.length).toBe(2);

    const skip1 = prev.skippedRecords?.find((s) => s.recordId === 'rec-s2-004');
    expect(skip1?.reason).toBe('Not included in inherited Stage 1 pool');

    const skip2 = prev.skippedRecords?.find((s) => s.recordId === 'rec-s2-005');
    expect(skip2?.reason).toBe('PDF missing or ineligible');

    // Start pilot re-run on v1.2.0
    const run120 = unwrap(
      await startStage1Run(container, project.id, {
        protocolVersionId: v120.id,
        stage: 'STAGE_2',
        runKind: 'PILOT',
        provider: 'MOCK',
        modelId: 'mock-stage2',
        thinkingLevel: 'LOW',
        concurrency: 1,
        minDelayMs: 0,
        budgetCapUsd: 10,
        targetScope: 'STAGE2_PILOT_82',
      })
    );

    expect(run120.sampleId).toBe(draw.sample.id);
    expect(run120.sourceRunId).toBe(run110.id);

    // Verify only the 58 eligible records were queued as jobs
    const jobs = container.screening.listJobsByRun(project.id, run120.id);
    expect(jobs.length).toBe(58);
    expect(jobs.some((j) => j.recordId === 'rec-s2-004')).toBe(false);
    expect(jobs.some((j) => j.recordId === 'rec-s2-005')).toBe(false);
  });
});
