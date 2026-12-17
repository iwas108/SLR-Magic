import crypto from 'node:crypto';
import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { createBundleChunkSecurityChecker } from '@/domain/reporting/bundle-security';
import { resolveBundleFileCountAndUnit } from './replication-bundle-helpers';

export interface ManifestFileRecord {
  readonly path: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly count: number;
  readonly unit: 'rows' | 'reports' | 'file';
}

export interface ZipEntryWriter {
  readonly manifestEntries: ManifestFileRecord[];
  addTextEntry(
    entryPath: string,
    writer: (push: (text: string) => void) => number | void,
    countHint?: number
  ): void;
  addTextEntryAsync(
    entryPath: string,
    writer: (push: (text: string) => void) => Promise<number | void>,
    countHint?: number
  ): Promise<void>;
  addBinaryEntry(entryPath: string, bytes: Uint8Array): void;
  end(): void;
}

export function createZipEntryWriter(params: {
  readonly controller: ReadableStreamDefaultController<Uint8Array>;
  readonly researcherEmail: string | null;
  readonly osUsername: string | null;
  readonly onFileAdded?: () => void;
  readonly onBytesEmitted?: (totalBytes: number) => void;
}): ZipEntryWriter {
  const { controller, researcherEmail, osUsername, onFileAdded, onBytesEmitted } = params;
  const assertChunkSecurity = createBundleChunkSecurityChecker(researcherEmail, osUsername);
  const encoder = new TextEncoder();
  const manifestEntries: ManifestFileRecord[] = [];
  let bytesCompressed = 0;

  const zip = new Zip((zipErr, data, final) => {
    if (zipErr) {
      try { controller.error(zipErr); } catch { /* stream already closed */ }
      return;
    }
    if (data.byteLength > 0) {
      bytesCompressed += data.byteLength;
      onBytesEmitted?.(bytesCompressed);
      try { controller.enqueue(data); } catch { /* stream already closed */ }
    }
    if (final) {
      try { controller.close(); } catch { /* stream already closed */ }
    }
  });

  const prepareEntry = (entryPath: string, countHint?: number) => {
    const entry = new ZipDeflate(entryPath, { level: 3 });
    zip.add(entry);
    const hash = crypto.createHash('sha256');
    let sizeBytes = 0;
    let tail = '';
    let singleChunk = '';

    const push = (text: string) => {
      if (text.length === 0) return;
      assertChunkSecurity(entryPath, tail + text);
      tail = text.length > 256 ? text.slice(-256) : (tail + text).slice(-256);
      if (countHint === undefined && entryPath.endsWith('.csv') && sizeBytes === 0) singleChunk = text;
      const bytes = encoder.encode(text);
      hash.update(bytes);
      sizeBytes += bytes.byteLength;
      entry.push(bytes, false);
    };

    const finish = (returnedCount: number | void) => {
      entry.push(new Uint8Array(0), true);
      const cu = resolveBundleFileCountAndUnit(
        entryPath,
        singleChunk,
        typeof returnedCount === 'number' ? returnedCount : countHint
      );
      manifestEntries.push({
        path: entryPath,
        sha256: hash.digest('hex'),
        sizeBytes,
        count: cu.count,
        unit: cu.unit,
      });
      onFileAdded?.();
    };

    return { push, finish };
  };

  return {
    manifestEntries,
    addTextEntry(entryPath, writer, countHint) {
      const { push, finish } = prepareEntry(entryPath, countHint);
      finish(writer(push));
    },
    async addTextEntryAsync(entryPath, writer, countHint) {
      const { push, finish } = prepareEntry(entryPath, countHint);
      finish(await writer(push));
    },
    addBinaryEntry(entryPath, bytes) {
      assertChunkSecurity(entryPath, '');
      const entry = new ZipPassThrough(entryPath);
      zip.add(entry);
      const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
      entry.push(bytes, true);
      manifestEntries.push({ path: entryPath, sha256, sizeBytes: bytes.byteLength, count: 1, unit: 'file' });
      onFileAdded?.();
    },
    end() {
      zip.end();
    },
  };
}
