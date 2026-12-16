import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import type { CanonicalRecord } from '@/domain/identification/types';
import type {
  ExclusionCode,
  NeedsHumanReason,
  RunRecord,
  Stage1DerivedResult,
  Stage1Payload,
} from '@/domain/screening/types';
import type { ReviewQueueFilter } from '@/application/use-cases/screening-dto';
import { computeInMemoryReferenceQueue } from './m4-6-review-in-memory-queue';

function insertMockStageResult(
  container: AppContainer,
  projectId: string,
  runId: string,
  recordId: string,
  llmCallId: string,
  decision: 'INCLUDE' | 'EXCLUDE',
  primaryCode: ExclusionCode | null,
  needsHuman: boolean,
  needsHumanReasons: NeedsHumanReason[],
  createdAt: string,
  stage: 'STAGE_1' | 'STAGE_2' = 'STAGE_1'
): void {
  const allCodes: ExclusionCode[] = primaryCode ? [primaryCode] : [];
  const payload: Stage1Payload = {
    criteria: {
      EC1: { reasoning: '', status: decision === 'INCLUDE' ? 'NOT_VIOLATED' : 'VIOLATED', quote: '' },
      EC2: { reasoning: '', status: 'NOT_VIOLATED', quote: '' },
      EC3: { reasoning: '', status: 'NOT_VIOLATED', quote: '' },
    },
    twin_label: 'DT_SELF',
    abstract_missing: false,
    confidence: needsHuman ? 'LOW' : 'HIGH',
  };
  const derived: Stage1DerivedResult = {
    decision, primaryCode: primaryCode ?? 'NONE', allCodes, needsHuman, needsHumanReasons, quoteChecks: [],
  };
  container.screening.insertStageResult(projectId, {
    id: `sr_${llmCallId}`, projectId, runId, llmCallId, recordId, stage, decision, primaryCode, allCodes,
    qaTotal: null, qaBand: null, needsHuman, needsHumanReasons, quoteChecks: [], payload, derived, createdAt,
  });
}

describe('M4.6 review SQL vs in-memory equivalence test (A6.2, Stage 1 & Stage 2)', () => {
  it('returns identical counts and items for all 8 filters across Stage 1 and Stage 2', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m4-6-eq-'));
    const container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    const projectId = 'proj_eq';
    container.projects.insert({
      id: projectId, name: 'Equivalence Test Project', description: 'SQL vs in-memory parity',
      createdAt: '2026-10-24T00:00:00Z', updatedAt: '2026-10-24T00:00:00Z',
    });

    const seed1 = seedProtocolFromDocs(container, projectId);
    if (!seed1.ok) throw new Error(`seed failed: ${seed1.error}`);
    const pv1Id = seed1.value.id;

    const records: CanonicalRecord[] = Array.from({ length: 10 }, (_, idx) => {
      const i = idx + 1;
      return {
        id: `rec_${String(i).padStart(3, '0')}`, projectId,
        title: `Paper ${i}: Digital Twin Study on Edge Computing`,
        titleNorm: `paper ${i} digital twin study on edge computing`,
        authors: `Author ${i}`, year: 2024, doi: `10.1000/dt.${i}`, doiNorm: `10.1000/dt.${i}`,
        venue: 'IEEE Trans', documentType: 'journal', abstract: `Abstract for paper ${i}`,
        authorKeywords: 'digital twin; edge', indexTerms: 'systems', canonicalIntoId: null,
        dbRecordId: null, citationCount: null, createdAt: '2026-10-24T00:00:00Z', updatedAt: '2026-10-24T00:00:00Z',
      };
    });

    container.identification.insertSearch(projectId, {
      id: 's1', projectId, sourceDb: 'IEEE Xplore', searchArm: 'S1', prismaColumn: 'DATABASES',
      platformInterface: 'web', searchDate: '2026-10-24', searchString: 'digital twin', filters: '',
      hitsReported: 10, notes: '', createdAt: '2026-10-24T00:00:00Z',
    });
    container.identification.saveBatchAtomic(projectId, {
      batch: {
        id: 'b1', projectId, searchId: 's1', format: 'IEEE_CSV', fileName: 'test.csv',
        fileSha256: 'sha', rowsInFile: 10, rowsInvalid: 0, rowsDupWithinFile: 0, rowsDupExisting: 0,
        rowsInserted: 10, automationRemovedCount: 0, automationRemovedReason: '',
        otherRemovedCount: 0, otherRemovedReason: '', isLegacy: false, notes: '', createdAt: '2026-10-24T00:00:00Z',
      },
      sourceRows: [], newRecords: records, updatedRecords: [], recordSources: [],
    });

    container.identification.insertRecordTag(projectId, { id: 't1', projectId, recordId: 'rec_001', tag: 'benchmark', createdAt: '2026-10-24T00:00:00Z' });
    container.identification.insertRecordTag(projectId, { id: 't2', projectId, recordId: 'rec_007', tag: 'benchmark', createdAt: '2026-10-24T00:00:00Z' });

    container.identification.insertReferenceDecisions(projectId, [
      { id: 'ref1', projectId, recordId: 'rec_001', stage: 'STAGE_1', decision: 'INCLUDE', exclusionCode: null, disagreementLabel: null, sourceLabel: 'v1', notes: '', createdAt: '2026-10-24T00:00:00Z' },
      { id: 'ref2', projectId, recordId: 'rec_002', stage: 'STAGE_1', decision: 'EXCLUDE', exclusionCode: 'EC-1', disagreementLabel: null, sourceLabel: 'v1', notes: '', createdAt: '2026-10-24T00:00:00Z' },
      { id: 'ref_s2_1', projectId, recordId: 'rec_001', stage: 'STAGE_2', decision: 'EXCLUDE', exclusionCode: 'EC-4', disagreementLabel: null, sourceLabel: 'v1', notes: '', createdAt: '2026-10-24T00:00:00Z' },
      { id: 'ref_s2_8', projectId, recordId: 'rec_008', stage: 'STAGE_2', decision: 'INCLUDE', exclusionCode: null, disagreementLabel: null, sourceLabel: 'v1', notes: '', createdAt: '2026-10-24T00:00:00Z' },
    ]);

    const run1: RunRecord = {
      id: 'run_1', projectId, protocolVersionId: pv1Id, stage: 'STAGE_1', runKind: 'PRODUCTION', provider: 'MOCK',
      modelId: 'mock-model', thinkingLevel: 'MINIMAL', temperature: null, serviceTier: null, maxOutputTokens: null,
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 1, status: 'COMPLETED', totalJobs: 9, completedJobs: 9, failedJobs: 0,
      promptSha256: 'p1', schemaSha256: 's1', modelDataSha256: null, pdfTokensPerPage: null, startedAt: null, finishedAt: null, createdAt: '2026-10-24T03:00:00Z',
    };
    const jobs = records.slice(0, 9).map((r) => ({
      id: `job_${r.id}`, projectId, runId: run1.id, recordId: r.id, status: 'SUCCEEDED' as const,
      attempts: 1, lastError: null, claimedBy: 'worker', claimedAt: '2026-10-24T03:00:00Z',
      createdAt: '2026-10-24T03:00:00Z', updatedAt: '2026-10-24T03:05:00Z',
    }));
    container.screening.insertRunWithJobs(projectId, run1, jobs);

    const insertCall = (rId: string, jobPref: string, callId: string, recId: string, method: 'text_only' | 'inline') => {
      container.screening.insertLlmCall(projectId, {
        id: callId, projectId, runId: rId, jobId: `${jobPref}_${recId}`, recordId: recId, provider: 'MOCK',
        attemptNumber: 1, modelId: 'mock-model', thinkingLevel: 'MINIMAL', status: 'completed',
        errorCode: null, errorMessage: null, interactionId: null, serviceTier: null, temperature: null, maxOutputTokens: null,
        inputMethod: method, pdfSha256: null, fileUri: null, requestHash: 'h', rawResponseText: '{}', rawRequestJson: '{}',
        inputTokens: 100, outputTokens: 50, thinkingTokens: 0, cachedTokens: 0, usageJson: '{}', costUsd: 0.001, warning: null,
        durationMs: 100, sdkVersion: null, createdAt: '2026-10-24T03:00:00Z',
      });
    };

    insertCall(run1.id, 'job', 'c1', 'rec_001', 'text_only');
    insertMockStageResult(container, projectId, run1.id, 'rec_001', 'c1', 'EXCLUDE', 'EC-1', false, [], '2026-10-24T03:01:00Z');
    insertCall(run1.id, 'job', 'c2', 'rec_002', 'text_only');
    insertMockStageResult(container, projectId, run1.id, 'rec_002', 'c2', 'INCLUDE', null, false, [], '2026-10-24T03:02:00Z');
    insertCall(run1.id, 'job', 'c3', 'rec_003', 'text_only');
    insertMockStageResult(container, projectId, run1.id, 'rec_003', 'c3', 'EXCLUDE', 'EC-2', false, [], '2026-10-24T03:03:00Z');
    insertCall(run1.id, 'job', 'c4', 'rec_004', 'text_only');
    insertMockStageResult(container, projectId, run1.id, 'rec_004', 'c4', 'EXCLUDE', 'EC-3', true, ['LOW_CONFIDENCE_EXCLUDE'], '2026-10-24T03:04:00Z');
    insertCall(run1.id, 'job', 'c5', 'rec_005', 'text_only');
    insertMockStageResult(container, projectId, run1.id, 'rec_005', 'c5', 'EXCLUDE', 'EC-1', true, ['UNVERIFIED_QUOTE'], '2026-10-24T03:05:00Z');
    insertCall(run1.id, 'job', 'c6_old', 'rec_006', 'text_only');
    insertMockStageResult(container, projectId, run1.id, 'rec_006', 'c6_old', 'EXCLUDE', 'EC-3', true, ['LOW_CONFIDENCE_EXCLUDE'], '2026-10-24T03:05:00Z');
    insertCall(run1.id, 'job', 'c6_new', 'rec_006', 'text_only');
    insertMockStageResult(container, projectId, run1.id, 'rec_006', 'c6_new', 'INCLUDE', null, false, [], '2026-10-24T03:06:00Z');
    insertCall(run1.id, 'job', 'c7', 'rec_007', 'text_only');
    insertMockStageResult(container, projectId, run1.id, 'rec_007', 'c7', 'INCLUDE', null, false, [], '2026-10-24T03:07:00Z');
    insertCall(run1.id, 'job', 'c8', 'rec_008', 'text_only');
    insertMockStageResult(container, projectId, run1.id, 'rec_008', 'c8', 'INCLUDE', null, false, [], '2026-10-24T03:08:00Z');
    insertCall(run1.id, 'job', 'c9', 'rec_009', 'text_only');
    insertMockStageResult(container, projectId, run1.id, 'rec_009', 'c9', 'INCLUDE', null, false, [], '2026-10-24T03:09:00Z');

    // Repeat run on Stage 1: rec_002 agrees (INCLUDE), rec_003 disagrees (primary EXCLUDE vs repeat INCLUDE)
    const runRepeat: RunRecord = {
      ...run1, id: 'run_repeat_1', runKind: 'REPEAT_SAMPLE', totalJobs: 2, completedJobs: 2, createdAt: '2026-10-24T04:00:00Z',
    };
    container.screening.insertRunWithJobs(
      projectId, runRepeat,
      ['rec_002', 'rec_003'].map((rId) => ({
        id: `job_rep_${rId}`, projectId, runId: runRepeat.id, recordId: rId, status: 'SUCCEEDED' as const,
        attempts: 1, lastError: null, claimedBy: 'worker', claimedAt: '2026-10-24T04:00:00Z',
        createdAt: '2026-10-24T04:00:00Z', updatedAt: '2026-10-24T04:05:00Z',
      }))
    );
    insertCall(runRepeat.id, 'job_rep', 'c_rep_2', 'rec_002', 'text_only');
    insertMockStageResult(container, projectId, runRepeat.id, 'rec_002', 'c_rep_2', 'INCLUDE', null, false, [], '2026-10-24T04:01:00Z');
    insertCall(runRepeat.id, 'job_rep', 'c_rep_3', 'rec_003', 'text_only');
    insertMockStageResult(container, projectId, runRepeat.id, 'rec_003', 'c_rep_3', 'INCLUDE', null, false, [], '2026-10-24T04:02:00Z');

    // Stage 1 human overrides: rec_001 (model EXCLUDE -> human INCLUDE), rec_002 (model INCLUDE -> human EXCLUDE)
    container.screening.insertHumanDecision(projectId, {
      id: 'hd_001', projectId, recordId: 'rec_001', stage: 'STAGE_1', mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: null, allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Reviewer included', protocolVersionId: pv1Id, createdAt: '2026-10-24T05:00:00Z',
    });
    container.screening.insertHumanDecision(projectId, {
      id: 'hd_002', projectId, recordId: 'rec_002', stage: 'STAGE_1', mode: 'STANDARD', sampleId: null,
      decision: 'EXCLUDE', primaryCode: 'EC-2', allCodes: ['EC-2'], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Reviewer excluded due to EC-2', protocolVersionId: pv1Id, createdAt: '2026-10-24T05:01:00Z',
    });

    // Stage 2 run & results (rec_001, rec_006, rec_007, rec_008 screened; rec_009 unscreened)
    const runS2: RunRecord = { ...run1, id: 'run_s2_1', stage: 'STAGE_2', totalJobs: 4, completedJobs: 4, createdAt: '2026-10-24T06:00:00Z' };
    container.screening.insertRunWithJobs(
      projectId, runS2,
      ['rec_001', 'rec_006', 'rec_007', 'rec_008'].map((rId) => ({
        id: `job_s2_${rId}`, projectId, runId: runS2.id, recordId: rId, status: 'SUCCEEDED' as const,
        attempts: 1, lastError: null, claimedBy: 'worker', claimedAt: '2026-10-24T06:00:00Z',
        createdAt: '2026-10-24T06:00:00Z', updatedAt: '2026-10-24T06:05:00Z',
      }))
    );

    insertCall(runS2.id, 'job_s2', 'c_s2_1', 'rec_001', 'inline');
    insertMockStageResult(container, projectId, runS2.id, 'rec_001', 'c_s2_1', 'EXCLUDE', 'EC-4', false, [], '2026-10-24T06:01:00Z', 'STAGE_2');
    insertCall(runS2.id, 'job_s2', 'c_s2_6', 'rec_006', 'inline');
    insertMockStageResult(container, projectId, runS2.id, 'rec_006', 'c_s2_6', 'EXCLUDE', 'EC-5', true, ['LOW_CONFIDENCE_EXCLUDE'], '2026-10-24T06:02:00Z', 'STAGE_2');
    insertCall(runS2.id, 'job_s2', 'c_s2_7', 'rec_007', 'inline');
    insertMockStageResult(container, projectId, runS2.id, 'rec_007', 'c_s2_7', 'INCLUDE', null, false, [], '2026-10-24T06:03:00Z', 'STAGE_2');
    insertCall(runS2.id, 'job_s2', 'c_s2_8', 'rec_008', 'inline');
    insertMockStageResult(container, projectId, runS2.id, 'rec_008', 'c_s2_8', 'INCLUDE', null, false, [], '2026-10-24T06:04:00Z', 'STAGE_2');

    container.screening.insertHumanDecision(projectId, {
      id: 'hd_s2_001', projectId, recordId: 'rec_001', stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: null, allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Stage 2 human include override', protocolVersionId: pv1Id, createdAt: '2026-10-24T06:10:00Z',
    });
    container.screening.insertHumanDecision(projectId, {
      id: 'hd_s2_007', projectId, recordId: 'rec_007', stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Stage 2 human exclude override', protocolVersionId: pv1Id, createdAt: '2026-10-24T06:11:00Z',
    });

    const filters: ReviewQueueFilter[] = [
      'ALL_SCREENED', 'UNSCREENED', 'INCLUDE', 'EXCLUDE',
      'NEEDS_HUMAN', 'HUMAN_REVIEWED', 'DISAGREEMENT_V1', 'REPEAT_DISAGREEMENT', 'BENCHMARK',
    ];

    for (const stage of ['STAGE_1', 'STAGE_2'] as const) {
      for (const filter of filters) {
        const ref = computeInMemoryReferenceQueue(container, projectId, stage, pv1Id, filter);
        const sqlPage = container.screening.getReviewQueuePage(projectId, {
          stage, protocolVersionId: pv1Id, filter, sort: 'NEEDS_HUMAN_FIRST', limit: 100,
        });
        expect(sqlPage.counts).toMatchObject(ref.counts);
        expect(sqlPage.items.map((it) => it.record.id).sort()).toEqual(ref.itemIds);
      }
    }

    const s1Rep = container.screening.getReviewQueuePage(projectId, {
      stage: 'STAGE_1', protocolVersionId: pv1Id, filter: 'REPEAT_DISAGREEMENT', sort: 'NEEDS_HUMAN_FIRST', limit: 100,
    });
    expect(s1Rep.counts.repeatDisagreementCount).toBe(1);
    expect(s1Rep.items).toHaveLength(1);
    expect(s1Rep.items[0]!.record.id).toBe('rec_003');
    expect(s1Rep.items[0]!.disagreesWithRepeat).toBe(true);
    expect(s1Rep.items[0]!.repeatDecision).toBe('INCLUDE');

    const s2All = container.screening.getReviewQueuePage(projectId, {
      stage: 'STAGE_2', protocolVersionId: pv1Id, filter: 'ALL_SCREENED', sort: 'NEEDS_HUMAN_FIRST', limit: 100,
    });
    expect(s2All.items.map((i) => i.record.id)).toContain('rec_001');
    expect(s2All.items.map((i) => i.record.id)).not.toContain('rec_002');

    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });
});
