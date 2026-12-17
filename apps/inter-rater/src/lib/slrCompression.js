import { gunzipSync, gzipSync, unzipSync, zipSync } from 'fflate';
import {
  isGzipMagicBytes,
  isPdfMagicBytes,
  isZipMagicBytes,
  SlrContainerManifestV2Schema,
} from '@slr-magic/contracts';
import { computeReviewBundleSha256, sha256Bytes } from './sha256.js';

async function digestSha256Hex(bytes) {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle?.digest) {
    try {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes.slice().buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // Fallback on restricted file:// origins
    }
  }
  return sha256Bytes(bytes);
}

export function isGzipData(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  return isGzipMagicBytes(bytes);
}

async function toUint8Array(fileOrBuffer) {
  if (fileOrBuffer instanceof Uint8Array) return fileOrBuffer;
  if (fileOrBuffer instanceof ArrayBuffer) return new Uint8Array(fileOrBuffer);
  return new Uint8Array(await fileOrBuffer.arrayBuffer());
}

/**
 * Compresses payload (object or JSON string) to a GZIP-compressed Blob.
 */
export async function compressSlr(payload) {
  const jsonString = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
  const bytes = new TextEncoder().encode(jsonString);
  return new Blob([gzipSync(bytes)], { type: 'application/gzip' });
}

/**
 * Packs a bundle as ZIP (when embedded PDFs are provided), Gzip, or plain JSON Blob.
 */
export async function compressSlrPackage({
  payload,
  compress = true,
  pdfs = null,
  format = 'slr-review',
}) {
  const pdfEntries = pdfs instanceof Map ? Array.from(pdfs.entries()) : [];
  if (pdfEntries.length > 0) {
    const zipInput = {};
    const manifestPdfs = [];
    let totalPdfBytes = 0;

    for (const [paperId, entry] of pdfEntries) {
      const bytes = entry.bytes instanceof Uint8Array ? entry.bytes : new Uint8Array(entry.bytes);
      if (!isPdfMagicBytes(bytes)) {
        throw new Error(`Invalid PDF bytes for paper ${paperId}`);
      }
      const safeStem = String(paperId).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80) || 'paper';
      const entryPath = `pdfs/${safeStem}.pdf`;
      const sha256 = entry.sha256 || (await digestSha256Hex(bytes));
      totalPdfBytes += bytes.byteLength;
      manifestPdfs.push({
        paperId,
        entryPath,
        fileName: entry.fileName || `${safeStem}.pdf`,
        sha256,
        sizeBytes: bytes.byteLength,
      });
      zipInput[entryPath] = [bytes, { level: 3 }];
    }

    const payloadObj = typeof payload === 'string' ? JSON.parse(payload) : { ...payload };
    payloadObj.distributionScope = 'INTERNAL_ONLY_CONTAINS_PDFS';
    payloadObj.embeddedPdfs = manifestPdfs;
    if (format === 'slr-review' && payloadObj.bundleSha256) {
      payloadObj.bundleSha256 = computeReviewBundleSha256(payloadObj);
    }
    const payloadBytes = new TextEncoder().encode(JSON.stringify(payloadObj, null, 2));
    const manifest = {
      schemaVersion: '2.0.0',
      containerVersion: '1.0.0',
      format,
      distributionScope: 'INTERNAL_ONLY_CONTAINS_PDFS',
      payloadFile: 'payload.json',
      payloadSha256: await digestSha256Hex(payloadBytes),
      pdfCount: manifestPdfs.length,
      totalPdfBytes,
      pdfs: manifestPdfs,
      createdAt: new Date().toISOString(),
    };
    zipInput['payload.json'] = [payloadBytes, { level: 6 }];
    zipInput['manifest.json'] = [new TextEncoder().encode(JSON.stringify(manifest, null, 2)), { level: 6 }];
    return new Blob([zipSync(zipInput)], { type: 'application/zip' });
  }

  const jsonString = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
  if (compress) {
    return compressSlr(jsonString);
  }
  return new Blob([jsonString], { type: 'application/json;charset=utf-8;' });
}

/**
 * Unpacks ZIP (`.slr-review` with embedded PDFs), Gzip, or plain JSON into `{ payload, manifest, pdfs, hasEmbeddedPdfs }`.
 */
export async function decompressSlrPackage(fileOrBuffer) {
  const bytes = await toUint8Array(fileOrBuffer);
  if (isZipMagicBytes(bytes)) {
    const entries = unzipSync(bytes);
    const manifestBytes = entries['manifest.json'];
    const payloadBytes = entries['payload.json'];
    if (!manifestBytes || !payloadBytes) {
      throw new Error('Invalid .slr-review ZIP container: missing manifest.json or payload.json.');
    }
    const manifest = SlrContainerManifestV2Schema.parse(
      JSON.parse(new TextDecoder('utf-8').decode(manifestBytes))
    );
    const actualPayloadSha = await digestSha256Hex(payloadBytes);
    if (actualPayloadSha !== manifest.payloadSha256) {
      throw new Error('Container payload.json SHA-256 verification failed.');
    }
    const payload = JSON.parse(new TextDecoder('utf-8').decode(payloadBytes));
    const pdfs = new Map();
    for (const meta of manifest.pdfs) {
      const pdfBytes = entries[meta.entryPath];
      if (!pdfBytes) throw new Error(`Missing embedded PDF entry: ${meta.entryPath}`);
      if (!isPdfMagicBytes(pdfBytes)) throw new Error(`Invalid PDF header in ${meta.entryPath}`);
      const actualSha = await digestSha256Hex(pdfBytes);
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
    return { payload, manifest, pdfs, hasEmbeddedPdfs: pdfs.size > 0 };
  }

  const textBytes = isGzipMagicBytes(bytes) ? gunzipSync(bytes) : bytes;
  const payload = JSON.parse(new TextDecoder('utf-8').decode(textBytes));
  return { payload, manifest: null, pdfs: new Map(), hasEmbeddedPdfs: false };
}

/**
 * Decompresses an SLR file/Blob/ArrayBuffer/Uint8Array into the parsed JavaScript payload.
 */
export async function decompressSlr(fileOrBuffer) {
  const pkg = await decompressSlrPackage(fileOrBuffer);
  return pkg.payload;
}
