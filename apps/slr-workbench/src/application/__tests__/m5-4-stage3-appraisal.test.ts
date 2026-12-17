import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { SimulatedUnpaywallClient } from '@/test-support/retrieval/simulated-unpaywall-client';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';
import { attachManualFullText } from '../use-cases/fulltext-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject, deleteProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import {
  getStage1ReviewWorkbench,
  submitHumanStage1Decision,
  submitHumanStage3Decision,
} from '../use-cases/review-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { previewStage1Run, rederiveStage1Run, startStage1Run } from '../use-cases/run-use-cases';

const SAMPLE_FULL_TEXT = `
Smart Building Energy Optimization using Physics-Informed Neural Networks.
Methodological Details:
The building thermal model was calibrated using measured sensor telemetry over 12 months.
Sensors: 40 temperature and airflow probes sampled at 1 Hz across 4 thermal zones.
Energy savings were compared against standard rule-based baseline control.
Simulation uncertainties were bounded within +/- 5% error margin.
All code and training datasets are available at https://github.com/example/pinn-building-energy.
`;

describe('M5.4 Stage 3 Quality Appraisal Application Use Cases', () => {
  let tempDir: string;
  let pdfFolder: string;
  let container: AppContainer;
  let projectId: string;
  let frozenProtocolId: string;
  let rec1Id: string;
  let rec2Id: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m54-test-'));
    pdfFolder = path.join(tempDir, 'pdfs');
    fs.mkdirSync(pdfFolder, { recursive: true });

    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
      pdfLibraryDir: pdfFolder,
      unpaywallClient: new SimulatedUnpaywallClient(),
    });

    const p = createProject(container, { name: 'M5.4 QA Project', description: 'Stage 3 quality appraisal tests' });
    if (!p.ok) throw new Error(p.error);
    projectId = p.value.id;

    const seed = seedProtocolFromDocs(container, projectId);
    if (!seed.ok) throw new Error(seed.error);
    const frozen = freezeProtocol(container, projectId, seed.value.id);
    if (!frozen.ok) throw new Error(frozen.error);
    frozenProtocolId = frozen.value.id;

    const r1 = createManualRecord(container, projectId, {
      title: 'PINN for Building Energy Optimization', year: '2024',
      doi: '10.1016/j.enbuild.2024.01', venue: 'Energy and Buildings',
      authors: 'Alice Smith, Bob Jones',
      abstract: 'We apply physics-informed neural networks for building HVAC energy management.',
    });
    if (!r1.ok) throw new Error(r1.error);
    rec1Id = r1.value.recordId!;

    const r2 = createManualRecord(container, projectId, {
      title: 'Deep RL for HVAC Control in Commercial Facilities', year: '2023',
      doi: '10.1016/j.enbuild.2023.02', venue: 'Applied Energy',
      authors: 'Carol White',
      abstract: 'Reinforcement learning for chillers in commercial office buildings.',
    });
    if (!r2.ok) throw new Error(r2.error);
    rec2Id = r2.value.recordId!;

    const pdf1 = await createSimpleTestPdf('PINN for Building Energy Optimization', SAMPLE_FULL_TEXT, '10.1016/j.enbuild.2024.01');
    await attachManualFullText(container, projectId, { recordId: rec1Id, fileName: 'rec1.pdf', rawContent: pdf1 });

    const pdf2 = await createSimpleTestPdf('Deep RL for HVAC Control in Commercial Facilities', SAMPLE_FULL_TEXT, '10.1016/j.enbuild.2023.02');
    await attachManualFullText(container, projectId, { recordId: rec2Id, fileName: 'rec2.pdf', rawContent: pdf2 });

    submitHumanStage1Decision(container, projectId, {
      recordId: rec1Id, stage: 'STAGE_1', decision: 'INCLUDE', exclusionCodes: [],
      rationale: 'Included in Stage 1 title/abstract screening',
    });
    submitHumanStage1Decision(container, projectId, {
      recordId: rec2Id, stage: 'STAGE_1', decision: 'INCLUDE', exclusionCodes: [],
      rationale: 'Included in Stage 1 title/abstract screening',
    });
  });

  afterEach(() => {
    deleteProject(container, { projectId });
    container.sqlite.close();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  it('only targets records with confirmed Stage 2 human inclusion', async () => {
    // 1. Stage 2 run on rec1 and rec2
    const runS2 = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      stage: 'STAGE_2',
      runKind: 'PILOT',
      targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK',
      modelId: 'mock-stage2-v2',
      thinkingLevel: 'HIGH',
      concurrency: 2,
      minDelayMs: 0,
      budgetCapUsd: 0,
    });
    expect(runS2.ok).toBe(true);
    if (!runS2.ok) return;

    await executeStage1RunStep(container, projectId, runS2.value.id, 10);
    rederiveStage1Run(container, projectId, runS2.value.id);

    // AI included rec1 in Stage 2, but NO human decision yet.
    // Previewing Stage 3 must show 0 eligible records because human inclusion is required.
    const prevBeforeHuman = previewStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      stage: 'STAGE_3',
      targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK',
      modelId: 'mock-stage3-v2',
    });
    expect(prevBeforeHuman.ok).toBe(true);
    if (prevBeforeHuman.ok) {
      expect(prevBeforeHuman.value.targetRecordCount).toBe(0);
    }

    // Now confirm human inclusion on rec1 in Stage 2
    const humS2 = submitHumanStage1Decision(container, projectId, {
      recordId: rec1Id, stage: 'STAGE_2', decision: 'INCLUDE',
      exclusionCodes: [], rationale: 'Confirmed eligibility in Stage 2 review',
    });
    expect(humS2.ok).toBe(true);

    // And human exclude on rec2
    submitHumanStage1Decision(container, projectId, {
      recordId: rec2Id, stage: 'STAGE_2', decision: 'EXCLUDE',
      exclusionCodes: ['EC-4'], rationale: 'Simulation only',
    });

    // Previewing Stage 3 now shows exactly 1 record (rec1Id)
    const prevAfterHuman = previewStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId, stage: 'STAGE_3', targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK', modelId: 'mock-stage3-v2',
    });
    expect(prevAfterHuman.ok).toBe(true);
    if (prevAfterHuman.ok) {
      expect(prevAfterHuman.value.targetRecordCount).toBe(1);
    }
  });

  it('executes Stage 3 appraisal run and routes to human queue with needsHuman = true', async () => {
    // Stage 2 include rec1
    submitHumanStage1Decision(container, projectId, {
      recordId: rec1Id, stage: 'STAGE_2', decision: 'INCLUDE',
      exclusionCodes: [], rationale: 'Human included',
    });

    const runS3 = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId, stage: 'STAGE_3', runKind: 'PRODUCTION',
      targetScope: 'ALL_UNSCREENED', provider: 'MOCK', modelId: 'mock-stage3-v2',
      thinkingLevel: 'HIGH', concurrency: 1, minDelayMs: 0, budgetCapUsd: 0,
    });
    expect(runS3.ok).toBe(true);
    if (!runS3.ok) return;

    const stepRes = await executeStage1RunStep(container, projectId, runS3.value.id, 10);
    expect(stepRes.ok && stepRes.value.run.status).toBe('COMPLETED');

    rederiveStage1Run(container, projectId, runS3.value.id);

    // Verify workbench routing
    const wb = getStage1ReviewWorkbench(container, projectId, {
      stage: 'STAGE_3',
      filter: 'NEEDS_HUMAN',
    });
    expect(wb.ok).toBe(true);
    if (wb.ok) {
      expect(wb.value.counts.needsHumanCount).toBe(1);
      expect(wb.value.items.length).toBe(1);
      expect(wb.value.items[0]!.status.needsHuman).toBe(true);
      expect(wb.value.items[0]!.status.source).toBe('AI');
    }
  });

  it('enforces mandatory human verification and required rationale note when modifying score', async () => {
    // Stage 2 include rec1
    submitHumanStage1Decision(container, projectId, {
      recordId: rec1Id,
      stage: 'STAGE_2',
      decision: 'INCLUDE',
      exclusionCodes: [],
      rationale: 'Human included',
    });

    const runS3 = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      stage: 'STAGE_3',
      runKind: 'PRODUCTION',
      targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK',
      modelId: 'mock-stage3-v2',
      thinkingLevel: 'HIGH',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
    });
    if (!runS3.ok) throw new Error(runS3.error);
    await executeStage1RunStep(container, projectId, runS3.value.id, 10);
    rederiveStage1Run(container, projectId, runS3.value.id);

    // Attempt to modify score with empty rationale -> must fail
    const badHum = submitHumanStage3Decision(container, projectId, {
      recordId: rec1Id,
      qaScores: { QA1: 0, QA2: 1, QA3: 1, QA4: 1, QA5: 1, QA6: 1, QA7: 1, QA8: 1 },
      rationale: '   ',
    });
    expect(badHum.ok).toBe(false);
    if (!badHum.ok) {
      expect(badHum.error).toMatch(/rationale note is required when modifying quality appraisal scores/i);
    }

    // Submit with rationale -> succeeds
    const goodHum = submitHumanStage3Decision(container, projectId, {
      recordId: rec1Id,
      qaScores: { QA1: 0, QA2: 1, QA3: 1, QA4: 1, QA5: 1, QA6: 1, QA7: 1, QA8: 1 },
      rationale: 'Downgraded QA1 due to insufficient validation telemetry',
    });
    expect(goodHum.ok).toBe(true);
    if (goodHum.ok) {
      expect(goodHum.value.effectiveStatus.source).toBe('HUMAN');
      expect(goodHum.value.effectiveStatus.needsHuman).toBe(false);
      expect(goodHum.value.effectiveStatus.effectiveQaTotal).toBe(7.0);
      expect(goodHum.value.effectiveStatus.effectiveQaBand).toBe('HIGH');
    }
  });



  it('allows human reviewer to confirm AI scores unchanged without a rationale note', async () => {
    // Stage 2 include rec1
    submitHumanStage1Decision(container, projectId, {
      recordId: rec1Id,
      stage: 'STAGE_2',
      decision: 'INCLUDE',
      exclusionCodes: [],
      rationale: 'Human included in Stage 2',
    });

    const runS3 = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      stage: 'STAGE_3',
      runKind: 'PRODUCTION',
      targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK',
      modelId: 'mock-stage3-v2',
      thinkingLevel: 'HIGH',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
    });
    if (!runS3.ok) throw new Error(runS3.error);
    await executeStage1RunStep(container, projectId, runS3.value.id, 10);
    rederiveStage1Run(container, projectId, runS3.value.id);

    // Confirm model scores (QA1-6: 1.0, QA7: 0.5, QA8: 0.0 from MockProvider) without any rationale note
    const confirmRes = submitHumanStage3Decision(container, projectId, {
      recordId: rec1Id,
      qaScores: { QA1: 1, QA2: 1, QA3: 1, QA4: 1, QA5: 1, QA6: 1, QA7: 0.5, QA8: 0 },
      rationale: '',
    });
    expect(confirmRes.ok).toBe(true);
    if (confirmRes.ok) {
      expect(confirmRes.value.effectiveStatus.source).toBe('HUMAN');
      expect(confirmRes.value.effectiveStatus.needsHuman).toBe(false);
      expect(confirmRes.value.effectiveStatus.effectiveQaTotal).toBe(6.5);
      expect(confirmRes.value.effectiveStatus.effectiveQaBand).toBe('HIGH');
    }
  });
});

