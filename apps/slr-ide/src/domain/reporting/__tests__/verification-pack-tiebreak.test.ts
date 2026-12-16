import { describe, expect, it } from 'vitest';
import type { CanonicalRecord } from '@/domain/identification/types';
import type { HumanDecision, StageResult } from '@/domain/screening/types';
import { buildVerificationPackTiebreakCheck } from '../verification-pack-tiebreak';

function makeRecord(id: string, title: string): CanonicalRecord {
  return {
    id, projectId: 'proj-1', canonicalIntoId: null, primaryStudyRecordId: null,
    title, titleNorm: title.toLowerCase(), abstract: '', authors: 'Author, A.', year: 2026,
    doi: null, doiNorm: null, authorKeywords: '', indexTerms: '', venue: '', documentType: '',
    dbRecordId: null, citationCount: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  };
}

function makeHuman(overrides: Partial<HumanDecision> & { id: string; recordId: string; createdAt: string }): HumanDecision {
  return {
    projectId: 'proj-1', stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
    decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null,
    qaTotal: null, qaBand: null, rationale: '', protocolVersionId: 'pv-1', ...overrides,
  };
}

function makeAi(overrides: Partial<StageResult> & { id: string; recordId: string; createdAt: string }): StageResult {
  return {
    projectId: 'proj-1', runId: 'run-1', llmCallId: 'call-1', stage: 'STAGE_2',
    payload: {}, derived: {}, decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [],
    qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [],
    outcomeStatus: 'ASSESSED', errorCode: null, ...overrides,
  };
}

describe('verification-pack-tiebreak', () => {
  it('flags tied timestamps where tie-break order changes effective Stage 2 status and leaves benign ties as non-differing', () => {
    const ts = '2026-11-25T10:00:00.000Z';
    const rHumanDiffers = makeRecord('01REC_00000001', 'Human Tie Differs');
    const rCritDiffers = makeRecord('01REC_00000002', 'Human Criterion Tie Differs');
    const rThreeWay = makeRecord('01REC_00000003', 'Three-Way Middle Row Differs');
    const rAiDiffers = makeRecord('01REC_00000004', 'AI Tie Differs');
    const rSameHuman = makeRecord('01REC_00000005', 'Human Tie Same Status');
    const rSuperseded = makeRecord('01REC_00000006', 'Human Tie Superseded Later');
    const rAiOverridden = makeRecord('01REC_00000007', 'AI Tie Overridden By Human');
    const rBlindIgnored = makeRecord('01REC_00000008', 'Blind Audit Tie Ignored');
    const rNoTie = makeRecord('01REC_00000009', 'Distinct Timestamps');

    const res = buildVerificationPackTiebreakCheck({
      projectId: 'proj-1',
      exportedAt: '2026-11-26T17:00:00.000Z',
      protocolVersionId: 'pv-1',
      protocolSemver: '2.3.0',
      records: [
        {
          record: rHumanDiffers,
          stageResults: [],
          humanDecisions: [
            makeHuman({ id: 'h1', recordId: rHumanDiffers.id, decision: 'INCLUDE', createdAt: ts }),
            makeHuman({ id: 'h2', recordId: rHumanDiffers.id, decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], createdAt: ts }),
          ],
        },
        {
          record: rCritDiffers,
          stageResults: [],
          humanDecisions: [
            makeHuman({ id: 'h3', recordId: rCritDiffers.id, decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], createdAt: ts }),
            makeHuman({ id: 'h4', recordId: rCritDiffers.id, decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], createdAt: ts }),
          ],
        },
        {
          record: rThreeWay,
          stageResults: [],
          humanDecisions: [
            makeHuman({ id: 'h5', recordId: rThreeWay.id, decision: 'INCLUDE', createdAt: ts }),
            makeHuman({ id: 'h6', recordId: rThreeWay.id, decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], createdAt: ts }),
            makeHuman({ id: 'h7', recordId: rThreeWay.id, decision: 'INCLUDE', createdAt: ts }),
          ],
        },
        {
          record: rAiDiffers,
          stageResults: [
            makeAi({ id: 's1', recordId: rAiDiffers.id, decision: 'INCLUDE', needsHuman: true, createdAt: ts }),
            makeAi({ id: 's2', recordId: rAiDiffers.id, decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], needsHuman: false, createdAt: ts }),
          ],
          humanDecisions: [],
        },
        {
          record: rSameHuman,
          stageResults: [],
          humanDecisions: [
            makeHuman({ id: 'h8', recordId: rSameHuman.id, decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], rationale: 'First note', createdAt: ts }),
            makeHuman({ id: 'h9', recordId: rSameHuman.id, decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], rationale: 'Second note', createdAt: ts }),
          ],
        },
        {
          record: rSuperseded,
          stageResults: [],
          humanDecisions: [
            makeHuman({ id: 'h10', recordId: rSuperseded.id, decision: 'INCLUDE', createdAt: ts }),
            makeHuman({ id: 'h11', recordId: rSuperseded.id, decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'], createdAt: ts }),
            makeHuman({ id: 'h12', recordId: rSuperseded.id, decision: 'INCLUDE', createdAt: '2026-11-26T00:00:00.000Z' }),
          ],
        },
        {
          record: rAiOverridden,
          stageResults: [
            makeAi({ id: 's3', recordId: rAiOverridden.id, decision: 'INCLUDE', needsHuman: true, createdAt: ts }),
            makeAi({ id: 's4', recordId: rAiOverridden.id, decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], createdAt: ts }),
          ],
          humanDecisions: [
            makeHuman({ id: 'h13', recordId: rAiOverridden.id, decision: 'INCLUDE', createdAt: '2026-11-26T01:00:00.000Z' }),
          ],
        },
        {
          record: rBlindIgnored,
          stageResults: [],
          humanDecisions: [
            makeHuman({ id: 'h14', recordId: rBlindIgnored.id, mode: 'BLIND_AUDIT', decision: 'INCLUDE', createdAt: ts }),
            makeHuman({ id: 'h15', recordId: rBlindIgnored.id, mode: 'BLIND_AUDIT', decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], createdAt: ts }),
          ],
        },
        {
          record: rNoTie,
          stageResults: [makeAi({ id: 's5', recordId: rNoTie.id, createdAt: '2026-11-20T00:00:00.000Z' })],
          humanDecisions: [makeHuman({ id: 'h16', recordId: rNoTie.id, createdAt: '2026-11-21T00:00:00.000Z' })],
        },
      ],
    });

    expect(res.document.schema_version).toBe('m5.40.4-tiebreak-check-v1');
    expect(res.document.tied_record_count).toBe(7);
    expect(res.document.differing_status_count).toBe(4);
    expect(res.document.records.map((r) => r.record_id)).toEqual([
      rHumanDiffers.id,
      rCritDiffers.id,
      rThreeWay.id,
      rAiDiffers.id,
      rSameHuman.id,
      rSuperseded.id,
      rAiOverridden.id,
    ]);

    expect(res.document.records[0]).toMatchObject({
      record_id: rHumanDiffers.id,
      short_id: '00000001',
      tied_human_decision_timestamps: [ts],
      tied_stage_result_timestamps: [],
      status_differs: true,
      status_with_rowid_asc: { source: 'HUMAN', decision: 'EXCLUDE', primary_code: 'EC-6' },
      status_without_tiebreak: { source: 'HUMAN', decision: 'INCLUDE', primary_code: 'NONE' },
    });
    expect(res.document.records[2]).toMatchObject({
      record_id: rThreeWay.id,
      status_differs: true,
      status_with_rowid_asc: { source: 'HUMAN', decision: 'INCLUDE', primary_code: 'NONE' },
      status_without_tiebreak: { source: 'HUMAN', decision: 'EXCLUDE', primary_code: 'EC-6' },
    });
    expect(res.document.records[3]).toMatchObject({
      record_id: rAiDiffers.id,
      tied_human_decision_timestamps: [],
      tied_stage_result_timestamps: [ts],
      status_differs: true,
      status_with_rowid_asc: { source: 'AI', decision: 'EXCLUDE', primary_code: 'EC-5' },
      status_without_tiebreak: { source: 'AI', decision: 'INCLUDE', primary_code: 'NONE' },
    });
    expect(res.document.records[4]).toMatchObject({
      record_id: rSameHuman.id,
      status_differs: false,
      status_with_rowid_asc: { source: 'HUMAN', decision: 'EXCLUDE', primary_code: 'EC-6' },
      status_without_tiebreak: null,
    });
    expect(res.document.records[6]).toMatchObject({
      record_id: rAiOverridden.id,
      status_differs: false,
      status_with_rowid_asc: { source: 'HUMAN', decision: 'INCLUDE', primary_code: 'NONE' },
      status_without_tiebreak: null,
    });
  });
});
