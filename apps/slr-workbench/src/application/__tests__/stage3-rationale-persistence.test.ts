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
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import {
  getStage1ReviewWorkbench,
  submitHumanStage1Decision,
  submitHumanStage3Decision,
} from '../use-cases/review-use-cases';
import { getRecordSourceDetail } from '../use-cases/review-source-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { rederiveStage1Run, startStage1Run } from '../use-cases/run-use-cases';
import { mergeCurrentItemWithSource } from '@/ui/screens/screening/reviewWorkbenchHelpers';
import { deriveReviewDraftFromItem } from '@/ui/screens/screening/useReviewDraftState';
import type { RecordSourceDetailUiDto, ReviewQueueItemUiDto } from '@/ui/types';

const FULL_TEXT = `
Dynamic Emission Analysis of Dual-Fuel Engines.
Experimental sensors measured IMEP tracking error (MAE 0.19 bar) across live engine trials.
All code and validation datasets are archived in the supplemental repository.
`;

describe('Stage 3 rationale persistence, draft hydration, and inherited protocol resolution', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let v130Id: string;
  let v141Id: string;
  let recId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-s3-rationale-'));
    const pdfFolder = path.join(tempDir, 'pdfs');
    fs.mkdirSync(pdfFolder, { recursive: true });

    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
      pdfLibraryDir: pdfFolder,
      unpaywallClient: new SimulatedUnpaywallClient(),
    });

    const p = createProject(container, { name: 'Stage 3 Rationale Project', description: 'Regression test' });
    if (!p.ok) throw new Error(p.error);
    projectId = p.value.id;

    const seed = seedProtocolFromDocs(container, projectId);
    if (!seed.ok) throw new Error(seed.error);
    const v130 = container.protocols.findById(projectId, seed.value.id);
    if (!v130) throw new Error('Seeded protocol missing');
    const nowIso = container.clock.nowIso();
    v130Id = v130.id;
    container.protocols.freeze(projectId, { ...v130, semver: '1.3.0', frozenAt: nowIso });

    const r = createManualRecord(container, projectId, {
      title: 'Dynamic emission analysis of a hydrogen/diesel dual-fuel engine',
      year: '2025',
      doi: '10.1016/j.ijhydene.2025.04.385',
      venue: 'International Journal of Hydrogen Energy',
      authors: 'Mehnatkesh et al.',
      abstract: 'Experimental evaluation of real-time load-tracking controller.',
    });
    if (!r.ok || !r.value.recordId) throw new Error('Failed to create record');
    recId = r.value.recordId;

    const pdf = await createSimpleTestPdf('Dynamic emission analysis', FULL_TEXT, '10.1016/j.ijhydene.2025.04.385');
    await attachManualFullText(container, projectId, { recordId: recId, fileName: 'paper.pdf', rawContent: pdf });

    submitHumanStage1Decision(container, projectId, {
      recordId: recId, stage: 'STAGE_1', decision: 'INCLUDE', exclusionCodes: [], rationale: 'Stage 1 pass',
    });
    submitHumanStage1Decision(container, projectId, {
      recordId: recId, stage: 'STAGE_2', decision: 'INCLUDE', exclusionCodes: [], rationale: 'Stage 2 pass',
    });

    const runS3 = await startStage1Run(container, projectId, {
      protocolVersionId: v130Id,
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

    const frozenV130 = container.protocols.findById(projectId, v130Id);
    if (!frozenV130) throw new Error('Frozen v1.3.0 missing');
    v141Id = 'pv-v1-4-1';
    container.protocols.insert(projectId, {
      ...frozenV130,
      id: v141Id,
      projectId,
      versionNumber: 2,
      semver: '1.4.1',
      status: 'FROZEN',
      parentVersionId: v130Id,
      createdAt: nowIso,
      frozenAt: nowIso,
      stageInheritance: {
        STAGE_1: { status: 'inherited', sourceVersionId: v130Id, sourceSemver: '1.3.0', parentFingerprint: null, reason: 'inherited' },
        STAGE_2: { status: 'inherited', sourceVersionId: v130Id, sourceSemver: '1.3.0', parentFingerprint: null, reason: 'inherited' },
        STAGE_3: { status: 'inherited', sourceVersionId: v130Id, sourceSemver: '1.3.0', parentFingerprint: null, reason: 'inherited' },
        STAGE_4: { status: 'own', sourceVersionId: v141Id, sourceSemver: '1.4.1', parentFingerprint: null, reason: 'own' },
      },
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

  it('enforces score-change rationale and resolves inherited Stage 3 AI results under v1.4.1 (from v1.3.0)', () => {
    const modifiedScores = { QA1: 0, QA2: 1, QA3: 1, QA4: 1, QA5: 1, QA6: 1, QA7: 0.5, QA8: 0 };

    const blankWithExplicitInheritedPv = submitHumanStage3Decision(container, projectId, {
      recordId: recId,
      qaScores: modifiedScores,
      rationale: '   ',
      protocolVersionId: v141Id,
    });
    expect(blankWithExplicitInheritedPv.ok).toBe(false);
    if (!blankWithExplicitInheritedPv.ok) {
      expect(blankWithExplicitInheritedPv.error).toMatch(/rationale note is required/i);
    }

    const blankWithOmittedPv = submitHumanStage3Decision(container, projectId, {
      recordId: recId,
      qaScores: modifiedScores,
      rationale: '',
    });
    expect(blankWithOmittedPv.ok).toBe(false);
    if (!blankWithOmittedPv.ok) {
      expect(blankWithOmittedPv.error).toMatch(/rationale note is required/i);
    }

    const saved = submitHumanStage3Decision(container, projectId, {
      recordId: recId,
      qaScores: modifiedScores,
      rationale: 'Adjusted QA1 after checking Fig. 5',
      protocolVersionId: v141Id,
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.value.humanDecision.rationale).toBe('Adjusted QA1 after checking Fig. 5');
    expect(saved.value.effectiveStatus.latestStageResult).not.toBeNull();
  });

  it('hydrates Stage 3 rationale and QA scores immediately and on reopen even when decision is null', () => {
    const modifiedScores = { QA1: 0.5, QA2: 0.5, QA3: 1, QA4: 0.5, QA5: 0.5, QA6: 0.5, QA7: 0, QA8: 0 };
    const saved = submitHumanStage3Decision(container, projectId, {
      recordId: recId,
      qaScores: modifiedScores,
      rationale: 'QA3 confirmed via live engine IMEP telemetry in Fig. 5',
      protocolVersionId: v141Id,
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;

    const wbRes = getStage1ReviewWorkbench(container, projectId, {
      stage: 'STAGE_3',
      filter: 'HUMAN_REVIEWED',
      protocolVersionId: v141Id,
    });
    expect(wbRes.ok).toBe(true);
    if (!wbRes.ok) return;

    const slimItem = wbRes.value.items.find((it) => it.record.id === recId) as ReviewQueueItemUiDto | undefined;
    expect(slimItem).toBeDefined();
    expect(slimItem?.status.latestHumanDecision?.decision).toBeNull();
    expect(slimItem?.status.latestHumanDecision?.rationale).toBe(
      'QA3 confirmed via live engine IMEP telemetry in Fig. 5'
    );

    const immediateDraft = deriveReviewDraftFromItem(slimItem!, false);
    expect(immediateDraft.rationale).toBe('QA3 confirmed via live engine IMEP telemetry in Fig. 5');
    expect(immediateDraft.qaScores.QA3).toBe('1.0');
    expect(immediateDraft.qaScores.QA4).toBe('0.5');

    const sourceRes = getRecordSourceDetail(container, projectId, recId, {
      stage: 'STAGE_3',
      protocolVersionId: v141Id,
    });
    expect(sourceRes.ok).toBe(true);
    if (!sourceRes.ok) return;

    const merged = mergeCurrentItemWithSource(
      slimItem!,
      sourceRes.value as unknown as RecordSourceDetailUiDto
    );
    expect(merged).not.toBeNull();
    const reopenedDraft = deriveReviewDraftFromItem(merged!, false);
    expect(reopenedDraft.rationale).toBe('QA3 confirmed via live engine IMEP telemetry in Fig. 5');
    expect(reopenedDraft.qaScores).toEqual({
      QA1: '0.5',
      QA2: '0.5',
      QA3: '1.0',
      QA4: '0.5',
      QA5: '0.5',
      QA6: '0.5',
      QA7: '0.0',
      QA8: '0.0',
    });
  });

  it('derives Stage 1/2/empty rationales properly and prefers newer rawItem humanDecision over stale sourceDetail', () => {
    const wbS1 = getStage1ReviewWorkbench(container, projectId, {
      stage: 'STAGE_1',
      filter: 'HUMAN_REVIEWED',
      protocolVersionId: v141Id,
    });
    expect(wbS1.ok).toBe(true);
    if (!wbS1.ok) return;
    const s1Item = wbS1.value.items.find((it) => it.record.id === recId) as ReviewQueueItemUiDto;

    expect(deriveReviewDraftFromItem(s1Item, false).rationale).toBe('Stage 1 pass');
    const unreviewedItem: ReviewQueueItemUiDto = {
      ...s1Item,
      status: { ...s1Item.status, latestHumanDecision: null },
    };
    expect(deriveReviewDraftFromItem(unreviewedItem, false).rationale).toBe('');
    expect(deriveReviewDraftFromItem(unreviewedItem, true).rationale).toBe('');

    const staleSource: RecordSourceDetailUiDto = {
      recordId: recId,
      record: s1Item.record,
      latestStageResult: s1Item.status.latestStageResult ?? null,
      latestHumanDecision: {
        ...s1Item.status.latestHumanDecision!,
        id: 'hd-old',
        rationale: 'Old rationale',
        createdAt: '2026-11-29T10:00:00.000Z',
      },
      activeFile: null,
      fileCheck: null,
      fileDecision: null,
      fileNeedsCheck: false,
      pages: [],
    };
    const newerRaw: ReviewQueueItemUiDto = {
      ...s1Item,
      status: {
        ...s1Item.status,
        latestHumanDecision: {
          ...s1Item.status.latestHumanDecision!,
          id: 'hd-new',
          rationale: 'New saved rationale',
          createdAt: '2026-11-29T10:05:00.000Z',
        },
      },
    };
    const merged = mergeCurrentItemWithSource(newerRaw, staleSource);
    expect(merged?.status.latestHumanDecision?.id).toBe('hd-new');
    expect(merged?.status.latestHumanDecision?.rationale).toBe('New saved rationale');
  });
});
