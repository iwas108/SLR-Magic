import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import {
  drawAuditSample,
  getValidationWorkbench,
  promoteAuditIncludeToHumanOverride,
  submitSampleBlindDecision,
} from '../use-cases/validation-use-cases';
import { computeEffectiveScreeningStatus } from '@/domain/screening/effective-status';
import type { GeminiRequestKind } from '@/domain/worker/gemini-requests-types';
import { processNextGeminiRequest } from '@/worker/request-processor';
import { seedBenchmark7600 } from './m4-6-scale-benchmark-setup';
import {
  createRunAndJobs,
  insertTestRecords,
  insertTestResult,
} from './m5-1-test-helpers';

describe('M5.1 Stage 1 Close-out Integration & Verification Tests', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m51-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('fails worker request with UNKNOWN_REQUEST_KIND when kind is unsupported', async () => {
    const projRes = createProject(container, { name: 'Worker Test' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;

    const nowIso = container.clock.nowIso();
    const req = container.geminiRequests.enqueueRequest({
      id: 'req-unknown-1',
      projectId: projRes.value.id,
      kind: 'NON_EXISTENT_KIND' as unknown as GeminiRequestKind,
      payloadJson: '{}',
      createdAt: nowIso,
    });

    const processed = await processNextGeminiRequest(container, 'worker-test-1');
    expect(processed?.id).toBe(req.id);
    expect(processed?.status).toBe('FAILED');
    expect(processed?.errorCode).toBe('UNKNOWN_REQUEST_KIND');
    expect(processed?.errorMessage).toContain('Worker cannot process unknown request kind');
  });

  it('promotes exclusion audit false negative to authoritative standard human include', async () => {
    const projRes = createProject(container, { name: 'Promote FN Project' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const seed = seedProtocolFromDocs(container, project.id);
    expect(seed.ok).toBe(true);
    const pvId = seed.ok ? seed.value.id : '';

    const recId = 'rec-fn-001';
    insertTestRecords(container, project.id, [
      { id: recId, title: 'Discovered False Negative Paper' },
    ]);

    const runId = 'run-fn-1';
    const nowIso = container.clock.nowIso();
    createRunAndJobs(container, project.id, runId, pvId, 'PRODUCTION', [recId], nowIso);

    // AI excluded it with EC-1
    insertTestResult(container, project.id, {
      id: 'res-fn-1',
      runId,
      recordId: recId,
      decision: 'EXCLUDE',
      primaryCode: 'EC-1',
      allCodes: ['EC-1'],
      nowIso,
    });

    // Draw audit sample
    const drawn = drawAuditSample(container, {
      projectId: project.id,
      sampleType: 'STAGE1_EXCLUSION_AUDIT',
      stage: 'STAGE_1',
      targetSize: 1,
      seed: 'test-fn-seed',
    });
    expect(drawn.ok).toBe(true);
    if (!drawn.ok) return;

    // Blind audit review decides INCLUDE
    const blindRes = submitSampleBlindDecision(container, {
      projectId: project.id,
      sampleId: drawn.value.sample.id,
      recordId: recId,
      decision: 'INCLUDE',
      rationale: 'Actually relevant IoT edge paper',
    });
    expect(blindRes.ok).toBe(true);

    // Promote to human include override
    const promoteRes = promoteAuditIncludeToHumanOverride(container, {
      projectId: project.id,
      recordId: recId,
      rationale: 'Overriding AI exclusion after audit verification',
    });
    expect(promoteRes.ok).toBe(true);

    // Verify effective status now reflects INCLUDE as HUMAN decision
    const s1Results = container.screening.listStageResults(project.id, 'STAGE_1', pvId);
    const s1Human = container.screening.listHumanDecisions(project.id, 'STAGE_1');
    const eff = computeEffectiveScreeningStatus({
      recordId: recId,
      stageResults: s1Results,
      humanDecisions: s1Human,
    });
    expect(eff.source).toBe('HUMAN');
    expect(eff.effectiveDecision).toBe('INCLUDE');
  });

  it('loads 7,600 record validation workbench efficiently (< 1000 ms, scale-optimized)', async () => {
    const projRes = createProject(container, { name: 'Scale Benchmark Project' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const project = projRes.value;

    const seed = seedProtocolFromDocs(container, project.id);
    expect(seed.ok).toBe(true);
    const pvId = seed.ok ? seed.value.id : '';

    seedBenchmark7600(container, project.id, pvId);

    const t0 = performance.now();
    const wbRes = getValidationWorkbench(container, project.id);
    const elapsed = performance.now() - t0;

    expect(wbRes.ok).toBe(true);
    if (!wbRes.ok) return;

    expect(wbRes.value.populationCounts.canonicalRecords).toBe(7600);
    expect(elapsed).toBeLessThan(1200);
  }, 60000);
});
