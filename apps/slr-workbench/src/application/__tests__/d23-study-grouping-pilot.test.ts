import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import {
  linkCompanionStudyRecord,
  unlinkCompanionStudyRecord,
} from '../use-cases/study-grouping-use-cases';
import { createOrUpdateStage3_4PilotSample } from '../use-cases/pilot-sample-use-cases';

function recordHumanDecisions(
  container: AppContainer,
  projectId: string,
  recordId: string
) {
  const nowIso = container.clock.nowIso();
  container.screening.insertHumanDecision(projectId, {
    id: `dec-s1-${recordId}`,
    projectId,
    recordId,
    stage: 'STAGE_1',
    mode: 'STANDARD',
    sampleId: null,
    decision: 'INCLUDE',
    primaryCode: 'NONE',
    allCodes: [],
    qaScoresJson: null,
    qaTotal: null,
    qaBand: null,
    rationale: 'Stage 1 include',
    protocolVersionId: null,
    createdAt: nowIso,
  });
  container.screening.insertHumanDecision(projectId, {
    id: `dec-s2-${recordId}`,
    projectId,
    recordId,
    stage: 'STAGE_2',
    mode: 'STANDARD',
    sampleId: null,
    decision: 'INCLUDE',
    primaryCode: 'NONE',
    allCodes: [],
    qaScoresJson: null,
    qaTotal: null,
    qaBand: null,
    rationale: 'Stage 2 include',
    protocolVersionId: null,
    createdAt: nowIso,
  });
}

describe('D23 Study Grouping (Pilot Protection)', () => {
  let container: AppContainer;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
  });

  afterEach(() => {
    container.close();
  });

  it('protects pilot sample: refuses linking when locked, requires confirmation when unlocked', async () => {
    const p = createProject(container, { name: 'Pilot Protection Project', description: '' });
    if (!p.ok) throw new Error('project failed');
    const projectId = p.value.id;
    const proto = seedProtocolFromDocs(container, projectId);
    if (!proto.ok) throw new Error('proto failed');

    const r1 = createManualRecord(container, projectId, { title: 'Primary Study', year: '2025' });
    const r2 = createManualRecord(container, projectId, { title: 'Companion Report', year: '2024' });
    if (!r1.ok || !r2.ok || !r1.value.recordId || !r2.value.recordId) throw new Error('records failed');
    const r1Id = r1.value.recordId;
    const r2Id = r2.value.recordId;

    recordHumanDecisions(container, projectId, r1Id);
    recordHumanDecisions(container, projectId, r2Id);

    // Draw pilot sample containing r2
    const pilotRes = createOrUpdateStage3_4PilotSample(container, projectId, {
      recordIds: [r2Id],
    });
    expect(pilotRes.ok).toBe(true);
    if (!pilotRes.ok) throw new Error('pilot draw failed');
    expect(pilotRes.value.sample.targetSize).toBe(1);

    // Linking without confirmRemoveFromPilot returns CONFLICT
    const attempt1 = linkCompanionStudyRecord(container, projectId, {
      recordId: r2Id,
      primaryStudyRecordId: r1Id,
      note: 'Companion link',
      confirmRemoveFromPilot: false,
    });
    expect(attempt1.ok).toBe(false);
    if (!attempt1.ok) {
      expect(attempt1.code).toBe('CONFLICT');
      expect(attempt1.error).toContain('Confirmation is required');
    }

    // Linking with confirmRemoveFromPilot: true succeeds and removes from pilot sample
    const attempt2 = linkCompanionStudyRecord(container, projectId, {
      recordId: r2Id,
      primaryStudyRecordId: r1Id,
      note: 'Companion link with confirmation',
      confirmRemoveFromPilot: true,
    });
    expect(attempt2.ok).toBe(true);

    const updatedSample = container.validation.findSampleById(projectId, pilotRes.value.sample.id);
    expect(updatedSample?.targetSize).toBe(0);
    const updatedMembers = container.validation.listSampleMembers(projectId, pilotRes.value.sample.id);
    expect(updatedMembers.length).toBe(0);

    // Unlink so r2 can be standalone again
    unlinkCompanionStudyRecord(container, projectId, { recordId: r2Id });

    // Draw pilot sample again and lock it with a run
    const pilotRes2 = createOrUpdateStage3_4PilotSample(container, projectId, {
      recordIds: [r2Id],
    });
    expect(pilotRes2.ok).toBe(true);
    if (!pilotRes2.ok) throw new Error('pilot draw 2 failed');

    // Simulate locked sample by inserting a run that points to it
    container.screening.insertRunWithJobs(projectId, {
      id: 'run-locked-pilot',
      projectId,
      protocolVersionId: proto.value.id,
      stage: 'STAGE_3',
      runKind: 'PILOT',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      spentUsd: 0,
      totalJobs: 1,
      completedJobs: 1,
      failedJobs: 0,
      promptSha256: 'mock-p',
      schemaSha256: 'mock-s',
      modelDataSha256: null,
      pdfTokensPerPage: null,
      temperature: null,
      serviceTier: 'standard',
      maxOutputTokens: null,
      startedAt: container.clock.nowIso(),
      finishedAt: container.clock.nowIso(),
      status: 'COMPLETED',
      provider: 'MOCK',
      modelId: 'mock-model',
      sampleId: pilotRes2.value.sample.id,
      createdAt: container.clock.nowIso(),
    }, []);

    // Now linking r2 is strictly refused because pilot sample is locked
    const attemptLocked = linkCompanionStudyRecord(container, projectId, {
      recordId: r2Id,
      primaryStudyRecordId: r1Id,
      note: 'Should fail locked sample',
      confirmRemoveFromPilot: true,
    });
    expect(attemptLocked.ok).toBe(false);
    if (!attemptLocked.ok) {
      expect(attemptLocked.code).toBe('CONFLICT');
      expect(attemptLocked.error).toContain('locked Stage 3/4 pilot sample');
    }
  });
});
