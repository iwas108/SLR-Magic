import { describe, expect, it } from 'vitest';
import type { HumanDecision } from '@slr-magic/contracts';
import type { CodingRecordEntity } from '@/domain/coding/types';
import type { CanonicalRecord } from '@/domain/identification/types';
import type { Codebook } from '@/domain/protocol/codebook-types';
import {
  mergeHitlDecisions,
  parseAuthorList,
  toPortableRecords,
} from '../codebook-metrics-portable';

const SAMPLE_CODEBOOK: Codebook = {
  codebook_id: 'cb_1',
  version: '1.0.0',
  unit_of_analysis: 'paper',
  global_rules: [],
  fields: [
    {
      id: 'study_design',
      rq: 'RQ1',
      section: 'Methods',
      question: 'Study design',
      type: 'single_choice',
      codes: [{ code: 'RCT', label: 'Randomized Controlled Trial', definition: 'Randomized trial' }],
    },
  ],
};

function makeRecord(overrides: Partial<CanonicalRecord> = {}): CanonicalRecord {
  return {
    id: 'rec-1',
    projectId: 'proj-1',
    canonicalIntoId: null,
    title: 'Flash Glucose Monitoring in T2D',
    titleNorm: 'flashglucosemonitoringint2d',
    abstract: 'Abstract text',
    authors: 'Haak, Thomas; Beck, Roy',
    year: 2017,
    doi: '10.1007/s13300-016-0223-6',
    doiNorm: '10.1007/s13300-016-0223-6',
    authorKeywords: '',
    indexTerms: '',
    venue: 'Diabetes Therapy',
    documentType: 'JOUR',
    dbRecordId: null,
    citationCount: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeCodingRecord(recordId: string): CodingRecordEntity {
  return {
    id: 'coding-1',
    projectId: 'proj-1',
    recordId,
    runId: null,
    coderType: 'HUMAN',
    coderId: 'reviewer-1',
    studyStatus: 'VERIFIED',
    status: 'VERIFIED',
    payload: {
      fields: {
        study_design: { codes: ['RCT'] },
      },
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as unknown as CodingRecordEntity;
}

describe('codebook-metrics-portable', () => {
  it('parses semicolon-separated author strings and single names cleanly', () => {
    expect(parseAuthorList('Haak, Thomas; Beck, Roy; ')).toEqual(['Haak, Thomas', 'Beck, Roy']);
    expect(parseAuthorList('Aleppo, Grazia')).toEqual(['Aleppo, Grazia']);
    expect(parseAuthorList('   ')).toEqual([]);
    expect(parseAuthorList(null)).toEqual([]);
  });

  it('populates year, title, authors, venue, and canonicalDoi from recordById in toPortableRecords', () => {
    const recordById = new Map<string, CanonicalRecord>([['rec-1', makeRecord()]]);
    const result = toPortableRecords(
      [makeCodingRecord('rec-1'), makeCodingRecord('rec-missing')],
      SAMPLE_CODEBOOK,
      recordById,
    );

    expect(result[0]).toMatchObject({
      id: 'rec-1',
      title: 'Flash Glucose Monitoring in T2D',
      canonicalDoi: '10.1007/s13300-016-0223-6',
      authors: ['Haak, Thomas', 'Beck, Roy'],
      year: 2017,
      venue: 'Diabetes Therapy',
      provenanceBadge: 'HUMAN_VERIFIED',
      extracted: { study_design: ['Randomized Controlled Trial'] },
    });

    expect(result[1]).toMatchObject({
      id: 'rec-missing',
      title: 'rec-missing',
      canonicalDoi: null,
      authors: [],
      year: null,
      venue: null,
    });
  });

  it('populates bibliographic metadata in mergeHitlDecisions for new INCLUDE decisions', () => {
    const recordById = new Map<string, CanonicalRecord>([
      ['rec-2', makeRecord({ id: 'rec-2', title: 'MOBILE Extension', year: 2021, venue: 'Diabetes Care' })],
    ]);
    const decisions: HumanDecision[] = [
      {
        id: 'dec-1',
        projectId: 'proj-1',
        protocolVersionId: 'pv-1',
        paperId: 'rec-2',
        stage: 4,
        decision: 'INCLUDE',
        provenanceBadge: 'HUMAN_SUPERVISED_UNANIMOUS',
        decidedBy: 'human-1',
        decidedAt: '2026-01-01T00:00:00.000Z',
        extracted: { study_design: ['Cohort'] },
      } as unknown as HumanDecision,
    ];

    const merged = mergeHitlDecisions([], decisions, recordById);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({
      id: 'rec-2',
      title: 'MOBILE Extension',
      year: 2021,
      venue: 'Diabetes Care',
      provenanceBadge: 'HUMAN_SUPERVISED_UNANIMOUS',
    });
  });

  it('preserves false/0, excludes NR, extracts verifiedQuotes, propagates qaByRecordId, and upgrades existing records in mergeHitlDecisions', () => {
    const recordById = new Map<string, CanonicalRecord>([
      ['rec-3', makeRecord({ id: 'rec-3', title: 'Boolean & Zero Study', year: 2024 })],
    ]);
    const codebook: Codebook = {
      codebook_id: 'cb-2',
      version: '1.0.0',
      unit_of_analysis: 'study',
      global_rules: [],
      fields: [
        { id: 'is_open', rq: 'RQ1', section: 'S1', question: 'Open source?', type: 'boolean' },
        { id: 'latency_ms', rq: 'RQ1', section: 'S1', question: 'Latency?', type: 'measurement' },
        { id: 'hardware', rq: 'RQ1', section: 'S1', question: 'Hardware?', type: 'single_choice', codes: [{ code: 'ESP32', label: 'ESP32', definition: 'ESP32' }] },
      ],
    };
    const coding: CodingRecordEntity[] = [
      {
        id: 'cr-3',
        projectId: 'proj-1',
        recordId: 'rec-3',
        protocolVersionId: 'pv-1',
        codebookVersion: '1.0.0',
        coderType: 'AI',
        codingRole: 'FULL_REVIEW',
        status: 'VALID',
        studyStatus: 'DRAFT',
        payload: {
          evidence: [{ id: 'ev1', quote: 'Zero latency overhead', location: 'p.2', page: 2, quote_verified: 'EXACT' }],
          fields: {
            is_open: { status: 'CODED', value: false, evidence_ids: ['ev1'] },
            latency_ms: { status: 'CODED', value: 0, unit: 'ms', evidence_ids: [] },
            hardware: { status: 'NR', codes: ['NR'], evidence_ids: [] },
          },
        },
        derived: {},
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      } as unknown as CodingRecordEntity,
    ];
    const qaMap = new Map([['rec-3', { Q1: 2, Q2: 1 }]]);
    const portable = toPortableRecords(coding, codebook, recordById, qaMap);
    expect(portable[0]?.extracted.is_open).toBe(false);
    expect(portable[0]?.extracted.latency_ms).toBe('0 ms');
    expect(portable[0]?.extracted.hardware).toBeUndefined();
    expect(portable[0]?.quality).toEqual({ Q1: 2, Q2: 1 });
    expect(portable[0]?.verifiedQuotes).toEqual([
      { fieldKey: 'is_open', pageNumber: 2, quoteText: 'Zero latency overhead', verified: true },
    ]);

    const upgraded = mergeHitlDecisions(
      portable,
      [
        {
          id: 'dec-3',
          projectId: 'proj-1',
          protocolVersionId: 'pv-1',
          paperId: 'rec-3',
          stage: 4,
          decision: 'INCLUDE',
          provenanceBadge: 'HUMAN_SUPERVISED_UNANIMOUS',
          quality: { Q2: 2 },
          verifiedQuotes: [],
          rationale: 'Verified by consensus',
          signedAt: '2026-01-02T00:00:00.000Z',
        } as unknown as HumanDecision,
      ],
      recordById,
    );
    expect(upgraded).toHaveLength(1);
    expect(upgraded[0]?.provenanceBadge).toBe('HUMAN_SUPERVISED_UNANIMOUS');
    expect(upgraded[0]?.quality).toEqual({ Q1: 2, Q2: 2 });
    expect(upgraded[0]?.extracted.is_open).toBe(false);
  });
});
