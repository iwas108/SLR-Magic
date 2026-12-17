import Dexie from 'dexie';

let _idbAvailable = null;
let _dbInstance = null;

export function disableIndexedDB(e) {
  if (_idbAvailable !== false) {
    console.warn('[StorageService] IndexedDB failure, switching permanently to InMemorySessionStore:', e);
  }
  _idbAvailable = false;
  if (_dbInstance) {
    try {
      _dbInstance.close();
    } catch (closeErr) {
      console.debug('[StorageService] IndexedDB close ignored:', closeErr);
    }
    _dbInstance = null;
  }
}

export function isIndexedDBAvailable() {
  if (_idbAvailable !== null) return _idbAvailable;
  try {
    if (typeof window === 'undefined' || !window.indexedDB) {
      _idbAvailable = false;
      return false;
    }
    _idbAvailable = true;
    return true;
  } catch (e) {
    console.warn('[StorageService] IndexedDB unavailable. Using in-memory fallback.', e);
    _idbAvailable = false;
    return false;
  }
}

export function getDb() {
  if (!isIndexedDBAvailable()) return null;
  if (!_dbInstance) {
    try {
      _dbInstance = new Dexie('SLRMagicInterRaterDB');
      _dbInstance.version(1).stores({
        sessions: '++id, projectName, poolType, exportDate',
        papers: '[Paper_ID+sessionId], sessionId, Paper_ID',
        config: 'key',
      });
      _dbInstance.version(2).stores({
        sessions: '++id, projectName, poolType, exportDate',
        papers: '[Paper_ID+sessionId], sessionId, Paper_ID',
        pdfBlobs: '[paperId+sessionId], sessionId, paperId',
        config: 'key',
      });
    } catch (e) {
      disableIndexedDB(e);
    }
  }
  return _dbInstance;
}

export const db = new Proxy(
  {},
  {
    get(_target, prop) {
      const realDb = getDb();
      if (!realDb) {
        throw new Error('IndexedDB is not accessible in this environment.');
      }
      return realDb[prop];
    },
  }
);
