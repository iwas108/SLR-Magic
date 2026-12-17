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
});
