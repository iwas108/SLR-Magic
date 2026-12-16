import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createStageDecisionsExportStream } from '../use-cases/stage-decisions-export-use-cases';
import type {
  CanonicalRecord,
  ImportBatch,
  RecordSource,
  SearchEntry,
  SourceRow,
} from '@/domain/identification/types';
import type { Stage1DerivedResult, Stage1Payload } from '@/domain/screening/types';

describe('m4-6 export stream concurrency and keyset batching', () => {
  it('releases database lock between keyset batch pulls so concurrent queries succeed', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-test-m46-stream-'));
    const container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    const projectId = 'proj-stream-concurrency';
    container.projects.insert({
      id: projectId,
      name: 'Stream Concurrency Project',
      description: 'Verifying keyset batch streaming releases DB lock',
      createdAt: '2026-10-24T00:00:00.000Z',
      updatedAt: '2026-10-24T00:00:00.000Z',
    });

    const seed = seedProtocolFromDocs(container, projectId);
    if (!seed.ok) throw new Error('Protocol seed failed');
    const pvId = seed.value.id;

    const search: SearchEntry = {
      id: 'search-1', projectId, sourceDb: 'Scopus', searchArm: 'OTHER', prismaColumn: 'DATABASES',
      platformInterface: 'Web', searchDate: '2026-10-24', searchString: 'test', filters: '',
      hitsReported: 30, notes: '', createdAt: '2026-10-24T00:00:00.000Z',
    };
    container.identification.insertSearch(projectId, search);

    const batch: ImportBatch = {
      id: 'batch-1', projectId, searchId: 'search-1', format: 'SCOPUS_CSV', fileName: 'records.csv',
      fileSha256: 'sha-batch-str', rowsInFile: 30, rowsInvalid: 0, rowsDupWithinFile: 0, rowsDupExisting: 0,
      rowsInserted: 30, automationRemovedCount: 0, automationRemovedReason: '', otherRemovedCount: 0,
      otherRemovedReason: '', isLegacy: false, notes: '', createdAt: '2026-10-24T00:00:00.000Z',
    };

    const records: CanonicalRecord[] = Array.from({ length: 30 }, (_, i) => ({
      id: `rec-str-${String(i).padStart(3, '0')}`,
      projectId,
      title: `Stream Test Record ${i}`,
      titleNorm: `stream test record ${i}`,
      abstract: `Abstract content ${i}`,
      year: 2024,
      authors: `Author ${i}`,
      doi: `10.1000/str.${i}`,
      doiNorm: `10.1000/str.${i}`,
      venue: 'IEEE Trans',
      documentType: 'journal',
      authorKeywords: 'streaming',
      indexTerms: 'systems',
      canonicalIntoId: null,
      dbRecordId: null,
      citationCount: null,
      createdAt: '2026-10-24T00:00:00.000Z',
      updatedAt: '2026-10-24T00:00:00.000Z',
    }));

    const sourceRows: SourceRow[] = records.map((r, i) => ({
      id: `row-${i}`,
      projectId,
      batchId: batch.id,
      rowIndex: i + 1,
      dbRecordId: null,
      rawDoi: `10.1000/str.${i}`,
      rawTitle: r.title,
      rawYear: '2024',
      rawAuthors: 'Author Name',
      rawRowJson: '{}',
      createdAt: '2026-10-24T00:00:00.000Z',
    }));

    const recordSources: RecordSource[] = records.map((r, i) => ({
      id: `rs-str-${String(i).padStart(3, '0')}`,
      projectId,
      batchId: batch.id,
      sourceRowId: `row-${i}`,
      recordId: r.id,
      status: 'PRIMARY',
      matchedBy: null,
      createdAt: '2026-10-24T00:00:00.000Z',
    }));

    container.identification.saveBatchAtomic(projectId, {
      batch,
      sourceRows,
      newRecords: records,
      updatedRecords: [],
      recordSources,
    });

    const runId = 'run-stream-1';
    const jobs = Array.from({ length: 30 }, (_, i) => ({
      id: `job_rec-str-${String(i).padStart(3, '0')}`,
      projectId,
      runId,
      recordId: `rec-str-${String(i).padStart(3, '0')}`,
      stage: 'STAGE_1' as const,
      status: 'SUCCEEDED' as const,
      attempts: 1,
      lastError: null,
      createdAt: '2026-10-24T01:00:00.000Z',
      updatedAt: '2026-10-24T01:05:00.000Z',
    }));

    container.screening.insertRunWithJobs(
      projectId,
      {
        id: runId,
        projectId,
        protocolVersionId: pvId,
        stage: 'STAGE_1',
        runKind: 'PRODUCTION',
        provider: 'MOCK',
        modelId: 'mock-model',
        thinkingLevel: 'MINIMAL',
        temperature: null,
        serviceTier: null,
        maxOutputTokens: null,
        concurrency: 1,
        minDelayMs: 0,
        budgetCapUsd: 10,
        spentUsd: 1,
        status: 'COMPLETED',
        totalJobs: 30,
        completedJobs: 30,
        failedJobs: 0,
        promptSha256: 'p1',
        schemaSha256: 's1',
        modelDataSha256: null,
        pdfTokensPerPage: null,
        startedAt: null,
        finishedAt: null,
        createdAt: '2026-10-24T01:00:00.000Z',
      },
      jobs
    );

    const now = '2026-10-24T01:05:00.000Z';
    for (let i = 0; i < 30; i++) {
      const recId = `rec-str-${String(i).padStart(3, '0')}`;
      const callId = `call_${recId}`;
      container.screening.insertLlmCall(projectId, {
        id: callId,
        projectId,
        runId,
        jobId: `job_${recId}`,
        recordId: recId,
        provider: 'MOCK',
        attemptNumber: 1,
        modelId: 'mock-model',
        thinkingLevel: 'MINIMAL',
        status: 'completed',
        errorCode: null,
        errorMessage: null,
        interactionId: null,
        serviceTier: null,
        temperature: null,
        maxOutputTokens: null,
        inputMethod: 'text_only',
        pdfSha256: null,
        fileUri: null,
        requestHash: 'h',
        rawResponseText: '{}',
        rawRequestJson: '{}',
        inputTokens: 100,
        outputTokens: 50,
        thinkingTokens: 0,
        cachedTokens: 0,
        usageJson: '{}',
        costUsd: 0.001,
        warning: null,
        durationMs: 100,
        sdkVersion: null,
        createdAt: now,
      });

      const isInc = i % 2 === 0;
      const derived: Stage1DerivedResult = {
        decision: isInc ? 'INCLUDE' : 'EXCLUDE',
        primaryCode: isInc ? 'NONE' : 'EC-1',
        allCodes: isInc ? [] : ['EC-1'],
        needsHuman: false,
        needsHumanReasons: [],
        quoteChecks: [],
      };
      const payload: Stage1Payload = {
        criteria: {
          EC1: { reasoning: '', status: isInc ? 'NOT_VIOLATED' : 'VIOLATED', quote: '' },
          EC2: { reasoning: '', status: 'NOT_VIOLATED', quote: '' },
          EC3: { reasoning: '', status: 'NOT_VIOLATED', quote: '' },
        },
        twin_label: 'DT_SELF',
        abstract_missing: false,
        confidence: 'HIGH',
      };

      container.screening.insertStageResult(projectId, {
        id: `sr-${recId}`,
        projectId,
        stage: 'STAGE_1',
        runId,
        llmCallId: callId,
        recordId: recId,
        decision: isInc ? 'INCLUDE' : 'EXCLUDE',
        primaryCode: isInc ? null : 'EC-1',
        allCodes: isInc ? [] : ['EC-1'],
        derived,
        qaTotal: null,
        qaBand: null,
        needsHuman: false,
        needsHumanReasons: [],
        quoteChecks: [],
        payload,
        createdAt: now,
      });
    }

    // Request stream with a small batch size of 10 to test multiple keyset pulls
    const csvStream = createStageDecisionsExportStream(
      container,
      projectId,
      'STAGE_1',
      pvId,
      { batchSize: 10 }
    );
    const reader = csvStream.getReader();

    // Pull 1: Header + first 10 rows
    const firstRead = await reader.read();
    expect(firstRead.done).toBe(false);
    expect(firstRead.value).toBeDefined();

    // Concurrent DB operation while stream is paused between pulls
    // (In v1 or with long-lived .iterate(), this would throw 'database connection is busy')
    const countResult = container.dbHandle.sqlite
      .prepare('SELECT count(*) as cnt FROM records WHERE project_id = ?')
      .get(projectId) as { cnt: number };
    expect(countResult.cnt).toBe(30);

    // Pull 2: Next 10 rows
    const secondRead = await reader.read();
    expect(secondRead.done).toBe(false);
    expect(secondRead.value).toBeDefined();

    // Concurrent write while stream is active
    container.identification.insertRecordTag(projectId, {
      id: 'tag-stream-concurrent-1',
      projectId,
      recordId: 'rec-str-000',
      tag: 'concurrent-test',
      createdAt: '2026-10-24T02:00:00.000Z',
    });

    const tagCount = container.dbHandle.sqlite
      .prepare('SELECT count(*) as cnt FROM record_tags WHERE project_id = ?')
      .get(projectId) as { cnt: number };
    expect(tagCount.cnt).toBeGreaterThanOrEqual(1);

    // Pull remaining chunks
    const allChunks: Uint8Array[] = [firstRead.value!, secondRead.value!];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) allChunks.push(value);
    }

    const decoder = new TextDecoder('utf-8');
    const totalBytes = allChunks.reduce((sum, c) => sum + c.byteLength, 0);
    const merged = new Uint8Array(totalBytes);
    let off = 0;
    for (const c of allChunks) {
      merged.set(c, off);
      off += c.byteLength;
    }
    const fullCsv = decoder.decode(merged);
    const lines = fullCsv.trim().split('\n');
    expect(lines.length).toBe(31); // 1 header + 30 data rows
  });
});
