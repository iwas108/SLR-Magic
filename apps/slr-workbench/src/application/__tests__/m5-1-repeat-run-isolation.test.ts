import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { getStage1ReviewWorkbench } from '../use-cases/review-use-cases';
import { createStageDecisionsExportStream } from '../use-cases/stage-decisions-export-use-cases';
import { getPrismaFlowDiagram } from '../use-cases/reporting-use-cases';
import { getValidationWorkbench } from '../use-cases/validation-use-cases';
import {
  createRunAndJobs,
  insertTestRecords,
  insertTestResult,
} from './m5-1-test-helpers';

async function streamToString(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let result = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    result += decoder.decode(value, { stream: true });
  }
  return result;
}

describe('M5.1 Repeat Run Isolation & Byte-Identical Invariant Tests', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m51-iso-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('guarantees repeat runs are strictly isolated from primary review, export, PRISMA, and Stage 2 eligibility', async () => {
    const projRes = createProject(container, { name: 'Repeat Run Isolation Project' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const seed = seedProtocolFromDocs(container, project.id);
    expect(seed.ok).toBe(true);
    const pvId = seed.ok ? seed.value.id : '';

    const recordData = Array.from({ length: 20 }, (_, i) => ({
      id: `rec-iso-${String(i).padStart(3, '0')}`,
      title: `Isolation Study Paper ${i}`,
    }));
    insertTestRecords(container, project.id, recordData);

    // Primary run: exclude half, include half
    const nowIso = container.clock.nowIso();
    const primaryRunId = 'run-primary-1';
    createRunAndJobs(
      container,
      project.id,
      primaryRunId,
      pvId,
      'PRODUCTION',
      recordData.map((r) => r.id),
      nowIso
    );

    for (let i = 0; i < recordData.length; i++) {
      const r = recordData[i]!;
      insertTestResult(container, project.id, {
        id: `res-pri-${i}`,
        runId: primaryRunId,
        recordId: r.id,
        decision: i < 10 ? 'INCLUDE' : 'EXCLUDE',
        primaryCode: i < 10 ? null : (i % 2 === 0 ? 'EC-1' : 'EC-2'),
        allCodes: i < 10 ? [] : [i % 2 === 0 ? 'EC-1' : 'EC-2'],
        nowIso,
      });
    }

    // Baseline captures
    const baselineReview = JSON.stringify(
      getStage1ReviewWorkbench(container, project.id, { stage: 'STAGE_1', protocolVersionId: pvId, limit: 100 })
    );
    const baselineExport = await streamToString(
      createStageDecisionsExportStream(container, project.id, 'STAGE_1', pvId)
    );
    const baselinePrisma = JSON.stringify(getPrismaFlowDiagram(container, project.id));
    const baselineValidation = getValidationWorkbench(container, project.id);
    expect(baselineValidation.ok).toBe(true);
    const baselineS2Eligible = baselineValidation.ok
      ? baselineValidation.value.populationCounts.stage1Included
      : -1;

    // Execute Repeat Run (with runKind: 'REPEAT_SAMPLE' and reversed decisions)
    const repeatRunId = 'run-repeat-1';
    createRunAndJobs(
      container,
      project.id,
      repeatRunId,
      pvId,
      'REPEAT_SAMPLE',
      recordData.slice(0, 5).map((r) => r.id),
      nowIso
    );

    for (let i = 0; i < 5; i++) {
      const r = recordData[i]!;
      insertTestResult(container, project.id, {
        id: `res-rep-${i}`,
        runId: repeatRunId,
        recordId: r.id,
        decision: 'EXCLUDE',
        primaryCode: 'EC-1',
        allCodes: ['EC-1'],
        nowIso,
      });
    }

    // Verify all 4 primary surfaces remain byte-identical
    const afterReview = JSON.stringify(
      getStage1ReviewWorkbench(container, project.id, { stage: 'STAGE_1', protocolVersionId: pvId, limit: 100 })
    );
    expect(afterReview).toBe(baselineReview);

    const afterExport = await streamToString(
      createStageDecisionsExportStream(container, project.id, 'STAGE_1', pvId)
    );
    expect(afterExport).toBe(baselineExport);

    const afterPrisma = JSON.stringify(getPrismaFlowDiagram(container, project.id));
    expect(afterPrisma).toBe(baselinePrisma);

    const afterValidation = getValidationWorkbench(container, project.id);
    expect(afterValidation.ok).toBe(true);
    if (!afterValidation.ok) return;

    expect(afterValidation.value.populationCounts.stage1Included).toBe(baselineS2Eligible);

    // Verify repeat run agreement stats are updated
    expect(afterValidation.value.repeatRunStage1.matrix.total).toBe(5);
    expect(afterValidation.value.repeatRunCriteriaStage1.length).toBe(3);
    const ec1Stat = afterValidation.value.repeatRunCriteriaStage1.find((c) => c.criterion === 'EC-1');
    expect(ec1Stat).toBeDefined();
    expect(ec1Stat?.agreement.matrix.total).toBe(5);
  });
});
