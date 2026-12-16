import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import {
  classifyV1Disagreement,
  getValidationWorkbench,
} from '@/application/use-cases/validation-use-cases';
import { buildV1ComparisonForStage } from '@/application/use-cases/validation-sample-helper';
import { generateValidationResultsCsv } from '@/domain/reporting/validation-results-export';
import { createContainer, type AppContainer } from '@/infra/container';

describe('V1 Comparison Fix - Note Persistence and Stable Row Order', () => {
  let tmpDir: string;
  let container: AppContainer;
  let projectId: string;
  let recordIdA: string;
  let recordIdB: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-v1-fix-test-'));
    container = await createContainer({
      dbPath: path.join(tmpDir, 'test.sqlite'),
      backupDir: path.join(tmpDir, 'backups'),
    });

    const projRes = createProject(container, {
      name: 'V1 Comparison Fix Project',
      description: 'Testing note persistence and row order stability',
    });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) throw new Error('Failed to create project');
    projectId = projRes.value.id;

    const recA = createManualRecord(container, projectId, {
      title: 'Alpha Study',
      authors: 'A. Author',
      year: '2024',
      venue: 'Conf A',
    });
    expect(recA.ok).toBe(true);
    if (!recA.ok || !recA.value.recordId) throw new Error('Failed recA');
    recordIdA = recA.value.recordId;

    const recB = createManualRecord(container, projectId, {
      title: 'Beta Study',
      authors: 'B. Author',
      year: '2024',
      venue: 'Conf B',
    });
    expect(recB.ok).toBe(true);
    if (!recB.ok || !recB.value.recordId) throw new Error('Failed recB');
    recordIdB = recB.value.recordId;

    const now = container.clock.nowIso();
    container.identification.insertReferenceDecisions(projectId, [
      {
        id: 'ref-1',
        projectId,
        recordId: recordIdA,
        sourceLabel: 'v1_import',
        stage: 'STAGE_2',
        decision: 'EXCLUDE',
        exclusionCode: 'EC-1',
        disagreementLabel: null,
        notes: '',
        createdAt: now,
      },
      {
        id: 'ref-2',
        projectId,
        recordId: recordIdB,
        sourceLabel: 'v1_import',
        stage: 'STAGE_2',
        decision: 'INCLUDE',
        exclusionCode: null,
        disagreementLabel: null,
        notes: '',
        createdAt: now,
      },
    ]);
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('saves notes independently without altering disagreementLabel', () => {
    const saveNoteRes = classifyV1Disagreement(container, {
      projectId,
      recordId: recordIdA,
      stage: 'STAGE_2',
      notes: 'Researcher preliminary observation',
    });
    expect(saveNoteRes.ok).toBe(true);

    const ref = container.identification
      .listReferenceDecisionsByRecordId(projectId, recordIdA)
      .find((r) => r.stage === 'STAGE_2');
    expect(ref?.notes).toBe('Researcher preliminary observation');
    expect(ref?.disagreementLabel).toBeNull();
  });

  it('updates classification while preserving previously saved note', () => {
    classifyV1Disagreement(container, {
      projectId,
      recordId: recordIdA,
      stage: 'STAGE_2',
      notes: 'Initial note text',
    });

    const classifyRes = classifyV1Disagreement(container, {
      projectId,
      recordId: recordIdA,
      stage: 'STAGE_2',
      disagreementLabel: 'INTENDED_D1_D5',
    });
    expect(classifyRes.ok).toBe(true);

    const ref = container.identification
      .listReferenceDecisionsByRecordId(projectId, recordIdA)
      .find((r) => r.stage === 'STAGE_2');
    expect(ref?.disagreementLabel).toBe('INTENDED_D1_D5');
    expect(ref?.notes).toBe('Initial note text');
  });

  it('saves both note and classification together in one call', () => {
    const res = classifyV1Disagreement(container, {
      projectId,
      recordId: recordIdA,
      stage: 'STAGE_2',
      disagreementLabel: 'PROMPT_ERROR',
      notes: 'Prompt failed on complex compound sentence',
    });
    expect(res.ok).toBe(true);

    const ref = container.identification
      .listReferenceDecisionsByRecordId(projectId, recordIdA)
      .find((r) => r.stage === 'STAGE_2');
    expect(ref?.disagreementLabel).toBe('PROMPT_ERROR');
    expect(ref?.notes).toBe('Prompt failed on complex compound sentence');
  });

  it('maintains stable row order by title even after updates create newer timestamps', () => {
    const recs = container.identification.listRecords(projectId);
    const recsMap = new Map(recs.map((r) => [r.id, r]));
    const v2Decisions = new Map<string, { readonly decision: 'INCLUDE' | 'EXCLUDE'; readonly primaryCode: import('@/domain/screening/types').ExclusionCode | null }>([
      [recordIdA, { decision: 'INCLUDE', primaryCode: null }],
      [recordIdB, { decision: 'EXCLUDE', primaryCode: 'EC-2' }],
    ]);

    const initialRefs = container.identification.listReferenceDecisions(projectId);
    const report1 = buildV1ComparisonForStage({
      stage: 'STAGE_2',
      referenceDecisions: initialRefs,
      recordsById: recsMap,
      v2DecisionsByRecordId: v2Decisions,
    });
    expect(report1.items[0]?.recordId).toBe(recordIdA);
    expect(report1.items[1]?.recordId).toBe(recordIdB);

    // Update Beta Study (recordIdB) - this gives it a newer timestamp
    classifyV1Disagreement(container, {
      projectId,
      recordId: recordIdB,
      stage: 'STAGE_2',
      disagreementLabel: 'V1_ERROR',
      notes: 'v1 ground truth was miskeyed',
    });

    const updatedRefs = container.identification.listReferenceDecisions(projectId);
    const report2 = buildV1ComparisonForStage({
      stage: 'STAGE_2',
      referenceDecisions: updatedRefs,
      recordsById: recsMap,
      v2DecisionsByRecordId: v2Decisions,
    });

    // Row order MUST remain stable: Alpha Study first, then Beta Study
    expect(report2.items[0]?.recordId).toBe(recordIdA);
    expect(report2.items[1]?.recordId).toBe(recordIdB);
    expect(report2.items[1]?.notes).toBe('v1 ground truth was miskeyed');
    expect(report2.items[1]?.disagreementLabel).toBe('V1_ERROR');
  });

  it('includes classification and note in validation_results.csv export', () => {
    const now = container.clock.nowIso();
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-1',
      projectId,
      recordId: recordIdA,
      stage: 'STAGE_2',
      mode: 'STANDARD',
      sampleId: null,
      decision: 'INCLUDE',
      primaryCode: null,
      allCodes: [],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: '',
      protocolVersionId: null,
      createdAt: now,
    });

    classifyV1Disagreement(container, {
      projectId,
      recordId: recordIdA,
      stage: 'STAGE_2',
      disagreementLabel: 'INTENDED_D1_D5',
      notes: 'Protocol D1 inclusion verified',
    });

    const wb = getValidationWorkbench(container, projectId);
    expect(wb.ok).toBe(true);
    if (!wb.ok) return;

    const csv = generateValidationResultsCsv(wb.value);
    expect(csv).toContain('Stage 2 Pilot Disagreement');
    expect(csv).toContain('Protocol D1 inclusion verified');
    expect(csv).toContain('INTENDED_D1_D5');
  });

  it('B7: 10 consecutive note saves do not change v1 comparison record count, agreement, or kappa', () => {
    const recs = container.identification.listRecords(projectId);
    const recsMap = new Map(recs.map((r) => [r.id, r]));
    const v2Decisions = new Map<string, { readonly decision: 'INCLUDE' | 'EXCLUDE'; readonly primaryCode: import('@/domain/screening/types').ExclusionCode | null }>([
      [recordIdA, { decision: 'EXCLUDE', primaryCode: 'EC-1' }],
      [recordIdB, { decision: 'INCLUDE', primaryCode: null }],
    ]);

    const initialRefs = container.identification.listReferenceDecisions(projectId);
    const baseline = buildV1ComparisonForStage({
      stage: 'STAGE_2',
      referenceDecisions: initialRefs,
      recordsById: recsMap,
      v2DecisionsByRecordId: v2Decisions,
    });
    expect(baseline.items).toHaveLength(2);

    // Save note 10 times consecutively on recordIdA
    for (let i = 1; i <= 10; i++) {
      const res = classifyV1Disagreement(container, {
        projectId,
        recordId: recordIdA,
        stage: 'STAGE_2',
        notes: `Note iteration ${i}`,
      });
      expect(res.ok).toBe(true);
    }

    const afterRefs = container.identification.listReferenceDecisions(projectId);
    expect(afterRefs.length).toBe(initialRefs.length + 10);

    const afterReport = buildV1ComparisonForStage({
      stage: 'STAGE_2',
      referenceDecisions: afterRefs,
      recordsById: recsMap,
      v2DecisionsByRecordId: v2Decisions,
    });

    expect(afterReport.items).toHaveLength(baseline.items.length);
    expect(afterReport.agreement.matrix.total).toBe(baseline.agreement.matrix.total);
    expect(afterReport.agreement.cohensKappa).toBe(baseline.agreement.cohensKappa);
    expect(afterReport.agreement.percentAgreement).toBe(baseline.agreement.percentAgreement);
    expect(afterReport.items.find((it) => it.recordId === recordIdA)?.notes).toBe('Note iteration 10');
  });
});
