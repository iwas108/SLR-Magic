import { describe, expect, it } from 'vitest';
import type { RetrievalEvent, StoredFile } from '@/domain/fulltext/fulltext-rules';
import type { FileCheckDecisionRecord } from '@/domain/fulltext/pdf-checks';
import type { HumanDecision, StageResult } from '@/domain/screening/types';
import {
  deriveRecordJourneyRow,
  type DeriveRecordJourneyInput,
} from '../journey/record-journey-deriver';

function makeSr(overrides: Partial<StageResult>): StageResult {
  return {
    id: 'sr-1',
    projectId: 'p1',
    runId: 'run-1',
    llmCallId: 'call-1',
    recordId: 'rec-00000001',
    stage: 'STAGE_1',
    payload: {},
    derived: {},
    decision: 'INCLUDE',
    primaryCode: null,
    allCodes: [],
    needsHuman: false,
    needsHumanReasons: [],
    quoteChecks: [],
    outcomeStatus: 'ASSESSED',
    errorCode: null,
    qaBand: null,
    qaTotal: null,
    createdAt: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

function makeHd(overrides: Partial<HumanDecision>): HumanDecision {
  return {
    id: 'hd-1',
    projectId: 'p1',
    protocolVersionId: 'pv-1',
    recordId: 'rec-00000001',
    stage: 'STAGE_1',
    mode: 'STANDARD',
    sampleId: null,
    decision: 'INCLUDE',
    primaryCode: null,
    allCodes: [],
    qaScoresJson: null,
    rationale: '',
    qaBand: null,
    qaTotal: null,
    createdAt: '2026-12-01T01:00:00Z',
    ...overrides,
  };
}

function makeBaseInput(overrides: Partial<DeriveRecordJourneyInput> = {}): DeriveRecordJourneyInput {
  return {
    recordId: 'rec-00000001',
    title: 'Edge DT Study',
    authors: 'Author A',
    year: 2026,
    doi: '10.1000/1',
    arm: 'DATABASES',
    sourceDb: 'Scopus',
    canonicalIntoId: null,
    primaryStudyRecordId: null,
    isBenchmark: false,
    s1Results: [],
    s1Human: [],
    s2Results: [],
    s2Human: [],
    s3Results: [],
    s3Human: [],
    retrievalEvents: [],
    files: [],
    fileCheckDecisions: [],
    coding: { status: 'NA', rCount: null },
    ...overrides,
  };
}

describe('M5.53 Record Journey domain deriver & PRISMA flow builder', () => {
  it('derives merged duplicates, Stage 1 exclusions/pending/not-assessed, and retrieval states', () => {
    const merged = deriveRecordJourneyRow(makeBaseInput({ canonicalIntoId: 'rec-canon-1' }));
    expect(merged.terminalBucket).toBe('post_import_merged');
    expect(merged.steps[1]?.status).toBe('MERGED');

    const s1Excl = deriveRecordJourneyRow(makeBaseInput({
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'EXCLUDE', primaryCode: 'EC-2' })],
    }));
    expect(s1Excl.terminalBucket).toBe('db_excluded_s1');
    expect(s1Excl.decisionActor).toBe('AI_ONLY');

    const s1HumanOverride = deriveRecordJourneyRow(makeBaseInput({
      arm: 'OTHER_METHODS',
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      s1Human: [makeHd({ stage: 'STAGE_1', decision: 'EXCLUDE', primaryCode: 'EC-1' })],
    }));
    expect(s1HumanOverride.terminalBucket).toBe('other_identified');
    expect(s1HumanOverride.decisionActor).toBe('HUMAN_OVERRIDDEN');

    const s1NotAssessed = deriveRecordJourneyRow(makeBaseInput({
      s1Results: [makeSr({ stage: 'STAGE_1', decision: null, outcomeStatus: 'NOT_ASSESSED', errorCode: 'RATE_LIMIT' })],
    }));
    expect(s1NotAssessed.steps[2]?.status).toBe('NOT_ASSESSED');

    const s1NeedsHuman = deriveRecordJourneyRow(makeBaseInput({
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'EXCLUDE', needsHuman: true })],
    }));
    expect(s1NeedsHuman.steps[2]?.summary).toBe('Awaiting human');

    const s1Pending = deriveRecordJourneyRow(makeBaseInput());
    expect(s1Pending.steps[2]?.status).toBe('PENDING');

    const notRet = deriveRecordJourneyRow(makeBaseInput({
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      retrievalEvents: [{
        id: 're-1', projectId: 'p1', recordId: 'rec-00000001', status: 'NOT_RETRIEVED',
        source: 'MANUAL', notRetrievedReason: 'NO_ACCESS', fileId: null, detailJson: '{}', createdAt: '2026-12-01T00:00:00Z',
      } as RetrievalEvent],
    }));
    expect(notRet.terminalBucket).toBe('db_not_retrieved');
    expect(notRet.steps[3]?.status).toBe('NOT_RETRIEVED');

    const retPendingOther = deriveRecordJourneyRow(makeBaseInput({
      arm: 'OTHER_METHODS',
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'INCLUDE' })],
    }));
    expect(retPendingOther.terminalBucket).toBe('other_sought');
    expect(retPendingOther.steps[3]?.status).toBe('PENDING');
  });

  it('derives Stage 2, D23 companion, Stage 3 QA, and Stage 4 coded/withheld/pending states', () => {
    const file: StoredFile = {
      id: 'f-1', projectId: 'p1', recordId: 'rec-00000001', relativePath: 'a.pdf',
      fileName: 'a.pdf', fileSha256: 'sha', sizeBytes: 100, pageCount: 12,
      matchedBy: 'METADATA_DOI', createdAt: '2026-12-01T00:00:00Z', deletedAt: null,
    };
    const fileDec: FileCheckDecisionRecord = {
      id: 'fcd-1', projectId: 'p1', fileId: 'f-1', action: 'CONFIRM', note: '', actor: 'HUMAN', createdAt: '2026-12-01T00:00:00Z',
    };

    const s2Excl = deriveRecordJourneyRow(makeBaseInput({
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      files: [file],
      fileCheckDecisions: [fileDec],
      s2Results: [makeSr({ stage: 'STAGE_2', decision: 'EXCLUDE', primaryCode: 'EC-5' })],
    }));
    expect(s2Excl.terminalBucket).toBe('db_excluded_s2');

    const s2NotAssessed = deriveRecordJourneyRow(makeBaseInput({
      arm: 'OTHER_METHODS',
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      files: [file],
      s2Results: [makeSr({ stage: 'STAGE_2', decision: null, outcomeStatus: 'NOT_ASSESSED', errorCode: 'TRUNCATED' })],
    }));
    expect(s2NotAssessed.terminalBucket).toBe('other_assessed');
    expect(s2NotAssessed.steps[4]?.status).toBe('NOT_ASSESSED');

    const s2NeedsHuman = deriveRecordJourneyRow(makeBaseInput({
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      files: [file],
      s2Results: [makeSr({ stage: 'STAGE_2', decision: 'INCLUDE', needsHuman: true })],
    }));
    expect(s2NeedsHuman.steps[4]?.summary).toBe('Awaiting human');

    const s2Pending = deriveRecordJourneyRow(makeBaseInput({
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      files: [file],
    }));
    expect(s2Pending.steps[4]?.status).toBe('PENDING');

    const coded = deriveRecordJourneyRow(makeBaseInput({
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      s2Results: [makeSr({ stage: 'STAGE_2', decision: 'INCLUDE' })],
      s2Human: [makeHd({ stage: 'STAGE_2', decision: 'INCLUDE' })],
      s3Results: [makeSr({ stage: 'STAGE_3', decision: 'INCLUDE', qaBand: 'HIGH', qaTotal: 7.5 })],
      qaMaxTotal: 8,
      coding: { status: 'CODED', rCount: 5 },
    }));
    expect(coded.terminalBucket).toBe('s4_coded');
    expect(coded.decisionActor).toBe('HUMAN_CONFIRMED');
    expect(coded.qaTotal).toBe(7.5);
    expect(coded.steps[5]?.summary).toBe('QA: 7.5/8 (HIGH)');
    expect(coded.rCount).toBe(5);

    const withheld = deriveRecordJourneyRow(makeBaseInput({
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      s2Results: [makeSr({ stage: 'STAGE_2', decision: 'INCLUDE' })],
      s2Human: [makeHd({ stage: 'STAGE_2', decision: 'INCLUDE' })],
      coding: { status: 'WITHHELD_D38', rCount: null },
    }));
    expect(withheld.terminalBucket).toBe('s4_withheld');

    const companion = deriveRecordJourneyRow(makeBaseInput({
      primaryStudyRecordId: 'rec-primary-1',
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      s2Results: [makeSr({ stage: 'STAGE_2', decision: 'INCLUDE' })],
      s2Human: [makeHd({ stage: 'STAGE_2', decision: 'INCLUDE' })],
      s3Results: [makeSr({ stage: 'STAGE_3', decision: 'INCLUDE', qaBand: 'HIGH', qaTotal: 7 })],
      coding: { status: 'PENDING', rCount: null },
    }));
    expect(companion.codingStatus).toBe('COMPANION_D23');
    expect(companion.terminalBucket).toBe('total_included');
    expect(companion.buckets).not.toContain('s4_pending');
    expect(companion.buckets).not.toContain('s3_appraised');
    expect(companion.steps[5]?.status).toBe('COMPANION');
  });

  it('covers pending/fallback Stage 2-4 branches', () => {
    const pendingS4 = deriveRecordJourneyRow(makeBaseInput({
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      s1Human: [makeHd({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      s2Results: [makeSr({ stage: 'STAGE_2', decision: 'INCLUDE' })],
      s2Human: [makeHd({ stage: 'STAGE_2', decision: 'INCLUDE' })],
      coding: { status: 'PENDING', rCount: null },
    }));
    expect(pendingS4.terminalBucket).toBe('s4_pending');

    const otherS2Excl = deriveRecordJourneyRow(makeBaseInput({
      arm: 'OTHER_METHODS',
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      files: [{
        id: 'f-2', projectId: 'p1', recordId: 'rec-00000001', relativePath: 'b.pdf',
        fileName: 'b.pdf', fileSha256: 'sha2', sizeBytes: 100, pageCount: null,
        matchedBy: 'MANUAL', createdAt: '2026-12-01T00:00:00Z', deletedAt: null,
      }],
      s2Results: [makeSr({ stage: 'STAGE_2', decision: 'EXCLUDE', primaryCode: null })],
    }));
    expect(otherS2Excl.terminalBucket).toBe('other_assessed');

    const codedNullR = deriveRecordJourneyRow(makeBaseInput({
      arm: 'OTHER_METHODS',
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      files: [{
        id: 'f-3', projectId: 'p1', recordId: 'rec-00000001', relativePath: 'c.pdf',
        fileName: 'c.pdf', fileSha256: 'sha3', sizeBytes: 100, pageCount: null,
        matchedBy: 'MANUAL', createdAt: '2026-12-01T00:00:00Z', deletedAt: null,
      }],
      s2Human: [makeHd({ stage: 'STAGE_2', decision: 'INCLUDE' })],
      s3Human: [makeHd({ stage: 'STAGE_3', decision: 'INCLUDE', qaBand: 'LOW' })],
      coding: { status: 'CODED', rCount: null },
    }));
    expect(codedNullR.steps[6]?.summary).toBe('Coded');

    const s2ExclNoFiles = deriveRecordJourneyRow(makeBaseInput({
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      s2Results: [makeSr({ stage: 'STAGE_2', decision: 'EXCLUDE', primaryCode: null })],
    }));
    expect(s2ExclNoFiles.steps[3]?.summary).toBe('Retrieved');

    const s1ExclNoCode = deriveRecordJourneyRow(makeBaseInput({
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'EXCLUDE', primaryCode: null })],
    }));
    expect(s1ExclNoCode.steps[2]?.summary).toBe('NONE');

    const s1NotAssessedNoCode = deriveRecordJourneyRow(makeBaseInput({
      s1Results: [makeSr({ stage: 'STAGE_1', decision: null, outcomeStatus: 'NOT_ASSESSED', errorCode: null })],
    }));
    expect(s1NotAssessedNoCode.steps[2]?.summary).toBe('Not assessed');

    const notRetNoReason = deriveRecordJourneyRow(makeBaseInput({
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      retrievalEvents: [{
        id: 're-2', projectId: 'p1', recordId: 'rec-00000001', status: 'NOT_RETRIEVED',
        source: 'MANUAL', notRetrievedReason: null, fileId: null, detailJson: '{}', createdAt: '2026-12-01T00:00:00Z',
      } as RetrievalEvent],
    }));
    expect(notRetNoReason.steps[3]?.summary).toBe('Pending retrieval');

    const s2NotAssessedNoCode = deriveRecordJourneyRow(makeBaseInput({
      s1Results: [makeSr({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      files: [{
        id: 'f-4', projectId: 'p1', recordId: 'rec-00000001', relativePath: 'd.pdf',
        fileName: 'd.pdf', fileSha256: 'sha4', sizeBytes: 100, pageCount: 5,
        matchedBy: 'MANUAL', createdAt: '2026-12-01T00:00:00Z', deletedAt: null,
      }],
      s2Results: [makeSr({ stage: 'STAGE_2', decision: null, outcomeStatus: 'NOT_ASSESSED', errorCode: null })],
    }));
    expect(s2NotAssessedNoCode.steps[4]?.summary).toBe('Not assessed');

    const humanOnlyS1 = deriveRecordJourneyRow(makeBaseInput({
      s1Results: [makeSr({ stage: 'STAGE_1', outcomeStatus: 'NOT_ASSESSED', decision: null })],
      s1Human: [makeHd({ stage: 'STAGE_1', decision: 'INCLUDE' })],
      files: [{
        id: 'f-5', projectId: 'p1', recordId: 'rec-00000001', relativePath: 'e.pdf',
        fileName: 'e.pdf', fileSha256: 'sha5', sizeBytes: 100, pageCount: 3,
        matchedBy: 'MANUAL', createdAt: '2026-12-01T00:00:00Z', deletedAt: null,
      }],
      fileCheckDecisions: [{
        id: 'fcd-2', projectId: 'p1', fileId: 'f-5', action: 'REJECT', note: '', actor: 'HUMAN', createdAt: '2026-12-01T00:00:00Z',
      }],
    }));
    expect(humanOnlyS1.decisionActor).toBe('HUMAN_CONFIRMED');
  });
});
