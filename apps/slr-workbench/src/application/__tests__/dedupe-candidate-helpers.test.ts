import { describe, it, expect, beforeEach } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { resolveOverviewCandidatePairs } from '../use-cases/dedupe-candidate-helpers';
import type { CanonicalRecord, DedupeDecision } from '@/domain/identification/types';

describe('resolveOverviewCandidatePairs', () => {
  let container: AppContainer;
  const projectId = 'proj-test-dedupe-pairs';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:', isWorker: true });

    container.projects.insert({
      id: projectId,
      name: 'Test Project',
      description: 'Dedupe Pairs Test',
      createdAt: container.clock.nowIso(),
      updatedAt: container.clock.nowIso(),
    });

    const nowIso = container.clock.nowIso();
    const records: CanonicalRecord[] = [
      {
        id: 'rec-1',
        projectId,
        canonicalIntoId: null,
        title: 'Deep Learning for Automated Screening in Systematic Reviews',
        titleNorm: 'deep learning for automated screening in systematic reviews',
        abstract: 'Sample abstract 1',
        authors: 'Author One',
        year: 2024,
        doi: '10.1000/1',
        doiNorm: '10.1000/1',
        authorKeywords: 'DL, SLR',
        indexTerms: 'AI',
        venue: 'Review Journal',
        documentType: 'Article',
        dbRecordId: 'DB1',
        citationCount: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'rec-2',
        projectId,
        canonicalIntoId: null,
        title: 'Deep Learning for Automated Screening in Systematic Literature Reviews',
        titleNorm: 'deep learning for automated screening in systematic literature reviews',
        abstract: 'Sample abstract 2',
        authors: 'Author Two',
        year: 2024,
        doi: '10.1000/2',
        doiNorm: '10.1000/2',
        authorKeywords: 'DL, SLR',
        indexTerms: 'AI',
        venue: 'Review Journal',
        documentType: 'Article',
        dbRecordId: 'DB2',
        citationCount: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'rec-3',
        projectId,
        canonicalIntoId: null,
        title: 'Machine Learning for Evidence Synthesis',
        titleNorm: 'machine learning for evidence synthesis',
        abstract: 'Sample abstract 3',
        authors: 'Author Three',
        year: 2023,
        doi: '10.1000/3',
        doiNorm: '10.1000/3',
        authorKeywords: 'ML, SLR',
        indexTerms: 'AI',
        venue: 'Conference A',
        documentType: 'Article',
        dbRecordId: 'DB3',
        citationCount: 2,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];

    for (const r of records) {
      container.sqlite
        .prepare(
          'INSERT INTO records (id, project_id, canonical_into_id, title, title_norm, abstract, authors, year, doi, doi_norm, author_keywords, index_terms, venue, document_type, db_record_id, citation_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          r.id,
          r.projectId,
          r.canonicalIntoId,
          r.title,
          r.titleNorm,
          r.abstract,
          r.authors,
          r.year,
          r.doi,
          r.doiNorm,
          r.authorKeywords,
          r.indexTerms,
          r.venue,
          r.documentType,
          r.dbRecordId,
          r.citationCount,
          r.createdAt,
          r.updatedAt
        );
    }
  });

  it('resolves overview candidate pairs from cache and filters out decided pairs', () => {
    container.appSettings.set(
      `identification.dedupe_candidates.${projectId}`,
      {
        candidates: [
          { recordAId: 'rec-1', recordBId: 'rec-2', similarityScore: 0.88 },
          { recordAId: 'rec-1', recordBId: 'rec-3', similarityScore: 0.75 },
        ],
        scannedAt: container.clock.nowIso(),
        totalRecords: 3,
        threshold: 0.70,
      },
      container.clock.nowIso()
    );

    const records = container.identification.listRecords(projectId);
    const existingDecisions: DedupeDecision[] = [
      {
        id: 'dec-1',
        projectId,
        recordAId: 'rec-1',
        recordBId: 'rec-2',
        similarityScore: 0.88,
        action: 'KEEP_SEPARATE',
        actor: 'HUMAN',
        reason: 'Confirmed separate works',
        createdAt: container.clock.nowIso(),
      },
    ];

    const result = resolveOverviewCandidatePairs(
      container,
      projectId,
      records,
      existingDecisions
    );

    // rec-1 & rec-2 should be excluded because dec-1 decided it
    expect(result.some((c) => c.recordAId === 'rec-1' && c.recordBId === 'rec-2')).toBe(false);
    // rec-1 & rec-3 should remain
    expect(result.some((c) => c.recordAId === 'rec-1' && c.recordBId === 'rec-3')).toBe(true);
  });

  it('filters out pairs where either record was subsequently merged', () => {
    container.appSettings.set(
      `identification.dedupe_candidates.${projectId}`,
      {
        candidates: [
          { recordAId: 'rec-1', recordBId: 'rec-2', similarityScore: 0.88 },
        ],
        scannedAt: container.clock.nowIso(),
        totalRecords: 3,
        threshold: 0.70,
      },
      container.clock.nowIso()
    );

    // Merge rec-2 into rec-1
    const rec2 = container.identification.findRecordById(projectId, 'rec-2')!;
    container.identification.updateRecord(projectId, {
      ...rec2,
      canonicalIntoId: 'rec-1',
    });

    const records = container.identification.listRecords(projectId);
    const result = resolveOverviewCandidatePairs(
      container,
      projectId,
      records,
      []
    );

    expect(result).toHaveLength(0);
  });
});
