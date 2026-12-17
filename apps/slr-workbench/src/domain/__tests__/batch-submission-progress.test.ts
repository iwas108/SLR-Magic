import { describe, expect, it } from 'vitest';
import {
  BATCH_PDF_UPLOAD_CONCURRENCY,
  MAX_BATCH_PDF_UPLOAD_CONCURRENCY,
  computeBatchSubmissionViewModel,
  formatBytesCompact,
  resolveBatchUploadConcurrency,
} from '../screening/batch-submission-progress';
import type { BatchSubmissionProgress } from '../screening/batch-types';

describe('batch-submission-progress domain helpers', () => {
  it('resolves bounded upload concurrency with defaults and clamping', () => {
    expect(resolveBatchUploadConcurrency()).toBe(BATCH_PDF_UPLOAD_CONCURRENCY);
    expect(resolveBatchUploadConcurrency(undefined)).toBe(BATCH_PDF_UPLOAD_CONCURRENCY);
    expect(resolveBatchUploadConcurrency(Number.NaN)).toBe(BATCH_PDF_UPLOAD_CONCURRENCY);
    expect(resolveBatchUploadConcurrency(0)).toBe(1);
    expect(resolveBatchUploadConcurrency(-3)).toBe(1);
    expect(resolveBatchUploadConcurrency(3.9)).toBe(3);
    expect(resolveBatchUploadConcurrency(99)).toBe(MAX_BATCH_PDF_UPLOAD_CONCURRENCY);
  });

  it('computes view model across all phases, ETA states, and edge cases', () => {
    const startIso = '2026-11-28T10:00:00.000Z';
    const startMs = Date.parse(startIso);

    const preparing: BatchSubmissionProgress = {
      phase: 'PREPARING',
      totalRecords: 0,
      processedRecords: 0,
      uploadedPdfCount: 0,
      reusedPdfCount: 0,
      skippedCount: 0,
      uploadedBytes: 0,
      totalBytes: 0,
      startedAt: startIso,
      updatedAt: startIso,
    };
    const vmZero = computeBatchSubmissionViewModel({ progress: preparing, nowMs: startMs });
    expect(vmZero.phaseLabel).toBe('Preparing batch requests…');
    expect(vmZero.isFinalizingPhase).toBe(false);
    expect(vmZero.percent).toBe(0);
    expect(vmZero.elapsedMs).toBe(0);
    expect(vmZero.recordsPerMinute).toBe(0);
    expect(vmZero.estimatedRemainingMs).toBe(0);

    const uploadingStart: BatchSubmissionProgress = {
      ...preparing,
      phase: 'UPLOADING_PDFS',
      totalRecords: 100,
      processedRecords: 0,
    };
    const vmBeforeFirst = computeBatchSubmissionViewModel({
      progress: uploadingStart,
      nowMs: startMs + 5_000,
    });
    expect(vmBeforeFirst.phaseLabel).toBe('Uploading PDFs to Gemini Files API…');
    expect(vmBeforeFirst.estimatedRemainingMs).toBeNull();
    expect(vmBeforeFirst.recordsPerMinute).toBe(0);

    const uploadingMid: BatchSubmissionProgress = {
      ...uploadingStart,
      processedRecords: 25,
      uploadedPdfCount: 24,
      skippedCount: 1,
    };
    const vmMid = computeBatchSubmissionViewModel({
      progress: uploadingMid,
      nowMs: startMs + 60_000,
    });
    expect(vmMid.percent).toBe(25);
    expect(vmMid.elapsedMs).toBe(60_000);
    expect(vmMid.recordsPerMinute).toBe(25);
    expect(vmMid.estimatedRemainingMs).toBe(180_000);

    const uploadingDone: BatchSubmissionProgress = {
      ...uploadingStart,
      processedRecords: 120,
    };
    const vmDone = computeBatchSubmissionViewModel({
      progress: uploadingDone,
      nowMs: startMs + 60_000,
    });
    expect(vmDone.processedRecords).toBe(100);
    expect(vmDone.percent).toBe(100);
    expect(vmDone.estimatedRemainingMs).toBe(0);

    const finalizingJsonl: BatchSubmissionProgress = {
      ...uploadingDone,
      phase: 'UPLOADING_JSONL',
      processedRecords: 100,
    };
    const vmJsonl = computeBatchSubmissionViewModel({
      progress: finalizingJsonl,
      nowMs: startMs + 70_000,
    });
    expect(vmJsonl.phaseLabel).toBe('Uploading batch JSONL manifest…');
    expect(vmJsonl.isFinalizingPhase).toBe(true);
    expect(vmJsonl.percent).toBe(100);
    expect(vmJsonl.estimatedRemainingMs).toBeNull();

    const creatingBatch: BatchSubmissionProgress = {
      ...finalizingJsonl,
      phase: 'CREATING_BATCH',
      startedAt: 'not-a-valid-date',
    };
    const vmCreating = computeBatchSubmissionViewModel({
      progress: creatingBatch,
      nowMs: startMs + 80_000,
    });
    expect(vmCreating.phaseLabel).toBe('Creating remote Gemini batch job…');
    expect(vmCreating.isFinalizingPhase).toBe(true);
    expect(vmCreating.elapsedMs).toBe(0);
    expect(vmCreating.estimatedRemainingMs).toBeNull();
  });

  it('formats byte counts compactly across B, KB, MB, GB, and invalid inputs', () => {
    expect(formatBytesCompact(Number.NaN)).toBe('0 B');
    expect(formatBytesCompact(-10)).toBe('0 B');
    expect(formatBytesCompact(0)).toBe('0 B');
    expect(formatBytesCompact(512)).toBe('512 B');
    expect(formatBytesCompact(2048)).toBe('2.0 KB');
    expect(formatBytesCompact(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatBytesCompact(2.5 * 1024 * 1024 * 1024)).toBe('2.50 GB');
  });
});
