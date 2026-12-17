export const BLIND_CORE_DIRTY_EVENT = 'slr:blind-core-dirty';
const STORAGE_PREFIX = 'slr.unsavedBlindCoreForms.';
const TAB_ID_KEY = 'slr.tabInstanceId';

export interface UnsavedBlindCoreEntry {
  readonly recordId: string;
  readonly tabId: string;
  readonly updatedAt: string;
}

function getTabId(): string {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return 'server';
    const existing = window.sessionStorage.getItem(TAB_ID_KEY);
    if (existing) return existing;
    const generated = `tab_${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(TAB_ID_KEY, generated);
    return generated;
  } catch {
    return 'readonly';
  }
}

function readEntries(projectId: string): UnsavedBlindCoreEntry[] {
  if (typeof window === 'undefined' || !window.localStorage || !projectId) return [];
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${projectId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { entries?: UnsavedBlindCoreEntry[] };
    return Array.isArray(parsed.entries)
      ? parsed.entries.filter((e) => typeof e?.recordId === 'string' && typeof e?.tabId === 'string')
      : [];
  } catch {
    return [];
  }
}

function writeEntries(projectId: string, entries: readonly UnsavedBlindCoreEntry[]): void {
  if (typeof window === 'undefined' || !window.localStorage || !projectId) return;
  try {
    const key = `${STORAGE_PREFIX}${projectId}`;
    if (entries.length === 0) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify({ entries }));
    }
    window.dispatchEvent(new CustomEvent(BLIND_CORE_DIRTY_EVENT, { detail: { projectId } }));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function getUnsavedBlindCoreRecordIds(projectId: string): string[] {
  return Array.from(new Set(readEntries(projectId).map((e) => e.recordId)));
}

export function setBlindCoreRecordDirty(
  projectId: string,
  recordId: string,
  dirty: boolean
): void {
  if (!projectId || !recordId) return;
  const tabId = getTabId();
  const remaining = readEntries(projectId).filter(
    (e) => !(e.recordId === recordId && e.tabId === tabId)
  );
  if (dirty) {
    remaining.push({ recordId, tabId, updatedAt: new Date().toISOString() });
  }
  writeEntries(projectId, remaining);
}

export function clearTabBlindCoreDirty(projectId: string): void {
  if (!projectId) return;
  const tabId = getTabId();
  const remaining = readEntries(projectId).filter((e) => e.tabId !== tabId);
  writeEntries(projectId, remaining);
}

export function subscribeUnsavedBlindCoreRecords(
  projectId: string,
  onChange: () => void
): () => void {
  if (typeof window === 'undefined' || !projectId) return () => {};
  const handleStorage = (ev: StorageEvent) => {
    if (!ev.key || ev.key === `${STORAGE_PREFIX}${projectId}`) onChange();
  };
  const handleLocal = () => onChange();
  window.addEventListener('storage', handleStorage);
  window.addEventListener(BLIND_CORE_DIRTY_EVENT, handleLocal);
  window.addEventListener('focus', handleLocal);
  return () => {
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener(BLIND_CORE_DIRTY_EVENT, handleLocal);
    window.removeEventListener('focus', handleLocal);
  };
}
