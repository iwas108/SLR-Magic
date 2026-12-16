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
  submitHumanStage1Decision,
  submitHumanStage3Decision,
} from '../use-cases/review-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { rederiveStage1Run, startStage1Run } from '../use-cases/run-use-cases';
import {
  createStageDecisionsExportStream,
  getStageDecisionsCsvHeaders,
} from '../use-cases/stage-decisions-export-use-cases';
import {
  handleOutputTokenCutoff,
  isOutputTokenCutoff,
} from '../use-cases/run-cutoff-helper';

const SAMPLE_FULL_TEXT = `
Smart Building Energy Optimization using Physics-Informed Neural Networks.
Methodological Details:
The building thermal model was calibrated using measured sensor telemetry over 12 months.
Sensors: 40 temperature and airflow probes sampled at 1 Hz across 4 thermal zones.
Energy savings were compared against standard rule-based baseline control.
Simulation uncertainties were bounded within +/- 5% error margin.
All code and training datasets are available at https://github.com/example/pinn-building-energy.
`;

describe('M5.4 Stage 3 Quality Appraisal Export and Cutoff Tests', () => {
  let tempDir: string;
  let pdfFolder: string;
  let container: AppContainer;
  let projectId: string;
  let frozenProtocolId: string;
  let rec1Id: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m54-exp-'));
    pdfFolder = path.join(tempDir, 'pdfs');
    fs.mkdirSync(pdfFolder, { recursive: true });

    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
      pdfLibraryDir: pdfFolder,
      unpaywallClient: new SimulatedUnpaywallClient(),
    });

    const p = createProject(container, {
      name: 'M5.4 Export Project',
      description: 'Stage 3 export and cutoff tests',
    });
    if (!p.ok) throw new Error(p.error);
    projectId = p.value.id;

    const seed = seedProtocolFromDocs(container, projectId);
    if (!seed.ok) throw new Error(seed.error);

    const frozen = freezeProtocol(container, projectId, seed.value.id);
    if (!frozen.ok) throw new Error(frozen.error);
    frozenProtocolId = frozen.value.id;

    const r1 = createManualRecord(container, projectId, {
      title: 'PINN for Building Energy Optimization',
      year: '2024',
      doi: '10.1016/j.enbuild.2024.01',
      venue: 'Energy and Buildings',
      authors: 'Alice Smith, Bob Jones',
      abstract: 'We apply physics-informed neural networks for building HVAC energy management.',
    });
    if (!r1.ok) throw new Error(r1.error);
    rec1Id = r1.value.recordId!;

    const pdf1 = await createSimpleTestPdf(
      'PINN for Building Energy Optimization',
      SAMPLE_FULL_TEXT,
      '10.1016/j.enbuild.2024.01'
    );
    await attachManualFullText(container, projectId, {
      recordId: rec1Id,
      fileName: 'rec1.pdf',
      rawContent: pdf1,
    });

    submitHumanStage1Decision(container, projectId, {
      recordId: rec1Id,
      stage: 'STAGE_1',
      decision: 'INCLUDE',
      exclusionCodes: [],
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

  it('exports quality_appraisal.csv with all QA columns, verification status, and sensitivity flags', async () => {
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

    // Submit human Stage 3 appraisal resulting in LOW quality band
    submitHumanStage3Decision(container, projectId, {
      recordId: rec1Id,
      qaScores: { QA1: 0.5, QA2: 0.5, QA3: 0.5, QA4: 0.5, QA5: 0, QA6: 0, QA7: 0, QA8: 0 },
      rationale: 'Low methodological quality across telemetry and uncertainty bounds',
    });

    // 1. Check CSV headers
    const expectedHeaders = getStageDecisionsCsvHeaders('STAGE_3');
    expect(expectedHeaders).toContain('qa1_model_score');
    expect(expectedHeaders).toContain('qa1_human_score');
    expect(expectedHeaders).toContain('qa1_agreement');
    expect(expectedHeaders).toContain('qa1_quote');
    expect(expectedHeaders).toContain('qa_total');
    expect(expectedHeaders).toContain('qa_band');
    expect(expectedHeaders).toContain('verification_status');
    expect(expectedHeaders).toContain('sensitivity_analysis_exclude_low_quality');
    expect(expectedHeaders).toContain('sensitivity_include');

    // 2. Stream export
    const stream = createStageDecisionsExportStream(
      container,
      projectId,
      'STAGE_3',
      frozenProtocolId,
      { filter: 'ALL_SCREENED' }
    );

    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let csvContent = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      csvContent += decoder.decode(value);
    }

    expect(csvContent).toContain('PINN for Building Energy Optimization');
    expect(csvContent).toContain('VERIFIED');
    expect(csvContent).toContain(',true,false,');

    // 3. Test excludeLowQuality stream option
    const streamNoLow = createStageDecisionsExportStream(
      container,
      projectId,
      'STAGE_3',
      frozenProtocolId,
      { filter: 'ALL_SCREENED', excludeLowQuality: true }
    );
    const readerNoLow = streamNoLow.getReader();
    let csvNoLowContent = '';
    while (true) {
      const { done, value } = await readerNoLow.read();
      if (done) break;
      csvNoLowContent += decoder.decode(value);
    }
    const lines = csvNoLowContent.trim().split('\r\n');
    expect(lines.length).toBe(1); // header only
  });

  it('handles Stage 3 output token cutoff without silent retry and routes directly to human queue', async () => {
    expect(
      isOutputTokenCutoff({
        status: 'incomplete',
        finishReason: 'MAX_TOKENS',
        outputTokens: 4096,
        maxOutputTokens: 4096,
      })
    ).toBe(true);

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

    const jobs = container.screening.listJobsByRun(projectId, runS3.value.id);
    const job = jobs[0]!;
    const callId = 'call-cutoff-s3';
    container.screening.insertLlmCall(projectId, {
      id: callId,
      projectId,
      runId: runS3.value.id,
      jobId: job.id,
      recordId: rec1Id,
      attemptNumber: 1,
      provider: 'MOCK',
      modelId: 'mock-stage3-v2',
      thinkingLevel: 'HIGH',
      status: 'incomplete',
      errorCode: null,
      errorMessage: null,
      interactionId: null,
      serviceTier: 'flex',
      temperature: 1.0,
      maxOutputTokens: 4096,
      inputMethod: 'inline',
      pdfSha256: null,
      fileUri: null,
      requestHash: 'mock-hash',
      rawResponseText: '{"items":',
      rawRequestJson: null,
      inputTokens: 100,
      outputTokens: 4096,
      thinkingTokens: 0,
      cachedTokens: 0,
      usageJson: null,
      costUsd: 0.001,
      durationMs: 50,
      sdkVersion: null,
      createdAt: new Date().toISOString(),
    });

    const cutoffRes = handleOutputTokenCutoff({
      deps: container,
      projectId,
      stage: 'STAGE_3',
      run: runS3.value,
      job,
      recordId: rec1Id,
      llmCallId: callId,
    });

    expect(cutoffRes.decision).toBeNull();
    expect(cutoffRes.primaryCode).toBeNull();
    expect(cutoffRes.qaTotal).toBeNull();
    expect(cutoffRes.qaBand).toBeNull();
    expect(cutoffRes.needsHuman).toBe(true);
    expect(cutoffRes.needsHumanReasons).toContain('OUTPUT_TOKEN_CUTOFF');
  });
});
