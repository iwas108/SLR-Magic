import { describe, expect, it } from 'vitest';
import { createContainer } from '../../infra/container';
import {
  listProjectRunsOverview,
  startStage1Run,
} from '../use-cases/run-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';

async function setupTestProject() {
  const container = await createContainer({ dbPath: ':memory:' });
  const projRes = createProject(container, {
    name: 'Memory Optimization Test Project',
    description: 'Testing runs overview payload and memory efficiency',
  });
  if (!projRes.ok) throw new Error('Failed to create test project');
  const projectId = projRes.value.id;

  const seedRes = seedProtocolFromDocs(container, projectId);
  if (!seedRes.ok) throw new Error('Failed to seed protocol');
  const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
  if (!freezeRes.ok) throw new Error('Failed to freeze protocol');
  const protocolVersionId = freezeRes.value.id;

  return { container, projectId, protocolVersionId };
}

describe('Runs Overview Memory & Payload Optimization', () => {
  it('omits large rawRequestJson prompts, truncates raw responses, and limits jobs/calls in overview', async () => {
    const { container, projectId, protocolVersionId } = await setupTestProject();

    // Seed 15 records with simulated long texts
    for (let i = 0; i < 15; i++) {
      createManualRecord(container, projectId, {
        title: `Paper ${i}: Scalable Machine Learning for Digital Twins in Production Engineering`,
        authors: 'Researcher A, Researcher B',
        year: '2026',
        doi: `10.1234/mem-${i}`,
        abstract: 'Detailed abstract '.repeat(50),
      });
    }

    const startRes = await startStage1Run(container, projectId, {
      protocolVersionId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-model',
      thinkingLevel: 'LOW',
      targetScope: 'ALL_UNSCREENED',
      concurrency: 5,
      minDelayMs: 0,
      budgetCapUsd: 10,
    });
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;
    const runId = startRes.value.id;

    // Execute run steps to complete all 15 records
    const stepRes = await executeStage1RunStep(container, projectId, runId, 15);
    expect(stepRes.ok).toBe(true);

    // Fetch overview
    const overviewRes = listProjectRunsOverview(container, projectId, runId);
    expect(overviewRes.ok).toBe(true);
    if (!overviewRes.ok) return;

    const overview = overviewRes.value;

    // 1. Verify activeRunCalls omits rawRequestJson (must be null) to avoid multi-MB prompt transfers
    expect(overview.activeRunCalls.length).toBeGreaterThan(0);
    expect(overview.activeRunCalls.length).toBeLessThanOrEqual(50);
    for (const call of overview.activeRunCalls) {
      expect(call.rawRequestJson).toBeNull();
      expect(call.rawResponseText.length).toBeLessThanOrEqual(100);
      expect(call.inputTokens).toBeGreaterThan(0);
      expect(call.outputTokens).toBeGreaterThan(0);
    }

    // 2. Verify activeRunJobs is capped and contains execution jobs
    expect(overview.activeRunJobs.length).toBeGreaterThan(0);
    expect(overview.activeRunJobs.length).toBeLessThanOrEqual(150);

    // 3. Verify activeRunTelemetry computed correctly via lightweight getRunTelemetryCalls
    expect(overview.activeRunTelemetry).toBeDefined();
    expect(overview.activeRunTelemetry?.totalCalls).toBe(15);
    expect(overview.activeRunTelemetry?.completedJobs).toBe(15);
    expect(overview.activeRunTelemetry?.totalResults).toBe(15);
    expect(overview.activeRunTelemetry?.totalInputTokens).toBeGreaterThan(0);

    // 4. Verify total serialized JSON payload size is compact (< 52 KB, vs earlier 15-50 MB)
    // Baseline before M5.26 was 49.73 KB; M5.26 call metadata (streamed, segments) adds 0.44 KB (450 bytes) -> 50.17 KB
    const jsonString = JSON.stringify(overview);
    const sizeInKb = jsonString.length / 1024;
    expect(sizeInKb).toBeLessThan(52);

    // 5. Verify direct job counts query
    const counts = container.screening.getRunJobCounts!(projectId, runId);
    expect(counts.total).toBe(15);
    expect(counts.completed).toBe(15);
    expect(counts.running).toBe(0);
    expect(counts.queued).toBe(0);
    expect(counts.failed).toBe(0);
  });
});
