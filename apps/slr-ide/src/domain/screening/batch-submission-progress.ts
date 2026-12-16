import type { BatchSubmissionPhase, BatchSubmissionProgress } from './batch-types';

export const BATCH_PDF_UPLOAD_CONCURRENCY = 4;
export const MAX_BATCH_PDF_UPLOAD_CONCURRENCY = 8;

export interface BatchSubmissionViewModel {
  readonly phase: BatchSubmissionPhase;
  readonly phaseLabel: string;
  readonly isFinalizingPhase: boolean;
  readonly totalRecords: number;
  readonly processedRecords: number;
  readonly percent: number;
  readonly elapsedMs: number;
  readonly recordsPerMinute: number;
  readonly estimatedRemainingMs: number | null;
}

export function resolveBatchUploadConcurrency(requested?: number): number {
  if (requested === undefined || !Number.isFinite(requested)) {
    return BATCH_PDF_UPLOAD_CONCURRENCY;
  }
  return Math.max(1, Math.min(MAX_BATCH_PDF_UPLOAD_CONCURRENCY, Math.trunc(requested)));
}

function getPhaseLabel(phase: BatchSubmissionPhase): string {
  switch (phase) {
    case 'PREPARING':
      return 'Preparing batch requests…';
    case 'UPLOADING_PDFS':
      return 'Uploading PDFs to Gemini Files API…';
    case 'UPLOADING_JSONL':
      return 'Uploading batch JSONL manifest…';
    case 'CREATING_BATCH':
      return 'Creating remote Gemini batch job…';
  }
}

export function computeBatchSubmissionViewModel(params: {
  readonly progress: BatchSubmissionProgress;
  readonly nowMs: number;
}): BatchSubmissionViewModel {
  const { progress, nowMs } = params;
  const phase = progress.phase;
  const isFinalizingPhase = phase === 'UPLOADING_JSONL' || phase === 'CREATING_BATCH';
  const totalRecords = Math.max(0, progress.totalRecords);
  const processedRecords =
    totalRecords === 0
      ? Math.max(0, progress.processedRecords)
      : Math.max(0, Math.min(totalRecords, progress.processedRecords));

  let percent: number;
  if (isFinalizingPhase) {
    percent = 100;
  } else if (totalRecords === 0) {
    percent = 0;
  } else {
    percent = Math.min(100, Math.max(0, Number(((processedRecords / totalRecords) * 100).toFixed(1))));
  }

  const startedMs = Date.parse(progress.startedAt);
  const elapsedMs = Number.isNaN(startedMs) ? 0 : Math.max(0, nowMs - startedMs);
  const recordsPerMinute =
    processedRecords > 0 && elapsedMs > 0
      ? Number(((processedRecords / elapsedMs) * 60_000).toFixed(1))
      : 0;

  let estimatedRemainingMs: number | null;
  if (isFinalizingPhase) {
    estimatedRemainingMs = null;
  } else if (totalRecords === 0 || processedRecords >= totalRecords) {
    estimatedRemainingMs = 0;
  } else if (processedRecords === 0 || elapsedMs === 0) {
    estimatedRemainingMs = null;
  } else {
    estimatedRemainingMs = Math.round(
      (elapsedMs / processedRecords) * (totalRecords - processedRecords)
    );
  }

  return {
    phase,
    phaseLabel: getPhaseLabel(phase),
    isFinalizingPhase,
    totalRecords,
    processedRecords,
    percent,
    elapsedMs,
    recordsPerMinute,
    estimatedRemainingMs,
  };
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
