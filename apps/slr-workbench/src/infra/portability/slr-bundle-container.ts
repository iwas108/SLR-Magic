import crypto from 'node:crypto';
import { gunzipSync, gzipSync, unzipSync, zipSync, type Zippable } from 'fflate';
import {
  isGzipMagicBytes,
  isPdfMagicBytes,
  isZipMagicBytes,
  SlrContainerManifestV2Schema,
  stripEmbeddedPdfFields,
  type EmbeddedPdfEntry,
  type SlrContainerFormat,
  type SlrContainerManifestV2,
} from '@slr-magic/contracts';

export const BROWSER_PDF_WARN_BYTES = 500 * 1024 * 1024;
export const BROWSER_PDF_HARD_CAP_BYTES = 1500 * 1024 * 1024;

export interface PdfInputEntry {
  readonly paperId: string;
  readonly fileName: string;
  readonly bytes: Uint8Array;
}

export interface UnpackedPdfEntry {
  readonly paperId: string;
  readonly fileName: string;
  readonly sha256: string;
  readonly bytes: Uint8Array;
}

export interface PackedContainerResult {
  readonly bytes: Uint8Array;
  readonly contentType: 'application/zip' | 'application/gzip' | 'application/json';
  readonly encoding: 'zip' | 'gzip' | 'json';
  readonly distributionScope: 'PUBLICATION_SAFE' | 'INTERNAL_ONLY_CONTAINS_PDFS';
  readonly pdfCount: number;
  readonly totalPdfBytes: number;
}

function sha256Bytes(bytes: Uint8Array): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function safePdfEntryStem(paperId: string): string {
  const clean = paperId.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return clean.length > 0 ? clean.slice(0, 80) : 'paper';
}

export function packSlrBundleContainer<T extends Record<string, unknown>>(params: {
  readonly format: SlrContainerFormat;
  readonly payload: T;
  readonly compress: boolean;
  readonly pdfFiles?: ReadonlyArray<PdfInputEntry>;
  readonly maxPdfBytes?: number;
  readonly finalizePayload?: (stamped: Record<string, unknown>) => Record<string, unknown>;
}): PackedContainerResult {
  const pdfFiles = params.pdfFiles ?? [];
  const finalize = params.finalizePayload ?? ((x: T) => x);

  if (pdfFiles.length > 0) {
    let totalPdfBytes = 0;
    const embeddedPdfs: EmbeddedPdfEntry[] = [];
    const zipEntries: Zippable = {};
    const usedPaths = new Set<string>();

    for (const item of pdfFiles) {
      if (!isPdfMagicBytes(item.bytes)) {
        throw new Error(`Invalid PDF header for paper ${item.paperId} (${item.fileName}).`);
      }
      totalPdfBytes += item.bytes.byteLength;
      if (params.maxPdfBytes !== undefined && totalPdfBytes > params.maxPdfBytes) {
        throw new Error(
          `Embedded PDFs exceed cap (${(totalPdfBytes / (1024 * 1024)).toFixed(1)} MB > ${(params.maxPdfBytes / (1024 * 1024)).toFixed(0)} MB).`
        );
      }
      const stem = safePdfEntryStem(item.paperId);
      let entryPath = `pdfs/${stem}.pdf`;
      let suffix = 2;
      while (usedPaths.has(entryPath)) {
        entryPath = `pdfs/${stem}_${suffix++}.pdf`;
      }
      usedPaths.add(entryPath);
      const sha256 = sha256Bytes(item.bytes);
      embeddedPdfs.push({
        paperId: item.paperId,
        entryPath,
        fileName: item.fileName,
        sha256,
        sizeBytes: item.bytes.byteLength,
      });
      zipEntries[entryPath] = [item.bytes, { level: 3 }];
    }

    const stamped = finalize({
      ...params.payload,
      distributionScope: 'INTERNAL_ONLY_CONTAINS_PDFS',
      embeddedPdfs,
    } as T);
    const payloadBytes = Buffer.from(JSON.stringify(stamped), 'utf8');
    const manifest: SlrContainerManifestV2 = {
      schemaVersion: '2.0.0',
      containerVersion: '1.0.0',
      format: params.format,
      distributionScope: 'INTERNAL_ONLY_CONTAINS_PDFS',
      payloadFile: 'payload.json',
      payloadSha256: sha256Bytes(payloadBytes),
      pdfCount: embeddedPdfs.length,
      totalPdfBytes,
      pdfs: embeddedPdfs,
      createdAt: new Date().toISOString(),
    };

    zipEntries['payload.json'] = [payloadBytes, { level: 6 }];
    zipEntries['manifest.json'] = [Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'), { level: 6 }];

    const zipped = zipSync(zipEntries);
    return {
      bytes: zipped,
      contentType: 'application/zip',
      encoding: 'zip',
      distributionScope: 'INTERNAL_ONLY_CONTAINS_PDFS',
      pdfCount: embeddedPdfs.length,
      totalPdfBytes,
    };
  }

  const cleanPayload = finalize(stripEmbeddedPdfFields(params.payload));
  const jsonBytes = Buffer.from(JSON.stringify(cleanPayload), 'utf8');
  if (params.compress) {
    return {
      bytes: gzipSync(jsonBytes),
      contentType: 'application/gzip',
      encoding: 'gzip',
      distributionScope: 'PUBLICATION_SAFE',
      pdfCount: 0,
      totalPdfBytes: 0,
    };
  }
  return {
    bytes: jsonBytes,
    contentType: 'application/json',
    encoding: 'json',
    distributionScope: 'PUBLICATION_SAFE',
    pdfCount: 0,
    totalPdfBytes: 0,
  };
}

export interface UnpackedSlrBundle {
  readonly payload: Record<string, unknown>;
  readonly format: SlrContainerFormat | null;
  readonly manifest: SlrContainerManifestV2 | null;
  readonly pdfs: Map<string, UnpackedPdfEntry>;
  readonly encoding: 'zip' | 'gzip' | 'json';
}

export function unpackSlrBundleBytes(bytes: Uint8Array): UnpackedSlrBundle {
  if (isZipMagicBytes(bytes)) {
    const entries = unzipSync(bytes);
    const manifestBytes = entries['manifest.json'];
    const payloadBytes = entries['payload.json'];
    if (!manifestBytes || !payloadBytes) {
      throw new Error('Invalid SLR ZIP container: missing manifest.json or payload.json.');
    }
    const manifest = SlrContainerManifestV2Schema.parse(
      JSON.parse(Buffer.from(manifestBytes).toString('utf8'))
    );
    if (sha256Bytes(payloadBytes) !== manifest.payloadSha256) {
      throw new Error('Container payload.json SHA-256 verification failed.');
    }
    const payload = JSON.parse(Buffer.from(payloadBytes).toString('utf8')) as Record<string, unknown>;
    const pdfs = new Map<string, UnpackedPdfEntry>();
    for (const meta of manifest.pdfs) {
      const pdfBytes = entries[meta.entryPath];
      if (!pdfBytes) {
        throw new Error(`Missing embedded PDF entry: ${meta.entryPath}`);
      }
      if (!isPdfMagicBytes(pdfBytes)) {
        throw new Error(`Corrupted PDF header in entry: ${meta.entryPath}`);
      }
      const actualSha = sha256Bytes(pdfBytes);
      if (actualSha !== meta.sha256) {
        throw new Error(`SHA-256 mismatch for embedded PDF ${meta.fileName} (${meta.paperId}).`);
      }
      pdfs.set(meta.paperId, {
        paperId: meta.paperId,
        fileName: meta.fileName,
        sha256: actualSha,
        bytes: pdfBytes,
      });
    }
    return { payload, format: manifest.format, manifest, pdfs, encoding: 'zip' };
  }

  const textBytes = isGzipMagicBytes(bytes) ? gunzipSync(bytes) : bytes;
  const encoding = isGzipMagicBytes(bytes) ? 'gzip' : 'json';
  const payload = JSON.parse(Buffer.from(textBytes).toString('utf8')) as Record<string, unknown>;
  const fmt =
    payload.format === 'slr-review' || payload.format === 'slr-viewer' || payload.format === 'slr-archive'
      ? payload.format
      : null;
  return { payload, format: fmt, manifest: null, pdfs: new Map(), encoding };
}

export function stripPdfsFromSlrBundleBytes(
  bytes: Uint8Array,
  recomputeReviewSha: (obj: Record<string, unknown>) => string
): {
  readonly bytes: Uint8Array;
  readonly format: SlrContainerFormat | null;
  readonly strippedPdfCount: number;
  readonly originalByteLength: number;
  readonly sanitizedByteLength: number;
} {
  const unpacked = unpackSlrBundleBytes(bytes);
  const strippedPdfCount = Math.max(
    unpacked.pdfs.size,
    Array.isArray(unpacked.payload.embeddedPdfs) ? unpacked.payload.embeddedPdfs.length : 0
  );
  const cleaned = stripEmbeddedPdfFields(unpacked.payload);
  if (unpacked.format === 'slr-review') {
    cleaned.bundleSha256 = recomputeReviewSha(cleaned);
  }
  const gz = gzipSync(Buffer.from(JSON.stringify(cleaned), 'utf8'));
  return {
    bytes: gz,
    format: unpacked.format,
    strippedPdfCount,
    originalByteLength: bytes.byteLength,
    sanitizedByteLength: gz.byteLength,
  };
}
