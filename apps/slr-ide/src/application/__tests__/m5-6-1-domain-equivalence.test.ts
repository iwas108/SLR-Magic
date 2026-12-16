import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { computeEffectiveScreeningStatus } from '@/domain/screening/effective-status';
import { createContainer, type AppContainer } from '@/infra/container';
import { listStage1IncludedCanonicalRecords } from '../use-cases/fulltext-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { buildStageStatusMaps } from '../use-cases/validation-workbench-helper';
import {
  insertStageResultWithCall,
  makeHumanDecision,
  makeRun,
} from './helpers/m5-6-1-test-helpers';

describe('M5.6.1 A2: Domain equivalence for sought set and buildStageStatusMaps', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let protocolVersionId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m561-eq-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    const pRes = createProject(container, { name: 'M5.6.1 Eq', description: 'Eq' });
    if (!pRes.ok) throw new Error('Failed to create project');
    projectId = pRes.value.id;
    const sRes = seedProtocolFromDocs(container, projectId);
    if (!sRes.ok) throw new Error('Failed to seed protocol');
    const fRes = freezeProtocol(container, projectId, sRes.value.id);
    if (!fRes.ok) throw new Error('Failed to freeze protocol');
    protocolVersionId = fRes.value.id;
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('A2: sought set and buildStageStatusMaps equal computeEffectiveScreeningStatus on records with multiple results, repeat-run, cut-off, human override, and BLIND_AUDIT', () => {
    const recIds: string[] = [];
    for (let i = 1; i <= 6; i += 1) {
      const r = createManualRecord(container, projectId, {
        title: `Equivalence Fixture Study ${i} on Edge Microcontrollers`,
        authors: `Author ${i}`,
        year: '2025',
        doi: `10.1000/eq.${i}`,
        abstract: `Abstract for equivalence fixture record ${i}.`,
      });
      if (!r.ok || !r.value.recordId) throw new Error('Failed to create record');
      recIds.push(r.value.recordId);
    }
    const [r1, r2, r3, r4, r5, r6] = recIds as [string, string, string, string, string, string];

    const runS1Prod1 = makeRun({ id: 'run-s1-prod-1', projectId, protocolVersionId, stage: 'STAGE_1', runKind: 'PRODUCTION', createdAt: '2026-10-28T10:00:00.000Z' });
    const runS1Prod2 = makeRun({ id: 'run-s1-prod-2', projectId, protocolVersionId, stage: 'STAGE_1', runKind: 'PRODUCTION', createdAt: '2026-10-28T11:00:00.000Z' });
    const runS1Repeat = makeRun({ id: 'run-s1-repeat', projectId, protocolVersionId, stage: 'STAGE_1', runKind: 'REPEAT_SAMPLE', createdAt: '2026-10-28T12:00:00.000Z' });
    const runS2Prod = makeRun({ id: 'run-s2-prod', projectId, protocolVersionId, stage: 'STAGE_2', runKind: 'PRODUCTION', createdAt: '2026-10-28T13:00:00.000Z' });
    container.screening.insertRunWithJobs(projectId, runS1Prod1, []);
    container.screening.insertRunWithJobs(projectId, runS1Prod2, []);
    container.screening.insertRunWithJobs(projectId, runS1Repeat, []);
    container.screening.insertRunWithJobs(projectId, runS2Prod, []);

    // r1: has all 5 on one record -> multiple results, cut-off (null), repeat-run, STANDARD human override, BLIND_AUDIT
    insertStageResultWithCall(container, { id: 'sr-r1-1', projectId, runId: runS1Prod1.id, recordId: r1, stage: 'STAGE_1', decision: 'EXCLUDE', primaryCode: 'EC-1', createdAt: '2026-10-28T10:01:00.000Z' });
    insertStageResultWithCall(container, { id: 'sr-r1-2', projectId, runId: runS1Prod2.id, recordId: r1, stage: 'STAGE_1', decision: 'INCLUDE', primaryCode: 'NONE', createdAt: '2026-10-28T11:01:00.000Z' });
    insertStageResultWithCall(container, { id: 'sr-r1-cutoff', projectId, runId: runS1Prod2.id, recordId: r1, stage: 'STAGE_1', decision: null, primaryCode: null, needsHuman: true, createdAt: '2026-10-28T11:02:00.000Z' });
    insertStageResultWithCall(container, { id: 'sr-r1-rep', projectId, runId: runS1Repeat.id, recordId: r1, stage: 'STAGE_1', decision: 'EXCLUDE', primaryCode: 'EC-2', createdAt: '2026-10-28T12:01:00.000Z' });
    container.screening.insertHumanDecision(projectId, makeHumanDecision({ id: 'hd-r1-std', projectId, protocolVersionId, recordId: r1, stage: 'STAGE_1', decision: 'INCLUDE', mode: 'STANDARD', createdAt: '2026-10-28T12:05:00.000Z' }));
    container.screening.insertHumanDecision(projectId, makeHumanDecision({ id: 'hd-r1-blind', projectId, protocolVersionId, recordId: r1, stage: 'STAGE_1', decision: 'EXCLUDE', mode: 'BLIND_AUDIT', createdAt: '2026-10-28T12:06:00.000Z' }));

    // r2: multiple results (INCLUDE then cut-off null), repeat-run INCLUDE, BLIND_AUDIT INCLUDE, no STANDARD human override -> effective is null
    insertStageResultWithCall(container, { id: 'sr-r2-1', projectId, runId: runS1Prod1.id, recordId: r2, stage: 'STAGE_1', decision: 'INCLUDE', primaryCode: 'NONE', createdAt: '2026-10-28T10:01:00.000Z' });
    insertStageResultWithCall(container, { id: 'sr-r2-cutoff', projectId, runId: runS1Prod2.id, recordId: r2, stage: 'STAGE_1', decision: null, primaryCode: null, needsHuman: true, createdAt: '2026-10-28T11:01:00.000Z' });
    insertStageResultWithCall(container, { id: 'sr-r2-rep', projectId, runId: runS1Repeat.id, recordId: r2, stage: 'STAGE_1', decision: 'INCLUDE', primaryCode: 'NONE', createdAt: '2026-10-28T12:01:00.000Z' });
    container.screening.insertHumanDecision(projectId, makeHumanDecision({ id: 'hd-r2-blind', projectId, protocolVersionId, recordId: r2, stage: 'STAGE_1', decision: 'INCLUDE', mode: 'BLIND_AUDIT', createdAt: '2026-10-28T12:05:00.000Z' }));

    // r3: multiple results (EXCLUDE then INCLUDE), repeat-run EXCLUDE, BLIND_AUDIT EXCLUDE -> effective is INCLUDE
    insertStageResultWithCall(container, { id: 'sr-r3-1', projectId, runId: runS1Prod1.id, recordId: r3, stage: 'STAGE_1', decision: 'EXCLUDE', primaryCode: 'EC-1', createdAt: '2026-10-28T10:01:00.000Z' });
    insertStageResultWithCall(container, { id: 'sr-r3-2', projectId, runId: runS1Prod2.id, recordId: r3, stage: 'STAGE_1', decision: 'INCLUDE', primaryCode: 'NONE', createdAt: '2026-10-28T11:01:00.000Z' });
    insertStageResultWithCall(container, { id: 'sr-r3-rep', projectId, runId: runS1Repeat.id, recordId: r3, stage: 'STAGE_1', decision: 'EXCLUDE', primaryCode: 'EC-1', createdAt: '2026-10-28T12:01:00.000Z' });
    container.screening.insertHumanDecision(projectId, makeHumanDecision({ id: 'hd-r3-blind', projectId, protocolVersionId, recordId: r3, stage: 'STAGE_1', decision: 'EXCLUDE', mode: 'BLIND_AUDIT', createdAt: '2026-10-28T12:05:00.000Z' }));

    // r4: multiple results (EXCLUDE then INCLUDE), repeat-run INCLUDE, STANDARD human override to EXCLUDE, BLIND_AUDIT INCLUDE -> effective is EXCLUDE
    insertStageResultWithCall(container, { id: 'sr-r4-1', projectId, runId: runS1Prod1.id, recordId: r4, stage: 'STAGE_1', decision: 'EXCLUDE', primaryCode: 'EC-1', createdAt: '2026-10-28T10:01:00.000Z' });
    insertStageResultWithCall(container, { id: 'sr-r4-2', projectId, runId: runS1Prod2.id, recordId: r4, stage: 'STAGE_1', decision: 'INCLUDE', primaryCode: 'NONE', createdAt: '2026-10-28T11:01:00.000Z' });
    insertStageResultWithCall(container, { id: 'sr-r4-rep', projectId, runId: runS1Repeat.id, recordId: r4, stage: 'STAGE_1', decision: 'INCLUDE', primaryCode: 'NONE', createdAt: '2026-10-28T12:01:00.000Z' });
    container.screening.insertHumanDecision(projectId, makeHumanDecision({ id: 'hd-r4-std', projectId, protocolVersionId, recordId: r4, stage: 'STAGE_1', decision: 'EXCLUDE', primaryCode: 'EC-1', mode: 'STANDARD', createdAt: '2026-10-28T12:05:00.000Z' }));
    container.screening.insertHumanDecision(projectId, makeHumanDecision({ id: 'hd-r4-blind', projectId, protocolVersionId, recordId: r4, stage: 'STAGE_1', decision: 'INCLUDE', mode: 'BLIND_AUDIT', createdAt: '2026-10-28T12:06:00.000Z' }));

    // r5: Stage 1 INCLUDE + Stage 2 multiple results + Stage 2 human override + BLIND_AUDIT
    insertStageResultWithCall(container, { id: 'sr-r5-s1', projectId, runId: runS1Prod1.id, recordId: r5, stage: 'STAGE_1', decision: 'INCLUDE', primaryCode: 'NONE', createdAt: '2026-10-28T10:01:00.000Z' });
    insertStageResultWithCall(container, { id: 'sr-r5-s2-1', projectId, runId: runS2Prod.id, recordId: r5, stage: 'STAGE_2', decision: 'EXCLUDE', primaryCode: 'EC-4', createdAt: '2026-10-28T13:01:00.000Z' });
    insertStageResultWithCall(container, { id: 'sr-r5-s2-cutoff', projectId, runId: runS2Prod.id, recordId: r5, stage: 'STAGE_2', decision: null, primaryCode: null, needsHuman: true, createdAt: '2026-10-28T13:02:00.000Z' });
    container.screening.insertHumanDecision(projectId, makeHumanDecision({ id: 'hd-r5-s2-std', projectId, protocolVersionId, recordId: r5, stage: 'STAGE_2', decision: 'INCLUDE', mode: 'STANDARD', createdAt: '2026-10-28T13:05:00.000Z' }));
    container.screening.insertHumanDecision(projectId, makeHumanDecision({ id: 'hd-r5-s2-blind', projectId, protocolVersionId, recordId: r5, stage: 'STAGE_2', decision: 'EXCLUDE', primaryCode: 'EC-4', mode: 'BLIND_AUDIT', createdAt: '2026-10-28T13:06:00.000Z' }));

    // r6: unscreened record with only a BLIND_AUDIT decision -> effective is null
    container.screening.insertHumanDecision(projectId, makeHumanDecision({ id: 'hd-r6-blind', projectId, protocolVersionId, recordId: r6, stage: 'STAGE_1', decision: 'INCLUDE', mode: 'BLIND_AUDIT', createdAt: '2026-10-28T12:06:00.000Z' }));

    const records = container.identification.listRecords(projectId);
    const s1Results = container.screening.listStageResults(projectId, 'STAGE_1', protocolVersionId);
    const s2Results = container.screening.listStageResults(projectId, 'STAGE_2', protocolVersionId);
    const s1Human = container.screening.listHumanDecisions(projectId, 'STAGE_1');
    const s2Human = container.screening.listHumanDecisions(projectId, 'STAGE_2');

    const soughtRecords = listStage1IncludedCanonicalRecords(container, projectId, protocolVersionId);
    const expectedSoughtIds = records
      .filter((rec) => rec.canonicalIntoId === null)
      .filter((rec) => {
        const eff = computeEffectiveScreeningStatus({
          recordId: rec.id,
          stageResults: s1Results,
          humanDecisions: s1Human,
        });
        return eff.effectiveDecision === 'INCLUDE';
      })
      .map((rec) => rec.id);

    expect(soughtRecords.map((r) => r.id)).toEqual(expectedSoughtIds);
    expect(expectedSoughtIds.sort()).toEqual([r1, r3, r5].sort());

    const statusMaps = buildStageStatusMaps({
      records,
      stage1Results: s1Results,
      stage2Results: s2Results,
      stage1Human: s1Human,
      stage2Human: s2Human,
    });

    for (const rec of records) {
      const domainS1 = computeEffectiveScreeningStatus({ recordId: rec.id, stageResults: s1Results, humanDecisions: s1Human });
      const domainS2 = computeEffectiveScreeningStatus({ recordId: rec.id, stageResults: s2Results, humanDecisions: s2Human });

      expect(statusMaps.stage1EffectiveByRecordId.get(rec.id) ?? null).toEqual(
        domainS1.effectiveDecision ? { decision: domainS1.effectiveDecision, primaryCode: domainS1.effectivePrimaryCode } : null
      );
      expect(statusMaps.stage1AiByRecordId.get(rec.id) ?? null).toEqual(
        domainS1.latestStageResult?.decision ? { decision: domainS1.latestStageResult.decision, primaryCode: domainS1.latestStageResult.primaryCode } : null
      );
      expect(statusMaps.stage2EffectiveByRecordId.get(rec.id) ?? null).toEqual(
        domainS2.effectiveDecision ? { decision: domainS2.effectiveDecision, primaryCode: domainS2.effectivePrimaryCode } : null
      );

      expect(statusMaps.candidates.find((c) => c.recordId === rec.id)).toEqual({
        recordId: rec.id,
        isCanonical: rec.canonicalIntoId === null,
        stage1AiDecision: domainS1.latestStageResult?.decision ?? null,
        stage1EffectiveDecision: domainS1.effectiveDecision,
        stage2AiDecision: domainS2.latestStageResult?.decision ?? null,
        stage2EffectiveDecision: domainS2.effectiveDecision,
        hasStage1HumanStandard: domainS1.latestHumanDecision !== null,
        hasStage2HumanStandard: domainS2.latestHumanDecision !== null,
      });
    }
  });
});
