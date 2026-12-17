import { gunzipSync } from 'fflate';
import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';

let cachedDb: WorkbenchArchiveDb | null = null;

function decodeBase64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.trim());
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function loadArchiveDb(): WorkbenchArchiveDb {
  if (cachedDb) return cachedDb;
  const el =
    document.getElementById('slr-workbench-archive') ??
    document.getElementById('slr-explorer-data');
  if (!el) {
    throw new Error('Missing embedded SLR Workbench Archive payload.');
  }
  const rawText = (el.textContent ?? '').trim();
  let jsonStr: string;
  if (rawText.startsWith('{')) {
    jsonStr = rawText;
  } else {
    const gzBytes = decodeBase64ToBytes(rawText);
    jsonStr = new TextDecoder('utf-8').decode(gunzipSync(gzBytes));
  }
  cachedDb = JSON.parse(jsonStr) as WorkbenchArchiveDb;
  (globalThis as { __SLR_READONLY_MODE__?: boolean }).__SLR_READONLY_MODE__ = true;
  return cachedDb;
}
