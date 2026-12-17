import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';
import { SimulatedUnpaywallClient } from '@/test-support/retrieval/simulated-unpaywall-client';
import {
  acceptFolderMatchProposals, bulkMatchFullTextFolder, lookupUnpaywallForRecord, markFullTextNotRetrieved,
} from '../use-cases/fulltext-batch-and-oa-use-cases';
import {
  attachManualFullText,
  getFullTextWorkbench,
  updateUnpaywallConfig,
} from '../use-cases/fulltext-use-cases';
import {
  createManualRecord,
  toggleRecordTag,
} from '../use-cases/manual-and-v1-import-use-cases';
import { createProject, deleteProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import {
  getStage1ReviewWorkbench,
  submitHumanStage1Decision,
  submitHumanStage3Decision,
} from '../use-cases/review-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { resolveSupportedScreeningStage } from '../use-cases/run-stage-helper';
import {
  previewStage1Run,
  rederiveStage1Run,
  startStage1Run,
} from '../use-cases/run-use-cases';

const LONG_PADDING =
  'Detailed experimental telemetry on edge microcontroller hardware with state estimation and MPC control. '.repeat(20);

describe('M4 Full texts (C6) and Stages 2–3 application use cases', () => {
  let tempDir: string;
  let pdfFolder: string;
  let container: AppContainer;
  let projectId: string;
  let frozenProtocolId: string;
  let rec1Id: string;
  let rec2Id: string;
  let rec3Id: string;
  let rec4Id: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m4-test-'));
    pdfFolder = path.join(tempDir, 'pdfs');
    fs.mkdirSync(pdfFolder, { recursive: true });

    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
      pdfLibraryDir: pdfFolder,
      unpaywallClient: new SimulatedUnpaywallClient(),
    });

    const projRes = createProject(container, { name: 'M4 Project', description: 'M4 test' });
    if (!projRes.ok) throw new Error('Failed to create project');
    projectId = projRes.value.id;
    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const frzRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!frzRes.ok) throw new Error('Failed to freeze protocol');
    frozenProtocolId = frzRes.value.id;

    const r1 = createManualRecord(container, projectId, {
      title: 'Edge Digital Twin for Greenhouse Irrigation Control on STM32',
      authors: 'Suranata, A.', year: '2025', doi: '10.1109/JPROC.2026.001', venue: 'IEEE Proc',
      abstract: 'We present an executable state-estimation digital twin and MPC controller on an STM32H743.',
    });
    const r2 = createManualRecord(container, projectId, {
      title: 'Thermal State Observer for Induction Motor on Raspberry Pi',
      authors: 'Patel, R.', year: '2025', doi: '10.1016/j.compag.2025.109', venue: 'Comp Electron Agric',
      abstract: 'We design a thermal state observer for induction motors on a Raspberry Pi 4.',
    });
    const r3 = createManualRecord(container, projectId, {
      title: 'Unpaywall Open Access Wind Turbine Pitch Twin on Jetson Nano',
      authors: 'Kim, S.', year: '2026', doi: '10.1109/TIE.2026.555', venue: 'IEEE TIE',
      abstract: 'We build a real-time wind turbine pitch control digital twin on an NVIDIA Jetson Nano.',
    });
    const r4 = createManualRecord(container, projectId, {
      title: 'Paywalled Industrial Furnace Twin Without PDF Access',
      authors: 'Chen, L.', year: '2025', doi: '10.1000/closed.paywall.999', venue: 'Ind Eng',
      abstract: 'We implement a model-based industrial furnace digital twin on an industrial PLC.',
    });
    if (!r1.ok || !r2.ok || !r3.ok || !r4.ok) throw new Error('Failed to create records');
    rec1Id = r1.value.recordId!; rec2Id = r2.value.recordId!;
    rec3Id = r3.value.recordId!; rec4Id = r4.value.recordId!;
    toggleRecordTag(container, projectId, rec1Id, 'benchmark');

    const s1Run = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      stage: 'STAGE_1',
      runKind: 'PILOT',
      targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'MEDIUM',
      concurrency: 2,
      minDelayMs: 0,
      budgetCapUsd: 0,
    });
    if (!s1Run.ok) throw new Error('Stage 1 run failed');
    await executeStage1RunStep(container, projectId, s1Run.value.id, 10);
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it(
    'manages full-text attachment, folder bulk matching, Unpaywall OA lookup, not-retrieved reasons, and PRISMA counts',
    { timeout: 60000 },
    async () => {
    expect(resolveSupportedScreeningStage('STAGE_2')).toEqual({ ok: true, value: 'STAGE_2' }); expect(resolveSupportedScreeningStage('STAGE_99').ok).toBe(false);

    const pdf1Bytes = await createSimpleTestPdf(
      'Edge Digital Twin for Greenhouse Irrigation Control on STM32',
      `DOI: 10.1109/JPROC.2026.001. Validated in closed loop on a physical greenhouse testbed with 125 us latency.`
    );
    fs.writeFileSync(path.join(pdfFolder, '10.1109_JPROC.2026.001.pdf'), pdf1Bytes);

    const pdf2Bytes = await createSimpleTestPdf(
      'Thermal State Observer for Induction Motor',
      `Metadata-DOI: 10.1016/j.compag.2025.109. Evaluated in offline batch dataset replay mode.`,
      '10.1016/j.compag.2025.109'
    );
    fs.writeFileSync(path.join(pdfFolder, 'motor_observer.pdf'), pdf2Bytes);

    fs.writeFileSync(
      path.join(pdfFolder, 'unmatched_random.txt'),
      'Completely unrelated notes\fSecond page via form feed',
      'utf8'
    );

    const bulkRes = await bulkMatchFullTextFolder(container, projectId, pdfFolder);
    expect(bulkRes.ok).toBe(true);
    if (!bulkRes.ok) return;
    expect(bulkRes.value.totalScanned).toBe(3);
    expect(bulkRes.value.matchedCount).toBe(2);
    expect(bulkRes.value.unmatchedFiles).toEqual(['unmatched_random.txt']);
    await acceptFolderMatchProposals(container, projectId, {
      folderPath: pdfFolder, methodFilter: 'ALL', proposals: bulkRes.value.proposals,
    });

    updateUnpaywallConfig(container, { enabled: true, contactEmail: 'researcher@example.org' });
    const oa3 = await lookupUnpaywallForRecord(container, projectId, { recordId: rec3Id });
    expect(oa3.ok && oa3.value.retrieved).toBe(true);

    const oa4 = await lookupUnpaywallForRecord(container, projectId, { recordId: rec4Id });
    expect(oa4.ok && oa4.value.retrieved).toBe(false);

    const notRet = markFullTextNotRetrieved(container, projectId, {
      recordId: rec4Id,
      reason: 'NO_ACCESS',
      notes: 'Subscription paywall',
    });
    expect(notRet.ok).toBe(true);

    const manualRes = await attachManualFullText(container, projectId, {
      recordId: rec1Id,
      fileName: 'greenhouse_final.pdf',
      rawContent: await createSimpleTestPdf(
        'Edge Digital Twin for Greenhouse Irrigation Control on STM32',
        `DOI: 10.1109/JPROC.2026.001. ${LONG_PADDING}`
      ),
    });
    expect(manualRes.ok).toBe(true);

    const wb = getFullTextWorkbench(container, projectId, { filter: 'ALL_SOUGHT', selectedRecordId: rec1Id });
    expect(wb.ok).toBe(true);
    if (!wb.ok) return;
    expect(wb.value.prismaCounts.reportsSought).toBe(4);
    expect(wb.value.prismaCounts.reportsAssessed).toBe(3);
    expect(wb.value.prismaCounts.reportsNotRetrieved).toBe(1);
    expect(wb.value.prismaCounts.notRetrievedByReason.NO_ACCESS).toBe(1);
    expect(wb.value.selectedFilePages.length).toBeGreaterThan(0);

    expect(getFullTextWorkbench(container, projectId, { filter: 'RETRIEVED', query: 'Greenhouse' }).ok).toBe(true);
    expect(getFullTextWorkbench(container, projectId, { filter: 'NOT_RETRIEVED' }).ok).toBe(true);
    expect(getFullTextWorkbench(container, projectId, { filter: 'PENDING' }).ok).toBe(true);
    expect(getFullTextWorkbench(container, projectId, { filter: 'HYGIENE_FLAGGED' }).ok).toBe(true);
  });

  it(
    'executes Stage 2 eligibility and Stage 3 quality appraisal runs, re-derivation, and human review overrides',
    { timeout: 30000 },
    async () => {
    const ft1 = await createSimpleTestPdf(
      'Edge Digital Twin for Greenhouse Irrigation Control on STM32',
      `Latency 125 us on STM32H743.`
    );
    await attachManualFullText(container, projectId, {
      recordId: rec1Id,
      fileName: 'rec1.pdf',
      rawContent: ft1,
    });
    const ft2 = await createSimpleTestPdf(
      'Thermal State Observer for Induction Motor',
      `Thermal State Observer evaluated in offline batch dataset replay mode.`
    );
    await attachManualFullText(container, projectId, {
      recordId: rec2Id,
      fileName: 'rec2.pdf',
      rawContent: ft2,
    });

    const prevS2 = previewStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      stage: 'STAGE_2',
      targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK',
      modelId: 'mock-stage2-v2',
    });
    expect(prevS2.ok && prevS2.value.targetRecordCount).toBe(2);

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

    const stepS2 = await executeStage1RunStep(container, projectId, runS2.value.id, 10);
    expect(stepS2.ok && stepS2.value.run.status).toBe('COMPLETED');

    const rederiveS2 = rederiveStage1Run(container, projectId, runS2.value.id);
    expect(rederiveS2.ok && rederiveS2.value.stageResultsCreated).toBe(2);

    const revS2 = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_2', filter: 'ALL_SCREENED' });
    expect(revS2.ok).toBe(true);
    if (!revS2.ok) return;
    expect(revS2.value.counts.includedCount).toBe(1);
    expect(revS2.value.counts.excludedCount).toBe(1);

    const humS2 = submitHumanStage1Decision(container, projectId, {
      recordId: rec2Id, stage: 'STAGE_2', decision: 'EXCLUDE',
      exclusionCodes: ['EC-5', 'EC-6'], rationale: 'Confirmed offline dataset replay only',
    });
    expect(humS2.ok && humS2.value.effectiveStatus.effectivePrimaryCode).toBe('EC-5');

    const humS2Rec1 = submitHumanStage1Decision(container, projectId, {
      recordId: rec1Id, stage: 'STAGE_2', decision: 'INCLUDE',
      exclusionCodes: [], rationale: 'Confirmed full text meets all eligibility criteria',
    });
    expect(humS2Rec1.ok).toBe(true);

    const prevS3 = previewStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId, stage: 'STAGE_3', targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK', modelId: 'mock-stage3-v2',
    });
    expect(prevS3.ok && prevS3.value.targetRecordCount).toBe(1);

    const runS3 = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId, stage: 'STAGE_3', runKind: 'PILOT',
      targetScope: 'ALL_UNSCREENED', provider: 'MOCK', modelId: 'mock-stage3-v2',
      thinkingLevel: 'HIGH', concurrency: 1, minDelayMs: 0, budgetCapUsd: 0,
    });
    expect(runS3.ok).toBe(true);
    if (!runS3.ok) return;

    const stepS3 = await executeStage1RunStep(container, projectId, runS3.value.id, 10);
    expect(stepS3.ok && stepS3.value.run.status).toBe('COMPLETED');

    const rederiveS3 = rederiveStage1Run(container, projectId, runS3.value.id);
    expect(rederiveS3.ok && rederiveS3.value.stageResultsCreated).toBe(1);

    const revS3 = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_3', filter: 'INCLUDE' });
    expect(revS3.ok && revS3.value.items.length).toBe(1);

    const humS3 = submitHumanStage3Decision(container, projectId, {
      recordId: rec1Id,
      qaScores: { QA1: 1, QA2: 1, QA3: 1, QA4: 1, QA5: 0.5, QA6: 0.5, QA7: 0.5, QA8: 0 },
      rationale: 'Verified QA appraisal scores',
    });
    expect(humS3.ok).toBe(true);
    if (humS3.ok) {
      expect(humS3.value.effectiveStatus.effectiveQaTotal).toBe(5.5);
      expect(humS3.value.effectiveStatus.effectiveQaBand).toBe('MODERATE');
    }

    expect(deleteProject(container, { projectId }).ok).toBe(true);
    expect(container.fulltexts.listFiles(projectId)).toEqual([]);
    expect(container.fulltexts.listAllFileTexts(projectId)).toEqual([]);
    expect(container.fulltexts.listRetrievalEvents(projectId)).toEqual([]);
  });
});
