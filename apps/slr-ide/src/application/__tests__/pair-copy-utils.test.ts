import { describe, it, expect } from 'vitest';
import type { DuplicateCandidateUiDto } from '@/ui/types';
import {
  generatePairJson,
  generatePairTextSummary,
  generatePairTsv,
} from '@/ui/screens/identification/pair-copy-utils';

describe('Pair Copy Utilities', () => {
  const dummyCandidate: DuplicateCandidateUiDto = {
    recordA: {
      id: 'REC-001',
      projectId: 'proj-1',
      canonicalIntoId: null,
      title: 'Machine Learning in Systematic Literature Reviews',
      titleNorm: 'machine learning in systematic literature reviews',
      abstract: 'Abstract for record A with newline\nand tab\tchars.',
      authors: 'Smith, J.; Doe, A.',
      year: 2023,
      doi: '10.1000/182',
      doiNorm: '10.1000/182',
      authorKeywords: 'ML, SLR',
      indexTerms: 'AI',
      venue: 'Journal of Systems',
      documentType: 'Journal Article',
      dbRecordId: 'SCOPUS-1',
      citationCount: 15,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    },
    recordB: {
      id: 'REC-002',
      projectId: 'proj-1',
      canonicalIntoId: null,
      title: 'Machine Learning in Systematic Reviews',
      titleNorm: 'machine learning in systematic reviews',
      abstract: 'Abstract for record B.',
      authors: 'Smith, John; Doe, Alex',
      year: 2023,
      doi: null,
      doiNorm: null,
      authorKeywords: 'Literature review',
      indexTerms: 'AI',
      venue: 'Systems Journal',
      documentType: 'Conference Paper',
      dbRecordId: 'IEEE-2',
      citationCount: 12,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    },
    provenanceA: {
      recordId: 'REC-001',
      foundInDbs: ['Scopus'],
      searchArms: ['S1'],
      firstPrimaryPrismaColumn: 'DATABASES',
      sourcesCount: 1,
    },
    provenanceB: {
      recordId: 'REC-002',
      foundInDbs: ['IEEE Xplore'],
      searchArms: ['S2'],
      firstPrimaryPrismaColumn: 'DATABASES',
      sourcesCount: 1,
    },
    similarityScore: 0.88,
    latestDecision: null,
  };

  it('generates a clean human-readable text summary', () => {
    const text = generatePairTextSummary(dummyCandidate);
    expect(text).toContain('=== CANDIDATE DUPLICATE PAIR (Similarity: 88%) ===');
    expect(text).toContain('--- RECORD A (Target / Retained) ---');
    expect(text).toContain('ID: REC-001');
    expect(text).toContain('Title: Machine Learning in Systematic Literature Reviews');
    expect(text).toContain('Databases: Scopus');
    expect(text).toContain('--- RECORD B (Candidate Duplicate) ---');
    expect(text).toContain('ID: REC-002');
    expect(text).toContain('Title: Machine Learning in Systematic Reviews');
    expect(text).toContain('Databases: IEEE Xplore');
  });

  it('generates a TSV formatted string ready for Excel/Sheets paste', () => {
    const tsv = generatePairTsv(dummyCandidate);
    const lines = tsv.split('\n');
    expect(lines[0]).toBe('Field\tRecord A\tRecord B');
    expect(tsv).toContain('Similarity Score\t88%\t88%');
    expect(tsv).toContain('Record ID\tREC-001\tREC-002');
    expect(tsv).toContain('Databases\tScopus\tIEEE Xplore');
    // Verify that newline characters within cells were replaced with spaces
    expect(tsv).not.toContain('with newline\nand tab');
  });

  it('generates a structured JSON object', () => {
    const jsonStr = generatePairJson(dummyCandidate);
    const parsed = JSON.parse(jsonStr) as {
      similarityScore: number;
      recordA: { id: string; title: string };
      recordB: { id: string; title: string };
    };
    expect(parsed.similarityScore).toBe(0.88);
    expect(parsed.recordA.id).toBe('REC-001');
    expect(parsed.recordB.id).toBe('REC-002');
  });
});
