import { gunzipSync, unzipSync } from 'fflate';
import {
  isGzipMagicBytes,
  isPdfMagicBytes,
  isZipMagicBytes,
  SlrContainerManifestV2Schema,
  SlrViewerSnapshotV2Schema,
  type SlrViewerSnapshotV2,
} from '@slr-magic/contracts';
import { sha256Bytes } from '@/domain/shared/sha256';

export interface SnapshotRejection {
  title: string;
  message: string;
  details: string[];
}

export interface EmbeddedViewerPdf {
  readonly paperId: string;
  readonly fileName: string;
  readonly sha256: string;
  readonly bytes: Uint8Array;
}

export type SnapshotImportResult =
  | { ok: true; snapshot: SlrViewerSnapshotV2; embeddedPdfs?: EmbeddedViewerPdf[] }
  | { ok: false; error: SnapshotRejection };

const CLEAN_BREAK_NOTE =
  'SLR-Magic v2.0 is a clean break: this viewer only opens .slr-viewer v2.0 snapshots (ZIP, gzip, or JSON, schemaVersion "2.0.0") exported from SLR Workbench v2.0. Legacy v1.x snapshots are not supported.';

async function digestSha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle?.digest) {
    try {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes.slice().buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // Fallback to pure-TS SHA-256 on restricted file:// origins
    }
  }
  return sha256Bytes(bytes);
}

function describeFound(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return 'The file is not a JSON object.';
  const obj = raw as Record<string, unknown>;
  const version = 'schemaVersion' in obj ? JSON.stringify(obj.schemaVersion) : 'missing';
  const format = 'format' in obj ? JSON.stringify(obj.format) : 'missing';
  return `Found schemaVersion: ${version}, format: ${format}.`;
}

export function importSnapshotFromUnknown(raw: unknown): SnapshotImportResult {
  const parsed = SlrViewerSnapshotV2Schema.safeParse(raw);
  if (parsed.success) return { ok: true, snapshot: parsed.data };
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const legacy = !obj || obj.schemaVersion !== '2.0.0';
  return {
    ok: false,
    error: {
      title: legacy ? 'Unsupported snapshot version (legacy v1.x or unknown)' : 'Invalid SLR-Magic v2.0 snapshot',
      message: `${CLEAN_BREAK_NOTE} ${describeFound(raw)}`,
      details: parsed.error.issues.map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`),
    },
  };
}

export async function importSnapshotFromText(text: string): Promise<SnapshotImportResult> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return {
      ok: false,
      error: {
        title: 'File is not valid JSON',
        message: CLEAN_BREAK_NOTE,
        details: [e instanceof Error ? e.message : String(e)],
      },
    };
  }
  return importSnapshotFromUnknown(raw);
}

async function importSnapshotFromZipBytes(bytes: Uint8Array): Promise<SnapshotImportResult> {
  const entries = unzipSync(bytes);
  const manifestBytes = entries['manifest.json'];
  const payloadBytes = entries['payload.json'];
  if (!manifestBytes || !payloadBytes) {
    return {
      ok: false,
      error: {
        title: 'Invalid .slr-viewer ZIP container',
        message: CLEAN_BREAK_NOTE,
        details: ['Missing manifest.json or payload.json inside ZIP archive.'],
      },
    };
  }
  const manifest = SlrContainerManifestV2Schema.parse(
    JSON.parse(new TextDecoder('utf-8').decode(manifestBytes))
  );
  const actualPayloadSha = await digestSha256Hex(payloadBytes);
  if (actualPayloadSha !== manifest.payloadSha256) {
    return {
      ok: false,
      error: {
        title: 'Snapshot SHA-256 verification failed',
        message: 'The payload.json inside this .slr-viewer ZIP does not match its manifest digest.',
        details: [`Expected ${manifest.payloadSha256}, got ${actualPayloadSha}`],
      },
    };
  }
  const text = new TextDecoder('utf-8').decode(payloadBytes);
  const parsed = await importSnapshotFromText(text);
  if (!parsed.ok) return parsed;

  const embeddedPdfs: EmbeddedViewerPdf[] = [];
  for (const meta of manifest.pdfs) {
    const pdfBytes = entries[meta.entryPath];
    if (!pdfBytes) {
      throw new Error(`Missing embedded PDF entry: ${meta.entryPath}`);
    }
    if (!isPdfMagicBytes(pdfBytes)) {
      throw new Error(`Corrupted PDF header in ${meta.entryPath}`);
    }
    const actualSha = await digestSha256Hex(pdfBytes);
    if (actualSha !== meta.sha256) {
      throw new Error(`SHA-256 mismatch for embedded PDF ${meta.fileName} (${meta.paperId}).`);
    }
    embeddedPdfs.push({
      paperId: meta.paperId,
      fileName: meta.fileName,
      sha256: actualSha,
      bytes: pdfBytes,
    });
  }
  return { ok: true, snapshot: parsed.snapshot, embeddedPdfs };
}

export async function importSnapshotFromBytes(bytes: Uint8Array): Promise<SnapshotImportResult> {
  try {
    if (isZipMagicBytes(bytes)) {
      return await importSnapshotFromZipBytes(bytes);
    }
    const textBytes = isGzipMagicBytes(bytes) ? gunzipSync(bytes) : bytes;
    const text = new TextDecoder('utf-8').decode(textBytes);
    return await importSnapshotFromText(text);
  } catch (e) {
    return {
      ok: false,
      error: {
        title: 'Failed to decode snapshot archive',
        message: CLEAN_BREAK_NOTE,
        details: [e instanceof Error ? e.message : String(e)],
      },
    };
  }
}

export async function computeSnapshotDataBlockSha256(
  snapshot: SlrViewerSnapshotV2,
): Promise<string | null> {
  if (!snapshot.workbench || typeof snapshot.workbench !== 'object') return null;
  const wb = snapshot.workbench as Record<string, unknown>;
  const meta = wb.meta && typeof wb.meta === 'object' ? (wb.meta as Record<string, unknown>) : null;
  const normalized = meta
    ? { ...wb, meta: { ...meta, dataBlockSha256: '' } }
    : wb;
  const bytes = new TextEncoder().encode(JSON.stringify(normalized));
  return digestSha256Hex(bytes);
}

export async function verifySnapshotV2Sha256(snapshot: SlrViewerSnapshotV2): Promise<{
  readonly status: 'VERIFIED' | 'MISMATCH' | 'UNVERIFIED';
  readonly expected: string | null;
  readonly actual: string | null;
}> {
  const expected = snapshot.dataBlockSha256 ?? null;
  if (!expected) return { status: 'UNVERIFIED', expected: null, actual: null };
  const actual = await computeSnapshotDataBlockSha256(snapshot);
  if (!actual) return { status: 'UNVERIFIED', expected, actual: null };
  return { status: actual === expected ? 'VERIFIED' : 'MISMATCH', expected, actual };
}

export async function importSnapshotFromFile(file: File): Promise<SnapshotImportResult> {
  const buf = new Uint8Array(await file.arrayBuffer());
  return importSnapshotFromBytes(buf);
}

export const SNAPSHOT_FILE_PATTERN = /\.(slr-viewer|json|gz|zip)$/i;
