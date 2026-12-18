import { describe, expect, it } from 'vitest';
import {
  serializeRecordDossierJson,
  serializeRecordDossierMarkdown,
} from '../journey/dossier-export';
import { serializeJourneyProtocolDiffCsv } from '../journey/journey-export';
import type { JourneyProtocolDiffResult } from '../journey/protocol-diff';
import type { RecordJourneyDetailDto } from '../journey/types';
import { computeQaMaxTotalFromProtocol } from '../protocol/qa-rubric-policy';

function makeDetail(overrides: Partial<RecordJourneyDetailDto> = {}): RecordJourneyDetailDto {
  return {
    recordId: 'rec-10000001',
    shortId: '10000001',
    title: 'Clinical Trial on Edge Sensing',
    authors: 'Smith, J.; Doe, A.',
    year: 2025,
    venue: 'NEJM',
    doi: '10.1000/ct1',
    arm: 'DATABASES',
    canonicalIntoId: null,
    primaryStudyRecordId: null,
    isBenchmark: true,
    steps: [
      { stage: 'IN', status: 'PASSED', summary: 'PubMed' },
      { stage: 'S1', status: 'PASSED', summary: 'Included' },
      { stage: 'S3', status: 'PASSED', summary: 'QA: 4/5 (HIGH)' },
      { stage: 'S4', status: 'PASSED', summary: 'Coded' },
    ],
    stage0Sources: [
      {
        sourceRowId: 'sr-1', batchFileName: 'pubmed.ris', batchFileSha256: 'abcdef1234567890',
        sourceDb: 'PubMed', searchArm: 'S1', prismaColumn: 'DATABASES', searchDate: '2026-01-01',
        rowIndex: 1, rawTitle: 'Clinical Trial', rawDoi: '10.1000/ct1', status: 'PRIMARY', matchedBy: null,
      },
    ],
    snowballLinks: [{ id: 'sl-in', direction: 'BACKWARD', seedRecordId: 'seed-0', iterationId: 'it-1', createdAt: '2026-01-02' }],
    snowballDescendants: [{ id: 'sl-out', direction: 'FORWARD', foundRecordId: 'rec-desc', foundShortId: 'rec-desc', foundTitle: 'Follow-up Study', iterationId: 'it-2', createdAt: '2026-01-03' }],
    dedupe: { canonicalTargetId: null, mergedChildren: [], companionRecords: [], decisions: [] },
    stage1: {
      effectiveDecision: 'INCLUDE', actor: 'HUMAN_CONFIRMED', outcomeStatus: 'ASSESSED', primaryReason: null, needsHuman: false,
      aiRun: { runId: 'run-1', protocolSemver: '1.0.0', modelId: 'm1', thinkingLevel: 'LOW', promptSha256: 'p1', createdAt: '2026-01-02' },
      criteria: [{ code: 'IC-1', status: 'MET', reasoning: 'Empirical RCT', quotes: [{ text: 'Randomized 120 patients', page: 2, matchStatus: 'EXACT' }] }],
      humanDecision: { decision: 'INCLUDE', primaryReason: null, rationale: 'Confirmed', createdAt: '2026-01-02' },
      v1Reference: null,
    },
    retrieval: {
      effectiveStatus: 'RETRIEVED', notRetrievedReason: null,
      files: [{ id: 'f1', fileName: 'paper.pdf', fileSha256: '1234567890abcdef', sizeBytes: 1000, pageCount: 10, matchedBy: 'DOI', latestCheckStatus: 'PASS', latestDecision: null, latestDecisionNote: null }],
      derivatives: [], events: [],
    },
    stage2: null,
    stage3: {
      status: 'ASSESSED', primaryStudyRecordId: null, qaTotal: 4, qaMaxTotal: 5, qaBand: 'HIGH', actor: 'HUMAN_CONFIRMED',
      items: [{ code: 'ROB-1', score: '2', reasoning: 'Low bias', quote: 'Double blind allocation', page: 3 }],
      humanRationale: 'Strong trial',
    },
    stage4: {
      status: 'CODED', primaryStudyRecordId: null, coderType: 'HUMAN', codebookVersion: '1.0', codebookSha256: 'sha',
      rCount: null, mCount: null, nCount: null, rmnDimensions: null, validationFlags: [], supersessionCount: 0,
      humanNote: 'Verified',
      extractedFields: [{ key: 'sample_size', label: 'Sample size', value: '120 patients', quotes: [{ id: 'E1', text: 'N=120 enrolled', page: 1, matchStatus: 'EXACT' }] }],
    },
    hitlProvenance: [{ id: 'h1', stage: 2, track: 'TRACK_A_BLIND', reviewerId: 'rev-1', decision: 'INCLUDE', provenanceBadge: 'HUMAN_VERIFIED', rationale: 'Agreed', signedAt: '2026-01-04T00:00:00Z' }],
    auditEvents: [{ id: 'ev1', eventType: 'CODING_SAVED', createdAt: '2026-01-05T00:00:00Z', summary: 'CODING_SAVED', payload: { field: 'sample_size' } }],
    ...overrides,
  };
}

describe('Stage 12 Record Journey domain helpers', () => {
  it('computes dynamic QA max total from Stage 3 schema or prompt rubric', () => {
    expect(computeQaMaxTotalFromProtocol(null, null)).toBeNull();
    expect(computeQaMaxTotalFromProtocol('No rubric here', {})).toBeNull();
    expect(computeQaMaxTotalFromProtocol('**ROB-1 Aim.** 0-1\n\n**ROB-2 Bias.** 0-1')).toBe(2);
    expect(computeQaMaxTotalFromProtocol(null, { properties: { items: { properties: { A: { properties: { score: { maximum: 0 } } } } } } })).toBeNull();

    const schemaMax = computeQaMaxTotalFromProtocol(null, {
      properties: {
        items: {
          properties: {
            A: { properties: { score: { enum: [0, '1', 2] } } },
            B: { properties: { score: { maximum: 3 } } },
            C: { properties: { score: { type: 'number' } } },
          },
        },
      },
    });
    expect(schemaMax).toBe(6);
  });

  it('serializes JSON & Markdown dossiers and redacts D38-withheld coding fields', () => {
    const md = serializeRecordDossierMarkdown(makeDetail());
    expect(md).toContain('# Record Provenance Dossier: Clinical Trial on Edge Sensing');
    expect(md).toContain('HIGH (4/5)');
    expect(md).toContain('**Sample size** (`sample_size`): 120 patients');
    expect(md).toContain('Snowball descendant (FORWARD): `rec-desc`');
    expect(md).toContain('HITL Provenance Signatures');
    expect(md).toContain('CODING_SAVED');

    const lockedDetail = makeDetail({
      stage0Sources: [],
      snowballLinks: [],
      snowballDescendants: [],
      dedupe: {
        canonicalTargetId: 'canon-1',
        mergedChildren: [{ id: 'm1', shortId: 'm1', title: 'Dup' }],
        companionRecords: [{ id: 'c1', shortId: 'c1', title: 'Comp' }],
        decisions: [],
      },
      stage1: null,
      stage3: null,
      stage4: {
        status: 'WITHHELD_D38', primaryStudyRecordId: null, coderType: null, codebookVersion: null, codebookSha256: null,
        rCount: 3, mCount: 1, nCount: 0, rmnDimensions: { LATENCY: 'R' }, validationFlags: ['secret'], supersessionCount: 1,
        humanNote: 'secret note',
        extractedFields: [{ key: 'secret_key', label: 'Secret', value: 'Hidden', quotes: [] }],
      },
      hitlProvenance: [],
      auditEvents: [{ id: 'ev1', eventType: 'CODING_SAVED', createdAt: '2026-01-05T00:00:00Z', summary: 'CODING_SAVED', payload: { secret: true } }],
    });
    const safeJson = JSON.parse(serializeRecordDossierJson(lockedDetail)) as RecordJourneyDetailDto;
    expect(safeJson.stage4.rCount).toBeNull();
    expect(safeJson.stage4.extractedFields).toBeUndefined();
    expect(safeJson.auditEvents[0]?.payload).toBeNull();
    const lockedMd = serializeRecordDossierMarkdown(lockedDetail);
    expect(lockedMd).toContain('Independent Core Blind Lock (D38)');
    expect(lockedMd).not.toContain('secret note');
    expect(lockedMd).not.toContain('Secret');

    const edgeMd = serializeRecordDossierMarkdown(makeDetail({
      stage4: {
        status: 'CODED', primaryStudyRecordId: null, coderType: 'AI', codebookVersion: '2.0', codebookSha256: null,
        rCount: 2, mCount: 1, nCount: 4, rmnDimensions: { LATENCY: 'R' }, validationFlags: [], supersessionCount: 0,
      },
    }));
    expect(edgeMd).toContain('**R/M/N Summary:** R:2 M:1 N:4');

    const naMd = serializeRecordDossierMarkdown(makeDetail({
      authors: '', year: null, venue: '', doi: null, isBenchmark: false,
      snowballDescendants: undefined,
      retrieval: {
        effectiveStatus: 'NOT_RETRIEVED', notRetrievedReason: 'PAYWALL',
        files: [{ id: 'f2', fileName: 'x.pdf', fileSha256: '1234567890abcdef', sizeBytes: 1, pageCount: null, matchedBy: 'DOI', latestCheckStatus: null, latestDecision: null, latestDecisionNote: null }],
        derivatives: [], events: [],
      },
      stage1: {
        effectiveDecision: 'INCLUDE', actor: 'AI_ONLY', outcomeStatus: 'ASSESSED', primaryReason: null, needsHuman: false,
        aiRun: null, criteria: [{ code: 'IC-1', status: 'MET', reasoning: '', quotes: [{ text: '', page: null, matchStatus: 'UNVERIFIED' }, { text: 'Q', page: null, matchStatus: 'EXACT' }] }],
        humanDecision: { decision: 'INCLUDE', primaryReason: null, rationale: null, createdAt: '2026-01-01' }, v1Reference: null,
      },
      stage3: { status: 'ASSESSED', primaryStudyRecordId: null, qaTotal: null, qaMaxTotal: null, qaBand: null, actor: 'AI_ONLY', items: [{ code: 'Q1', score: '1', reasoning: '', quote: null, page: null }], humanRationale: null },
      stage4: {
        status: 'NA', primaryStudyRecordId: null, coderType: null, codebookVersion: null, codebookSha256: null,
        rCount: null, mCount: null, nCount: null, rmnDimensions: null, validationFlags: [], supersessionCount: 0,
      },
    }));
    expect(naMd).toContain('Status: NA');
    expect(naMd).toContain('PAYWALL');

    const minimalCodedMd = serializeRecordDossierMarkdown(makeDetail({
      stage3: { status: 'ASSESSED', primaryStudyRecordId: null, qaTotal: 2, qaMaxTotal: null, qaBand: 'LOW', actor: 'AI_ONLY', items: [{ code: 'Q1', score: '2', reasoning: '', quote: 'Evidence', page: null }], humanRationale: null },
      stage4: {
        status: 'CODED', primaryStudyRecordId: null, coderType: null, codebookVersion: null, codebookSha256: null,
        rCount: null, mCount: null, nCount: null, rmnDimensions: null, validationFlags: [], supersessionCount: 0,
        humanNote: null, extractedFields: [{ key: 'k', label: 'L', value: 'V', quotes: [{ id: 'E1', text: 'Q', page: null, matchStatus: 'EXACT' }] }],
      },
    }));
    expect(minimalCodedMd).toContain('Coder:** Unknown');
  });

  it('serializes JourneyProtocolDiffResult to RFC 4180 CSV', () => {
    const diff: JourneyProtocolDiffResult = {
      baseProtocolLabel: 'v1.0.0',
      compareProtocolLabel: 'v1.1.0',
      summary: { totalCompared: 2, totalChanged: 2, unchangedCount: 0, newlyIncluded: 1, newlyExcluded: 1, actorChanged: 0, qaChanged: 0, codingChanged: 0 },
      changedRows: [
        {
          recordId: 'r1', shortId: 'R1', title: 'Study "A"', arm: 'DATABASES', shifts: ['INCLUSION_FLIP', 'REASON_CHANGE'],
          baseTerminalBucket: 'total_included', compareTerminalBucket: 'db_excluded_s2',
          baseTerminalLabel: 'Included', compareTerminalLabel: 'Excluded',
          baseReason: null, compareReason: 'EC-2', baseActor: 'AI_ONLY', compareActor: 'AI_ONLY',
          baseQaBand: 'HIGH', compareQaBand: null, baseCodingStatus: 'CODED', compareCodingStatus: 'NA',
        },
        {
          recordId: 'r2', shortId: 'R2', title: 'Study B', arm: 'OTHER_METHODS', shifts: ['BUCKET_CHANGE'],
          baseTerminalBucket: null, compareTerminalBucket: null,
          baseTerminalLabel: 'Not in snapshot', compareTerminalLabel: 'Included',
          baseReason: 'EC-1', compareReason: null, baseActor: null, compareActor: null,
          baseQaBand: null, compareQaBand: 'LOW', baseCodingStatus: null, compareCodingStatus: null,
        },
      ],
    };
    const csv = serializeJourneyProtocolDiffCsv(diff);
    expect(csv).toContain('record_id,short_id,title,arm,shifts');
    expect(csv).toContain('"Study ""A"""');
    expect(csv).toContain('INCLUSION_FLIP | REASON_CHANGE');
  });
});
