import { describe, expect, it } from 'vitest';
import {
  hasEmbeddedPdfsMeta,
  isGzipMagicBytes,
  isPdfMagicBytes,
  isZipMagicBytes,
  SlrContainerManifestV2Schema,
  stripEmbeddedPdfFields,
} from '../container.js';
import {
  SlrArchiveV2Schema,
  SlrReviewBundleV2Schema,
  SlrViewerSnapshotV2Schema,
} from '../formats.js';

const sha = 'a'.repeat(64);

describe('portable container contracts', () => {
  it('detects ZIP, GZIP, and PDF magic headers', () => {
    expect(isZipMagicBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe(true);
    expect(isZipMagicBytes(new Uint8Array([0x50, 0x4b, 0x05, 0x06]))).toBe(true);
    expect(isZipMagicBytes(new Uint8Array([0x1f, 0x8b, 0x08, 0x00]))).toBe(false);

    expect(isGzipMagicBytes(new Uint8Array([0x1f, 0x8b, 0x08]))).toBe(true);
    expect(isGzipMagicBytes(new Uint8Array([0x7b, 0x22]))).toBe(false);

    expect(isPdfMagicBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe(true);
    expect(isPdfMagicBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBe(false);
  });

  it('validates SlrContainerManifestV2Schema', () => {
    const parsed = SlrContainerManifestV2Schema.parse({
      schemaVersion: '2.0.0',
      containerVersion: '1.0.0',
      format: 'slr-review',
      distributionScope: 'INTERNAL_ONLY_CONTAINS_PDFS',
      payloadFile: 'payload.json',
      payloadSha256: sha,
      pdfCount: 1,
      totalPdfBytes: 1024,
      pdfs: [
        {
          paperId: 'p1',
          entryPath: 'pdfs/p1.pdf',
          fileName: 'paper1.pdf',
          sha256: sha,
          sizeBytes: 1024,
        },
      ],
      createdAt: '2026-12-17T08:00:00.000Z',
    });
    expect(parsed.pdfCount).toBe(1);
    expect(parsed.pdfs[0]?.entryPath).toBe('pdfs/p1.pdf');
  });

  it('tracks and strips embedded PDF metadata safely', () => {
    const internal = {
      format: 'slr-review',
      distributionScope: 'INTERNAL_ONLY_CONTAINS_PDFS',
      embeddedPdfs: [
        {
          paperId: 'p1',
          entryPath: 'pdfs/p1.pdf',
          fileName: 'paper1.pdf',
          sha256: sha,
          sizeBytes: 1024,
        },
      ],
    };
    expect(hasEmbeddedPdfsMeta(internal)).toBe(true);
    const cleaned = stripEmbeddedPdfFields(internal);
    expect(cleaned.distributionScope).toBe('PUBLICATION_SAFE');
    expect('embeddedPdfs' in cleaned).toBe(false);
    expect(hasEmbeddedPdfsMeta(cleaned)).toBe(false);
  });

  it('exposes optional embedded PDF metadata fields on v2.0 bundle schemas', () => {
    expect(SlrReviewBundleV2Schema.shape.distributionScope).toBeDefined();
    expect(SlrReviewBundleV2Schema.shape.embeddedPdfs).toBeDefined();
    expect(SlrViewerSnapshotV2Schema.shape.distributionScope).toBeDefined();
    expect(SlrViewerSnapshotV2Schema.shape.embeddedPdfs).toBeDefined();
    expect(SlrArchiveV2Schema.shape.distributionScope).toBeDefined();
    expect(SlrArchiveV2Schema.shape.embeddedPdfs).toBeDefined();
  });
});
