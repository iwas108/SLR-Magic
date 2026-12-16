import { describe, expect, it } from 'vitest';
import type { CanonicalRecord } from '@/domain/identification/types';
import type {
  ExclusionCode,
  HumanDecision,
  HumanDecisionMode,
  StageResult,
} from '@/domain/screening/types';
import {
  computeModelVsHumanComparison,
  generateModelVsHumanCsv,
} from '../validation/model-vs-human';

function makeRecord(id: string, title: string, year = 2024, doi = '10.1000/xyz'): CanonicalRecord {
  return {
    id,
    projectId: 'p1',
    title,
    titleNorm: title.toLowerCase(),
    abstract: 'abstract',
    authors: 'Author et al.',
    year,
    doi,
    doiNorm: doi,
    venue: 'Venue',
    documentType: 'journal-article',
    canonicalIntoId: null,
    primaryStudyRecordId: null,
    authorKeywords: '',
    indexTerms: '',
    dbRecordId: id,
    citationCount: null,
    createdAt: '2026-10-31T00:00:00Z',
    updatedAt: '2026-10-31T00:00:00Z',
  };
}

function makeStageResult(
  recordId: string,
  decision: 'INCLUDE' | 'EXCLUDE' | null,
  primaryCode: ExclusionCode | null = null
): StageResult {
  return {
    id: `sr_${recordId}`,
    projectId: 'p1',
    runId: 'run_1',
    llmCallId: `call_${recordId}`,
    recordId,
    stage: 'STAGE_2',
    decision,
    primaryCode,
    allCodes: primaryCode ? [primaryCode] : [],
    qaTotal: null,
    qaBand: null,
    needsHuman: false,
    needsHumanReasons: [],
    payload: {} as StageResult['payload'],
    derived: {} as StageResult['derived'],
    quoteChecks: [],
    createdAt: '2026-10-31T10:00:00Z',
  };
}

function makeHumanDecision(
  recordId: string,
  decision: 'INCLUDE' | 'EXCLUDE' | null,
  primaryCode: ExclusionCode | null = null,
  mode: HumanDecisionMode = 'STANDARD',
  createdAt = '2026-10-31T11:00:00Z',
  pvId = 'pv_1'
): HumanDecision {
  return {
    id: `hd_${recordId}_${createdAt}`,
    projectId: 'p1',
    recordId,
    stage: 'STAGE_2',
    mode,
    decision,
    primaryCode,
    allCodes: primaryCode ? [primaryCode] : [],
    qaScoresJson: '{}',
    qaTotal: null,
    qaBand: null,
    rationale: 'Reviewer rationale',
    protocolVersionId: pvId,
    sampleId: null,
    createdAt,
  };
}

describe('model-vs-human comparison domain module', () => {
  it('computes 2x2 matrix, kappa, and primary code agreement accurately', () => {
    const records = new Map<string, CanonicalRecord>([
      ['r1', makeRecord('r1', 'Twin paper 1')],
      ['r2', makeRecord('r2', 'Twin paper 2')],
      ['r3', makeRecord('r3', 'Twin paper 3')],
      ['r4', makeRecord('r4', 'Twin paper 4')],
      ['r5', makeRecord('r5', 'Twin paper 5, with comma')],
      ['r6', makeRecord('r6', 'Twin paper 6 "quoted"')],
    ]);

    const stageResults: StageResult[] = [
      makeStageResult('r1', 'INCLUDE'),
      makeStageResult('r2', 'EXCLUDE', 'EC-1'),
      makeStageResult('r3', 'INCLUDE'),
      makeStageResult('r4', 'EXCLUDE', 'EC-2'),
      makeStageResult('r5', null), // no model decision
      makeStageResult('r6', 'INCLUDE'), // no human decision
    ];

    const humanDecisions: HumanDecision[] = [
      makeHumanDecision('r1', 'INCLUDE', null, 'STANDARD', '2026-10-31T09:00:00Z'),
      makeHumanDecision('r2', 'EXCLUDE', 'EC-1', 'STANDARD', '2026-10-31T09:00:00Z'),
      // Older decision superseded by newer one
      makeHumanDecision('r3', 'INCLUDE', null, 'STANDARD', '2026-10-31T08:00:00Z'),
      makeHumanDecision('r3', 'EXCLUDE', 'EC-3', 'STANDARD', '2026-10-31T09:00:00Z'),
      makeHumanDecision('r4', 'EXCLUDE', 'EC-1', 'STANDARD', '2026-10-31T09:00:00Z'), // model EC-2 vs human EC-1
      makeHumanDecision('r5', 'EXCLUDE', 'EC-1', 'STANDARD', '2026-10-31T09:00:00Z'),
      makeHumanDecision('r1', 'EXCLUDE', 'EC-1', 'BLIND_AUDIT'), // non-standard mode should be ignored
    ];

    const pvMap = new Map([['pv_1', '1.1.0']]);

    const report = computeModelVsHumanComparison({
      runId: 'run_1',
      stage: 'STAGE_2',
      stageResults,
      humanDecisions,
      recordsById: records,
      protocolVersionsById: pvMap,
    });

    expect(report.totalRecordsInRun).toBe(6);
    expect(report.withHumanDecisionCount).toBe(5);
    expect(report.withoutHumanDecisionCount).toBe(1);
    expect(report.noModelDecisionCount).toBe(1);
    expect(report.evaluatedCount).toBe(4); // r1, r2, r3, r4
    expect(report.confusionMatrix.tp).toBe(1); // r1: Human INC, Model INC
    expect(report.confusionMatrix.tn).toBe(2); // r2, r4: Human EXC, Model EXC
    expect(report.confusionMatrix.fp).toBe(1); // r3: Human EXC, Model INC
    expect(report.confusionMatrix.fn).toBe(0);
    expect(report.agreementCount).toBe(3); // r1, r2, r4
    expect(report.disagreementCount).toBe(1); // r3
    expect(report.percentAgreement).toBe(0.75);
    expect(report.jointExclusionsCount).toBe(2); // r2, r4
    expect(report.matchingPrimaryCodeCount).toBe(1); // r2 (EC-1 = EC-1)
    expect(report.primaryCodeAgreementRate).toBe(0.5);

    // CSV generation
    const csv = generateModelVsHumanCsv(report);
    expect(csv).toContain('Record ID,Title,Year,DOI,Model Decision');
    expect(csv).toContain('"Twin paper 5, with comma"');
    expect(csv).toContain('"Twin paper 6 ""quoted"""');
    expect(csv).toContain('NO_MODEL_DECISION');
    expect(csv).toContain('NO_HUMAN_DECISION');
    expect(csv).toContain('DISAGREEMENT');
    expect(csv).toContain('AGREEMENT');
  });

  it('covers branch where protocolVersionsById is omitted or missing key, and FN scenario', () => {
    const records = new Map<string, CanonicalRecord>([
      ['r1', makeRecord('r1', 'Rec 1', 2020, '')],
      ['r2', { ...makeRecord('r2', 'Rec 2'), year: 0 as unknown as number, doi: null }],
      ['r3', makeRecord('r3', 'Rec 3')],
    ]);

    const stageResults: StageResult[] = [
      makeStageResult('r1', 'EXCLUDE', 'EC-1'), // FN (Human INC, Model EXC)
      makeStageResult('r2', 'EXCLUDE', null), // Joint EXC with null model code
      makeStageResult('r3', 'EXCLUDE', 'EC-5'), // Joint EXC with different codes
    ];

    const humanDecisions: HumanDecision[] = [
      makeHumanDecision('r1', 'INCLUDE', null, 'STANDARD', '2026-10-31T09:00:00Z', 'pv_missing'),
      makeHumanDecision('r2', 'EXCLUDE', 'EC-2', 'STANDARD', '2026-10-31T09:00:00Z', 'pv_missing'),
      makeHumanDecision('r3', 'EXCLUDE', null, 'STANDARD', '2026-10-31T09:00:00Z', 'pv_missing'),
      makeHumanDecision('r4', null, null, 'STANDARD'), // no decision
    ];

    const reportNoPv = computeModelVsHumanComparison({
      runId: 'run_2',
      stage: 'STAGE_2',
      stageResults,
      humanDecisions,
      recordsById: records,
      // protocolVersionsById omitted
    });

    expect(reportNoPv.confusionMatrix.fn).toBe(1);
    expect(reportNoPv.items[0]?.humanProtocolVersion).toBe('pv_missing');
    expect(reportNoPv.matchingPrimaryCodeCount).toBe(0);

    const reportWithMissingPv = computeModelVsHumanComparison({
      runId: 'run_3',
      stage: 'STAGE_2',
      stageResults,
      humanDecisions,
      recordsById: records,
      protocolVersionsById: new Map([['other_pv', '2.0.0']]), // key missing
    });
    expect(reportWithMissingPv.items[0]?.humanProtocolVersion).toBe('pv_missing');

    const csv = generateModelVsHumanCsv(reportNoPv);
    expect(csv).toContain('pv_missing');
  });

  it('handles empty results and all-missing cases gracefully', () => {
    const report = computeModelVsHumanComparison({
      runId: 'run_empty',
      stage: 'STAGE_1',
      stageResults: [],
      humanDecisions: [],
      recordsById: new Map(),
    });

    expect(report.totalRecordsInRun).toBe(0);
    expect(report.evaluatedCount).toBe(0);
    expect(report.primaryCodeAgreementRate).toBeNull();
    expect(report.cohensKappa).toBe(0);
    const csv = generateModelVsHumanCsv(report);
    expect(csv).toBe('Record ID,Title,Year,DOI,Model Decision,Model Primary Code,Human Decision,Human Primary Code,Human Protocol Version,Status');
  });

  it('handles fallback title when record is missing from recordsById', () => {
    const stageResults: StageResult[] = [
      makeStageResult('unknown_rec', 'INCLUDE'),
    ];
    const report = computeModelVsHumanComparison({
      runId: 'run_unknown',
      stage: 'STAGE_1',
      stageResults,
      humanDecisions: [],
      recordsById: new Map(),
    });
    expect(report.items[0]?.title).toBe('Record unknown_rec');
    expect(report.items[0]?.status).toBe('NO_HUMAN_DECISION');
  });
});
