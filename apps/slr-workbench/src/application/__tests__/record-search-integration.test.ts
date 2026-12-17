import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { listProjectRecords } from '../use-cases/dedupe-and-records-use-cases';
import { ScreeningReviewRepository } from '@/infra/repositories/screening-review-repository';
import { queryRunFeedItems } from '@/infra/repositories/screening-run-feed-queries';
import type { CanonicalRecord } from '@/domain/identification/types';

const NOW = '2026-01-01T00:00:00.000Z';

function makeRecord(
  id: string,
  projectId: string,
  title: string,
  authors: string,
  year: number,
  doi: string | null,
  venue: string,
  dbRecordId: string
): CanonicalRecord {
  return {
    id, projectId, canonicalIntoId: null, primaryStudyRecordId: null,
    title, titleNorm: title.toLowerCase().replace(/[^a-z0-9]+/g, ''),
    abstract: `Abstract for ${title}`, authors, year, doi,
    doiNorm: doi ? doi.toLowerCase() : null,
    authorKeywords: '', indexTerms: '', venue, documentType: 'Article',
    dbRecordId, citationCount: null, createdAt: NOW, updatedAt: NOW,
  };
}

function seedProjectRecordsAndRun(container: AppContainer, projectId: string, protocolVersionId: string, rec1Id: string, rec2Id: string): string {
  container.identification.insertSearch(projectId, {
    id: 'search-1', projectId, sourceDb: 'IEEE Xplore', searchArm: 'S1', prismaColumn: 'DATABASES',
    platformInterface: '', searchDate: '2026-01-01', searchString: 'digital twin', filters: '', hitsReported: 2, notes: '', createdAt: NOW,
  });
  const rec1 = makeRecord(rec1Id, projectId, 'Reliability-aware vibration measurement on edge microcontrollers', 'Smith, Jane', 2026, '10.1109/TII.2026.001', 'IEEE Transactions on Industrial Informatics', '2-s2.0-85123456');
  const rec2 = makeRecord(rec2Id, projectId, 'Greenhouse digital replica without DOI', 'Doe, Alice', 2025, null, 'Computers and Electronics in Agriculture', '2-s2.0-99999999');
  const recs = [rec1, rec2];

  container.identification.saveBatchAtomic(projectId, {
    batch: {
      id: 'batch-1', projectId, searchId: 'search-1', format: 'IEEE_CSV', fileName: 'ieee.csv',
      fileSha256: 'a'.repeat(64), rowsInFile: 2, rowsInvalid: 0, rowsDupWithinFile: 0, rowsDupExisting: 0,
      rowsInserted: 2, automationRemovedCount: 0, automationRemovedReason: '', otherRemovedCount: 0,
      otherRemovedReason: '', isLegacy: false, notes: '', createdAt: NOW,
    },
    sourceRows: recs.map((r, i) => ({
      id: `sr-row-${i + 1}`, projectId, batchId: 'batch-1', rowIndex: i + 1, dbRecordId: r.dbRecordId,
      rawDoi: r.doi, rawTitle: r.title, rawYear: String(r.year), rawAuthors: r.authors, rawRowJson: '{}', createdAt: NOW,
    })),
    newRecords: recs,
    updatedRecords: [],
    recordSources: recs.map((r, i) => ({
      id: `rsrc-${i + 1}`, projectId, batchId: 'batch-1', sourceRowId: `sr-row-${i + 1}`,
      recordId: r.id, status: 'PRIMARY' as const, matchedBy: null, createdAt: NOW,
    })),
  });

  const runId = 'run-search-1';
  container.screening.insertRunWithJobs(
    projectId,
    {
      id: runId, projectId, protocolVersionId, stage: 'STAGE_1', runKind: 'PRODUCTION', provider: 'GEMINI',
      modelId: 'test-model', thinkingLevel: 'LOW', temperature: 0, serviceTier: 'standard',
      maxOutputTokens: 1024, concurrency: 1, minDelayMs: 0, budgetCapUsd: 1, spentUsd: 0,
      status: 'COMPLETED', totalJobs: 2, completedJobs: 2, failedJobs: 0,
      promptSha256: 'p'.repeat(64), schemaSha256: 's'.repeat(64), modelDataSha256: null,
      pdfTokensPerPage: null, createdAt: NOW, startedAt: NOW, finishedAt: NOW,
    },
    recs.map((r, idx) => ({
      id: `job-${idx + 1}`, projectId, runId, recordId: r.id, status: 'SUCCEEDED' as const,
      attempts: 1, lastError: null, createdAt: NOW, updatedAt: NOW,
    }))
  );

  for (const [idx, rec] of recs.entries()) {
    const callId = `call-${idx + 1}`;
    const ts = `2026-01-01T00:00:0${idx + 1}.000Z`;
    container.screening.insertLlmCall(projectId, {
      id: callId, projectId, runId, jobId: `job-${idx + 1}`, recordId: rec.id, attemptNumber: 1,
      provider: 'GEMINI', modelId: 'test-model', thinkingLevel: 'LOW', status: 'completed',
      errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'standard',
      temperature: 0, maxOutputTokens: 1024, inputMethod: 'text_only', pdfSha256: null, fileUri: null,
      requestHash: `req-${idx + 1}`, rawResponseText: '{}', rawRequestJson: null,
      inputTokens: 100, outputTokens: 50, thinkingTokens: 0, cachedTokens: 0,
      usageJson: null, costUsd: 0, durationMs: 250, sdkVersion: null, createdAt: ts,
    });
    container.screening.insertStageResult(projectId, {
      id: `sr-res-${idx + 1}`, projectId, runId, recordId: rec.id, stage: 'STAGE_1', llmCallId: callId,
      outcomeStatus: 'ASSESSED', errorCode: null, decision: 'INCLUDE', primaryCode: null, allCodes: [],
      qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], payload: {},
      derived: { decision: 'INCLUDE', primaryCode: null, allCodes: [], needsHuman: false, needsHumanReasons: [], quoteChecks: [] },
      quoteChecks: [], createdAt: ts,
    });
  }
  return runId;
}

describe('record search integration across Records, Review Queue, Export, and Run Feed', () => {
  let container: AppContainer;
  let projectId: string;
  let protocolVersionId: string;
  let runId: string;

  const rec1Id = '01JABCD98765432101Q5B3H52';
  const rec2Id = '01KXYZ000000000009Z8Y7X6W';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    const projRes = createProject(container, { name: 'Search Integration Test' });
    if (!projRes.ok) throw new Error('Project creation failed');
    projectId = projRes.value.id;

    const protoRes = seedProtocolFromDocs(container, projectId);
    if (!protoRes.ok) throw new Error('Protocol seed failed');
    protocolVersionId = protoRes.value.id;
    freezeProtocol(container, projectId, protocolVersionId);

    runId = seedProjectRecordsAndRun(container, projectId, protocolVersionId, rec1Id, rec2Id);
  });

  afterEach(() => {
    container.close();
  });

  it('listProjectRecords finds records by ID formats, dbRecordId, DOI URL, empty DOI, and author+year', () => {
    const assertSingleMatch = (query: string, expectedId: string) => {
      const res = listProjectRecords(container, projectId, { status: 'CANONICAL', query });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.value.records.map((r) => r.id)).toEqual([expectedId]);
    };

    assertSingleMatch(rec1Id, rec1Id);
    assertSingleMatch('1Q5B3H52', rec1Id);
    assertSingleMatch('1q5b3h52', rec1Id);
    assertSingleMatch('#1Q5B3H52', rec1Id);
    assertSingleMatch('ID: 1Q5B3H52', rec1Id);
    assertSingleMatch('2-s2.0-85123456', rec1Id);
    assertSingleMatch('https://doi.org/10.1109/TII.2026.001', rec1Id);
    assertSingleMatch('Smith 2026', rec1Id);
    assertSingleMatch('doi:empty', rec2Id);
  });

  it('Review queue and stage decisions export search work across IDs, DOI, empty DOI, author+year, and hyphenated words', () => {
    const reviewRepo = new ScreeningReviewRepository(container.sqlite);

    const assertPageMatch = (query: string, expectedId: string) => {
      const page = reviewRepo.getReviewQueuePage(projectId, {
        stage: 'STAGE_1', protocolVersionId, filter: 'ALL_SCREENED', query, sort: 'TITLE', limit: 50,
      });
      expect(page.items.map((i) => i.record.id)).toEqual([expectedId]);

      const exportRows = reviewRepo.queryStageDecisionsExportBatch(projectId, 'STAGE_1', protocolVersionId, {
        filter: 'ALL_SCREENED', query, limit: 50,
      });
      expect(exportRows.map((r: Record<string, unknown>) => r.record_id)).toEqual([expectedId]);
    };

    assertPageMatch(rec1Id, rec1Id);
    assertPageMatch('1Q5B3H52', rec1Id);
    assertPageMatch('#1Q5B3H52', rec1Id);
    assertPageMatch('ID: 1Q5B3H52', rec1Id);
    assertPageMatch('CD987654', rec1Id);
    assertPageMatch('10.1109/tii', rec1Id);
    assertPageMatch('https://doi.org/10.1109/TII.2026.001', rec1Id);
    assertPageMatch('Smith 2026', rec1Id);
    assertPageMatch('reliability-aware', rec1Id);
    assertPageMatch('doi:empty', rec2Id);
  });

  it('queryRunFeedItems supports prefixed IDs and multi-word title+year search', () => {
    const byHashId = queryRunFeedItems(container.sqlite, projectId, runId, { query: '#1Q5B3H52' });
    expect(byHashId.map((i) => i.recordId)).toEqual([rec1Id]);

    const byPrefixId = queryRunFeedItems(container.sqlite, projectId, runId, { query: 'ID: 9Z8Y7X6W' });
    expect(byPrefixId.map((i) => i.recordId)).toEqual([rec2Id]);

    const byMultiWord = queryRunFeedItems(container.sqlite, projectId, runId, { query: 'vibration 2026' });
    expect(byMultiWord.map((i) => i.recordId)).toEqual([rec1Id]);
  });
});
