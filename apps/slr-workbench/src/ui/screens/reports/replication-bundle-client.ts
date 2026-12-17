import type { BundleOperationKind, BundleProgressSnapshot } from '@/domain/reporting/bundle-progress';
import type { ReplicationManifest } from '@/domain/reporting/types';

export interface ReplicationBundleUiProgress extends BundleProgressSnapshot {
  readonly elapsedMs: number;
  readonly bytesReceived: number;
}

export interface ReplicationBundleCompletedSummary {
  readonly kind: BundleOperationKind;
  readonly fileName: string;
  readonly fileCount: number;
  readonly sizeBytes: number;
  readonly durationMs: number;
}

export interface ProgressPollPayload {
  readonly progress?: BundleProgressSnapshot | null;
  readonly manifest?: ReplicationManifest | null;
}

export function generateBundleJobId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '');
  }
  return `job_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function extractFileNameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const match = header.match(/filename="?([^";]+)"?/i);
  return match?.[1]?.trim() || fallback;
}

export async function fetchBundleProgressOnce(
  projectId: string,
  jobId: string,
  signal?: AbortSignal
): Promise<ProgressPollPayload | null> {
  try {
    const res = await fetch(
      `/api/projects/${projectId}/reports/bundle/progress?jobId=${encodeURIComponent(jobId)}`,
      { cache: 'no-store', signal }
    );
    if (!res.ok) return null;
    return (await res.json()) as ProgressPollPayload;
  } catch {
    return null;
  }
}

export async function readZipResponseBlob(
  res: Response,
  onBytes: (totalBytes: number) => void
): Promise<{ readonly blob: Blob; readonly totalBytes: number }> {
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    onBytes(buf.byteLength);
    return { blob: new Blob([buf], { type: 'application/zip' }), totalBytes: buf.byteLength };
  }
  const reader = res.body.getReader();
  const chunks: BlobPart[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(value.slice());
      totalBytes += value.byteLength;
      onBytes(totalBytes);
    }
  }
  return { blob: new Blob(chunks, { type: 'application/zip' }), totalBytes };
}
