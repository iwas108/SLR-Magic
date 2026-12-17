import { describe, expect, it } from 'vitest';
import {
  isGzipMagicBytes,
  isZipMagicBytes,
  SlrReviewBundleV2Schema,
} from '@slr-magic/contracts';
import { computeReviewBundleSha256 } from '@/domain/hitl/hitl-governance';
import {
  packSlrBundleContainer,
  stripPdfsFromSlrBundleBytes,
  unpackSlrBundleBytes,
} from '../portability/slr-bundle-container';

const MINIMAL_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');

function makeSampleReviewBundle() {
  return {
    schemaVersion: '2.0.0' as const,
    format: 'slr-review' as const,
    projectId: 'proj-1',
    protocol: {
      id: 'proto-1',
      projectId: 'proj-1',
      version: '1.0.0',
      status: 'FROZEN' as const,
      domainContext: 'Edge DT',
      researchQuestions: [{ id: 'RQ1', question: 'Test RQ?' }],
      inclusionCriteria: [{ id: 'IC1', text: 'Included' }],
      exclusionCriteria: [{ id: 'EC1', text: 'Excluded' }],
      codebook: {
        version: '1.0.0',
        fields: [
          {
            key: 'summary',
            label: 'Summary',
            type: 'string',
            description: 'Short summary',
            required: false,
            displayOrder: 1,
          },
        ],
      },
      consistencyRules: [],
      frozenAt: '2026-12-17T08:00:00.000Z',
      frozenHash: 'a'.repeat(64),
    },
    stage: 2,
    reviewerSlotId: 'rev-a',
    blindedRecords: [
      { paperId: 'p1', title: 'Paper One', abstract: 'Abs', year: 2025, doi: null },
    ],
    decisions: [],
    exportedAt: '2026-12-17T08:00:00.000Z',
  };
}

describe('slr-bundle-container', () => {
  it('packs and unpacks ZIP container with embedded PDFs and verifies SHA-256', () => {
    const base = makeSampleReviewBundle();
    const packed = packSlrBundleContainer({
      format: 'slr-review',
      payload: base,
      compress: true,
      pdfFiles: [{ paperId: 'p1', fileName: 'paper1.pdf', bytes: new Uint8Array(MINIMAL_PDF) }],
      finalizePayload: (stamped) => {
        const clone = { ...stamped } as Record<string, unknown>;
        clone.bundleSha256 = computeReviewBundleSha256(clone);
        return clone;
      },
    });

    expect(packed.encoding).toBe('zip');
    expect(packed.distributionScope).toBe('INTERNAL_ONLY_CONTAINS_PDFS');
    expect(packed.pdfCount).toBe(1);
    expect(isZipMagicBytes(packed.bytes)).toBe(true);

    const unpacked = unpackSlrBundleBytes(packed.bytes);
    expect(unpacked.encoding).toBe('zip');
    expect(unpacked.pdfs.size).toBe(1);
    expect(unpacked.pdfs.get('p1')?.fileName).toBe('paper1.pdf');

    const parsed = SlrReviewBundleV2Schema.parse(unpacked.payload);
    expect(parsed.distributionScope).toBe('INTERNAL_ONLY_CONTAINS_PDFS');
    expect(parsed.embeddedPdfs?.length).toBe(1);
    expect(computeReviewBundleSha256(unpacked.payload)).toBe(parsed.bundleSha256);
  });

  it('strips embedded PDFs into a lean gzipped publication-safe bundle with valid SHA-256', () => {
    const base = makeSampleReviewBundle();
    const packed = packSlrBundleContainer({
      format: 'slr-review',
      payload: base,
      compress: true,
      pdfFiles: [{ paperId: 'p1', fileName: 'paper1.pdf', bytes: new Uint8Array(MINIMAL_PDF) }],
      finalizePayload: (stamped) => {
        const clone = { ...stamped } as Record<string, unknown>;
        clone.bundleSha256 = computeReviewBundleSha256(clone);
        return clone;
      },
    });

    const stripped = stripPdfsFromSlrBundleBytes(packed.bytes, computeReviewBundleSha256);
    expect(stripped.strippedPdfCount).toBe(1);
    expect(isGzipMagicBytes(stripped.bytes)).toBe(true);
    expect(isZipMagicBytes(stripped.bytes)).toBe(false);

    const unpackedClean = unpackSlrBundleBytes(stripped.bytes);
    expect(unpackedClean.encoding).toBe('gzip');
    expect(unpackedClean.pdfs.size).toBe(0);
    const parsed = SlrReviewBundleV2Schema.parse(unpackedClean.payload);
    expect(parsed.distributionScope).toBe('PUBLICATION_SAFE');
    expect(parsed.embeddedPdfs).toBeUndefined();
    expect(computeReviewBundleSha256(unpackedClean.payload)).toBe(parsed.bundleSha256);
  });

  it('rejects invalid PDF bytes when packing', () => {
    expect(() =>
      packSlrBundleContainer({
        format: 'slr-review',
        payload: makeSampleReviewBundle(),
        compress: true,
        pdfFiles: [{ paperId: 'p1', fileName: 'bad.pdf', bytes: new Uint8Array([1, 2, 3, 4, 5]) }],
      })
    ).toThrow(/Invalid PDF header/);
  });
});
