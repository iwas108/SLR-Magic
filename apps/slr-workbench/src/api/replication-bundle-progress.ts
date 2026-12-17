import { z } from 'zod';
import {
  getBundleProgressSteps,
  isBundleProgressActive,
  type BundleOperationKind,
  type BundleProgressEvent,
  type BundleProgressSnapshot,
} from '@/domain/reporting/bundle-progress';
import type { ReplicationManifest } from '@/domain/reporting/types';

export const bundleJobIdSchema = z
  .string()
  .min(8)
  .max(64)
  .regex(/^[a-zA-Z0-9_-]+$/);

export interface BundleProgressRecord {
  snapshot: BundleProgressSnapshot;
  manifest: ReplicationManifest | null;
}

const MAX_ENTRIES = 50;
const TTL_MS = 10 * 60 * 1000;
const ACTIVE_TTL_MS = 60 * 60 * 1000;

const globalStore = globalThis as unknown as {
  __slrReplicationBundleProgress?: Map<string, BundleProgressRecord>;
};

function getStore(): Map<string, BundleProgressRecord> {
  if (!globalStore.__slrReplicationBundleProgress) {
    globalStore.__slrReplicationBundleProgress = new Map();
  }
  return globalStore.__slrReplicationBundleProgress;
}

function pruneStore(store: Map<string, BundleProgressRecord>, nowMs: number): void {
  for (const [key, rec] of store.entries()) {
    const ttl = isBundleProgressActive(rec.snapshot.phase) ? ACTIVE_TTL_MS : TTL_MS;
    if (nowMs - rec.snapshot.updatedAtMs > ttl) {
      store.delete(key);
    }
  }
  while (store.size > MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (typeof oldestKey !== 'string') break;
    store.delete(oldestKey);
  }
}

export function initBundleProgress(params: {
  readonly jobId: string;
  readonly projectId: string;
  readonly kind: BundleOperationKind;
  readonly nowMs?: number;
}): void {
  const nowMs = params.nowMs ?? Date.now();
  const steps = getBundleProgressSteps(params.kind);
  const store = getStore();
  store.set(params.jobId, {
    snapshot: {
      jobId: params.jobId,
      projectId: params.projectId,
      kind: params.kind,
      phase: 'STARTING',
      stepIndex: 0,
      totalSteps: steps.length,
      percent: 0,
      stepLabel:
        params.kind === 'zip'
          ? 'Starting replication bundle build...'
          : 'Starting manifest compilation...',
      currentFile: null,
      detail: null,
      filesCompleted: 0,
      bytesCompressed: 0,
      error: null,
      startedAtMs: nowMs,
      updatedAtMs: nowMs,
    },
    manifest: null,
  });
  pruneStore(store, nowMs);
}

export function applyBundleProgressEvent(
  jobId: string,
  event: BundleProgressEvent,
  nowMs: number = Date.now()
): void {
  const store = getStore();
  const existing = store.get(jobId);
  if (!existing) return;
  existing.snapshot = {
    ...event,
    jobId: existing.snapshot.jobId,
    projectId: existing.snapshot.projectId,
    kind: existing.snapshot.kind,
    startedAtMs: existing.snapshot.startedAtMs,
    updatedAtMs: nowMs,
  };
}

export function setBundleProgressManifest(
  jobId: string,
  manifest: ReplicationManifest
): void {
  const store = getStore();
  const existing = store.get(jobId);
  if (!existing) return;
  existing.manifest = manifest;
}

export function failBundleProgress(
  jobId: string,
  errorMessage: string,
  nowMs: number = Date.now()
): void {
  const store = getStore();
  const existing = store.get(jobId);
  if (!existing) return;
  existing.snapshot = {
    ...existing.snapshot,
    phase: 'ERROR',
    error: errorMessage,
    updatedAtMs: nowMs,
  };
}

export function cancelBundleProgress(
  jobId: string,
  nowMs: number = Date.now()
): void {
  const store = getStore();
  const existing = store.get(jobId);
  if (!existing) return;
  existing.snapshot = {
    ...existing.snapshot,
    phase: 'CANCELLED',
    detail: null,
    updatedAtMs: nowMs,
  };
}

export function getBundleProgress(
  projectId: string,
  jobId: string,
  nowMs: number = Date.now()
): BundleProgressRecord | null {
  const store = getStore();
  pruneStore(store, nowMs);
  const existing = store.get(jobId);
  if (!existing || existing.snapshot.projectId !== projectId) return null;
  return existing;
}

export function clearBundleProgressStoreForTests(): void {
  getStore().clear();
}
