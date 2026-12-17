import { gunzipSync } from 'fflate';
import type { SlrViewerSnapshotV2 } from '@slr-magic/contracts';
import { SlrViewerSnapshotV2Schema } from '@slr-magic/contracts';

export interface SnapshotRejection {
  title: string;
  message: string;
  details: string[];
}

export type SnapshotImportResult =
  | { ok: true; snapshot: SlrViewerSnapshotV2 }
  | { ok: false; error: SnapshotRejection };

const CLEAN_BREAK_NOTE =
  'SLR-Magic v2.0 is a clean break: this viewer only opens .slr-viewer v2.0 snapshots (gzip or JSON, schemaVersion "2.0.0") exported from SLR Workbench v2.0. Legacy v1.x snapshots are not supported.';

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

export async function importSnapshotFromBytes(bytes: Uint8Array): Promise<SnapshotImportResult> {
  try {
    const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
    const textBytes = isGzip ? gunzipSync(bytes) : bytes;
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

export async function importSnapshotFromFile(file: File): Promise<SnapshotImportResult> {
  const buf = new Uint8Array(await file.arrayBuffer());
  return importSnapshotFromBytes(buf);
}

export const SNAPSHOT_FILE_PATTERN = /\.(slr-viewer|json|gz)$/i;
