import { describe, it, expect, beforeEach } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { generateUlid } from '@/domain/shared/ulid';
import { processNextGeminiRequest } from '@/worker/request-processor';
import type { CanonicalRecord } from '@/domain/identification/types';

describe('Dedupe Worker Execution and Cache Resolution', () => {
  let container: AppContainer;
  const projectId = 'proj-test-dedupe-1';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:', isWorker: true });

    container.projects.insert({
      id: projectId,
      name: 'Test Project',
      description: 'Dedupe Worker Test',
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
        authors: 'Author One, Author Two',
        year: 2024,
        doi: null,
        doiNorm: null,
        authorKeywords: 'DL, Literature Reviews',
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
        title: 'A Completely Distinct Paper About Clinical Cancer Protocols',
        titleNorm: 'a completely distinct paper about clinical cancer protocols',
        abstract: 'Sample abstract 3',
        authors: 'Author Three',
        year: 2020,
        doi: '10.1000/3',
        doiNorm: '10.1000/3',
        authorKeywords: 'Cancer',
        indexTerms: 'Medicine',
        venue: 'Medical Journal',
        documentType: 'Article',
        dbRecordId: 'DB3',
        citationCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];

    const searchId = 'search-1';
    container.identification.insertSearch(projectId, {
      id: searchId,
      projectId,
      sourceDb: 'Scopus',
      searchArm: 'S1',
      prismaColumn: 'DATABASES',
      platformInterface: '',
      searchDate: nowIso,
      searchString: '',
      filters: '',
      hitsReported: 3,
      notes: '',
      createdAt: nowIso,
    });

    const batchId = 'batch-1';
    const batch = {
      id: batchId,
      projectId,
      searchId,
      format: 'SCOPUS_CSV' as const,
      fileName: 'records.csv',
      fileSha256: 'sha256-test',
      rowsInFile: 3,
      rowsInvalid: 0,
      rowsDupWithinFile: 0,
      rowsDupExisting: 0,
      rowsInserted: 3,
      automationRemovedCount: 0,
      automationRemovedReason: '',
      otherRemovedCount: 0,
      otherRemovedReason: '',
      isLegacy: false,
      notes: '',
      createdAt: nowIso,
    };

    const sourceRows = records.map((r, idx) => ({
      id: `row-${r.id}`,
      projectId,
      batchId,
      rowIndex: idx + 1,
      dbRecordId: r.dbRecordId,
      rawDoi: r.doi,
      rawTitle: r.title,
      rawYear: r.year ? String(r.year) : null,
      rawAuthors: r.authors,
      rawRowJson: '{}',
      createdAt: nowIso,
    }));

    const recordSources = records.map((r) => ({
      id: `rs-${r.id}`,
      projectId,
      batchId,
      sourceRowId: `row-${r.id}`,
      recordId: r.id,
      status: 'PRIMARY' as const,
      matchedBy: null,
      createdAt: nowIso,
    }));

    container.identification.saveBatchAtomic(projectId, {
      batch,
      sourceRows,
      newRecords: records,
      updatedRecords: [],
      recordSources,
    });
  });

  it('claims, processes, and completes IDENTIFICATION_DEDUPE_CHECK via worker', async () => {
    const req = container.geminiRequests.enqueueRequest({
      id: generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)),
      projectId,
      kind: 'IDENTIFICATION_DEDUPE_CHECK',
      payloadJson: JSON.stringify({ threshold: 0.70 }),
      createdAt: container.clock.nowIso(),
    });

    expect(req.status).toBe('QUEUED');

    const processed = await processNextGeminiRequest(container, 'worker-unit-test');
    expect(processed).not.toBeNull();
    expect(processed?.id).toBe(req.id);
    expect(processed?.status).toBe('DONE');

    const result = JSON.parse(processed?.resultJson || '{}') as {
      ok: boolean;
      candidatesCount: number;
      scannedRecordsCount: number;
    };
    expect(result.ok).toBe(true);
    expect(result.candidatesCount).toBeGreaterThanOrEqual(1);
    expect(result.scannedRecordsCount).toBe(3);

    // Verify persisted cache in appSettings
    const cached = container.appSettings.get<{
      candidates: Array<{ recordAId: string; recordBId: string; similarityScore: number }>;
    }>(`identification.dedupe_candidates.${projectId}`);
    expect(cached).toBeDefined();
    expect(cached?.candidates.length).toBeGreaterThanOrEqual(1);
    expect(cached?.candidates[0]?.recordAId).toBe('rec-1');
    expect(cached?.candidates[0]?.recordBId).toBe('rec-2');

    // Verify audit event
    const audits = container.auditEvents.listByProject(projectId);
    const scanAudit = audits.find((a) => a.eventType === 'DEDUPE_BATCH_SCAN_COMPLETED');
    expect(scanAudit).toBeDefined();
  });

  it('supports cancellation of IDENTIFICATION_DEDUPE_CHECK', async () => {
    const req = container.geminiRequests.enqueueRequest({
      id: generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)),
      projectId,
      kind: 'IDENTIFICATION_DEDUPE_CHECK',
      payloadJson: JSON.stringify({ threshold: 0.70 }),
      createdAt: container.clock.nowIso(),
    });

    const cancelled = container.geminiRequests.cancelRequest(req.id, container.clock.nowIso());
    expect(cancelled).toBe(true);
    expect(container.geminiRequests.isRequestCancelled(req.id)).toBe(true);

    const record = container.geminiRequests.getRequest(req.id);
    expect(record?.status).toBe('CANCELLED');
  });

  it('fails gracefully when projectId is missing', async () => {
    container.geminiRequests.enqueueRequest({
      id: generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)),
      projectId: null,
      kind: 'IDENTIFICATION_DEDUPE_CHECK',
      payloadJson: JSON.stringify({ threshold: 0.70 }),
      createdAt: container.clock.nowIso(),
    });

    const processed = await processNextGeminiRequest(container, 'worker-unit-test');
    expect(processed?.status).toBe('FAILED');
    expect(processed?.errorCode).toBe('MISSING_PROJECT');
  });

  it('automatically reclaims and completes IDENTIFICATION_DEDUPE_CHECK when rejected by stale worker', async () => {
    const req = container.geminiRequests.enqueueRequest({
      id: generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)),
      projectId,
      kind: 'IDENTIFICATION_DEDUPE_CHECK',
      payloadJson: JSON.stringify({ threshold: 0.70 }),
      createdAt: container.clock.nowIso(),
    });

    container.geminiRequests.failRequest(
      req.id,
      'UNKNOWN_REQUEST_KIND',
      'Worker cannot process unknown request kind: IDENTIFICATION_DEDUPE_CHECK',
      container.clock.nowIso()
    );

    const failed = container.geminiRequests.getRequest(req.id);
    expect(failed?.status).toBe('FAILED');
    expect(failed?.errorCode).toBe('UNKNOWN_REQUEST_KIND');

    const reclaimed = container.geminiRequests.reclaimFailedUnknownKindRequest(
      req.id,
      'test-fallback',
      container.clock.nowIso()
    );
    expect(reclaimed).not.toBeNull();
    expect(reclaimed?.status).toBe('RUNNING');
    expect(reclaimed?.errorCode).toBeNull();

    const { processDedupeCheckRequest } = await import('@/worker/dedupe-processor');
    await processDedupeCheckRequest(container, reclaimed!);

    const done = container.geminiRequests.getRequest(req.id);
    expect(done?.status).toBe('DONE');
    const result = JSON.parse(done?.resultJson || '{}') as { ok: boolean; candidatesCount: number };
    expect(result.ok).toBe(true);
    expect(result.candidatesCount).toBeGreaterThanOrEqual(1);
  });

  it('validates schema and enqueues check_duplicates via worker bridge', async () => {
    const { PostIdentificationSchema } = await import('@/api/identification-schemas');
    const { enqueueOrRunViaWorker } = await import('@/api/worker-request-bridge');

    const parsed = PostIdentificationSchema.safeParse({
      action: 'check_duplicates',
      threshold: 0.75,
      async: true,
    });
    expect(parsed.success).toBe(true);

    const response = await enqueueOrRunViaWorker(container, {
      projectId,
      kind: 'IDENTIFICATION_DEDUPE_CHECK',
      payload: { threshold: 0.75 },
      isAsync: true,
    });
    expect(response.status).toBe(202);
    const json = (await response.json()) as { accepted: boolean; requestId: string };
    expect(json.accepted).toBe(true);
    expect(json.requestId).toBeDefined();
  });
});
