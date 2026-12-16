import type { SlrViewerSnapshotV2 } from '@slr-magic/contracts';
import { importSnapshotFromUnknown } from './importSnapshotV2';

/**
 * Local persistence of validated v2.0 snapshots (IndexedDB) plus the active id
 * (localStorage). Stored payloads are re-validated on read, so a stale or
 * tampered entry can never reach the workspace.
 */

const DB_NAME = 'slr-viewer-v2';
const STORE = 'snapshots';
const ACTIVE_KEY = 'slr_viewer_v2_active_id';
const MAX_RECENT = 8;

export interface RecentSnapshotMeta {
  id: string;
  title: string;
  projectId: string;
  exportedAt: string;
  recordCount: number;
  savedAt: number;
}

interface StoredEntry extends RecentSnapshotMeta {
  snapshot: SlrViewerSnapshotV2;
}

export function snapshotId(s: SlrViewerSnapshotV2): string {
  return `${s.projectId}@${s.exportedAt}`;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        t.oncomplete = () => db.close();
      }),
  );
}

async function listEntries(): Promise<StoredEntry[]> {
  const all = (await tx('readonly', (s) => s.getAll())) as StoredEntry[];
  return all.sort((a, b) => b.savedAt - a.savedAt);
}

export async function saveSnapshot(snapshot: SlrViewerSnapshotV2): Promise<void> {
  const id = snapshotId(snapshot);
  const entry: StoredEntry = {
    id,
    title: snapshot.projectTitle,
    projectId: snapshot.projectId,
    exportedAt: snapshot.exportedAt,
    recordCount: snapshot.records.length,
    savedAt: Date.now(),
    snapshot,
  };
  try {
    await tx('readwrite', (s) => s.put(entry));
    localStorage.setItem(ACTIVE_KEY, id);
    const entries = await listEntries();
    for (const stale of entries.slice(MAX_RECENT)) {
      await tx('readwrite', (s) => s.delete(stale.id));
    }
  } catch {
    // Persistence is best-effort; the in-memory workspace keeps working.
  }
}

export async function listRecentSnapshots(): Promise<RecentSnapshotMeta[]> {
  try {
    return (await listEntries()).map(({ snapshot: _s, ...meta }) => meta);
  } catch {
    return [];
  }
}

export async function loadSnapshotById(id: string): Promise<SlrViewerSnapshotV2 | null> {
  try {
    const entry = (await tx('readonly', (s) => s.get(id))) as StoredEntry | undefined;
    if (!entry) return null;
    const result = importSnapshotFromUnknown(entry.snapshot);
    return result.ok ? result.snapshot : null;
  } catch {
    return null;
  }
}

export async function loadActiveSnapshot(): Promise<SlrViewerSnapshotV2 | null> {
  const id = localStorage.getItem(ACTIVE_KEY);
  return id ? loadSnapshotById(id) : null;
}

export function clearActiveSnapshot(): void {
  localStorage.removeItem(ACTIVE_KEY);
}

export async function deleteSnapshot(id: string): Promise<void> {
  try {
    await tx('readwrite', (s) => s.delete(id));
    if (localStorage.getItem(ACTIVE_KEY) === id) clearActiveSnapshot();
  } catch {
    // ignore
  }
}
