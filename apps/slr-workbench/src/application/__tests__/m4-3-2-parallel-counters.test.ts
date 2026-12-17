import { describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs, freezeProtocol } from '../use-cases/protocol-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';

async function setupTestApp(): Promise<{
  container: AppContainer;
  projectId: string;
  protocolId: string;
}> {
  const container = await createContainer({ dbPath: ':memory:', isWorker: true });
  const projRes = createProject(container, {
    name: 'M4.3.2 Parallel Counters Test',
    description: 'Atomic counters tests',
  });
  if (!projRes.ok) throw new Error(projRes.error);
  const projectId = projRes.value.id;
  const seedRes = seedProtocolFromDocs(container, projectId);
  if (!seedRes.ok) throw new Error(seedRes.error);
  const frozenRes = freezeProtocol(container, projectId, seedRes.value.id);
  if (!frozenRes.ok) throw new Error(frozenRes.error);
  return { container, projectId, protocolId: frozenRes.value.id };
}

describe('M4.3.2 Parallel Run Counter Increments', () => {
  it('5 parallel fake steps finishing in any order give completedJobs = 5', async () => {
    const { container, projectId, protocolId } = await setupTestApp();

    for (let i = 1; i <= 5; i++) {
      createManualRecord(container, projectId, {
        title: `Parallel Paper ${i}`,
        abstract: `Abstract for paper ${i}`,
        authors: 'Author Test',
        year: '2024',
      });
    }

    const runRes = await startStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      concurrency: 5,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(runRes.ok).toBe(true);
    if (!runRes.ok) return;
    const run = runRes.value;

    // Simulate 5 parallel fake steps finishing in arbitrary, non-deterministic order
    const randomDelays = [40, 10, 50, 20, 30];
    const parallelSteps = randomDelays.map(async (delayMs, idx) => {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      container.screening.incrementRunCounters(projectId, run.id, {
        completedJobs: 1,
        spentUsd: 0.001,
      });
      return idx;
    });

    await Promise.all(parallelSteps);

    const updated = container.screening.findRunById(projectId, run.id);
    expect(updated).not.toBeNull();
    expect(updated?.completedJobs).toBe(5);
    expect(updated?.spentUsd).toBeCloseTo(0.005, 5);
  });
});
