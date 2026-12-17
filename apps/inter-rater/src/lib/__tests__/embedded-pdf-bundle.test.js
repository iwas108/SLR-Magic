import { describe, expect, it } from 'vitest';
import { compressSlrPackage, decompressSlrPackage } from '../slrCompression.js';
import { exportSlrReviewV2Bundle, parseSlrReviewV2Bundle } from '../v2/bundleCodecV2.js';
import { StorageService } from '../../StorageService.js';

const MINIMAL_PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

function makeV2Bundle() {
  return {
    schemaVersion: '2.0.0',
    format: 'slr-review',
    projectId: 'proj-test',
    protocol: {
      id: 'proto-test',
      projectId: 'proj-test',
      version: '1.0.0',
      status: 'FROZEN',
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

describe('inter-rater embedded PDF ZIP bundles & publication strip', () => {
  it('unpacks ZIP bundle with embedded PDFs, stores in StorageService, and exports publication-safe copy', async () => {
    const pdfMap = new Map([
      ['p1', { fileName: 'paper1.pdf', bytes: MINIMAL_PDF }],
    ]);
    const zipBlob = await compressSlrPackage({
      payload: makeV2Bundle(),
      compress: true,
      pdfs: pdfMap,
      format: 'slr-review',
    });

    const pkg = await decompressSlrPackage(zipBlob);
    expect(pkg.hasEmbeddedPdfs).toBe(true);
    expect(pkg.pdfs.size).toBe(1);

    const parsed = await parseSlrReviewV2Bundle(pkg.payload);
    expect(parsed.metadata.hasEmbeddedPdfs).toBe(true);

    const session = await StorageService.createSession('test.slr-review', parsed.papers, parsed.metadata);
    await StorageService.saveSessionPdfBlobs(session.id, pkg.pdfs);
    const loadedPdf = await StorageService.getPaperPdfBlob(session.id, 'p1');
    expect(loadedPdf?.fileName).toBe('paper1.pdf');
    expect(loadedPdf?.bytes.byteLength).toBe(MINIMAL_PDF.byteLength);

    const papers = await StorageService.getPapersForSession(session.id);
    papers[0].appraisal.Human_Decision = 'Include';
    papers[0].appraisal.Human_Rationale = 'Meets criteria';

    const cleanJson = await exportSlrReviewV2Bundle(
      { metadata: parsed.metadata },
      papers,
      'rev-a',
      '2026-12-17T09:00:00.000Z',
      { stripPdfs: true }
    );
    const cleanPkg = await compressSlrPackage({ payload: cleanJson, compress: true });
    const unpackedClean = await decompressSlrPackage(cleanPkg);
    expect(unpackedClean.hasEmbeddedPdfs).toBe(false);
    expect(unpackedClean.payload.distributionScope).toBe('PUBLICATION_SAFE');
    expect(unpackedClean.payload.embeddedPdfs).toBeUndefined();

    const verifiedClean = await parseSlrReviewV2Bundle(unpackedClean.payload);
    expect(verifiedClean.metadata.sha256Verified).toBe(true);
    expect(verifiedClean.papers[0].Human_Decision).toBe('Include');

    const internalJson = await exportSlrReviewV2Bundle(
      { metadata: parsed.metadata },
      papers,
      'rev-a',
      '2026-12-17T09:05:00.000Z',
      { stripPdfs: false }
    );
    const savedBlobs = await StorageService.getSessionPdfBlobs(session.id);
    const internalZip = await compressSlrPackage({
      payload: internalJson,
      compress: true,
      pdfs: savedBlobs,
      format: 'slr-review',
    });
    const unpackedInternal = await decompressSlrPackage(internalZip);
    expect(unpackedInternal.hasEmbeddedPdfs).toBe(true);
    expect(unpackedInternal.pdfs.size).toBe(1);
    const verifiedInternal = await parseSlrReviewV2Bundle(unpackedInternal.payload);
    expect(verifiedInternal.metadata.sha256Verified).toBe(true);
    expect(verifiedInternal.metadata.hasEmbeddedPdfs).toBe(true);

    await StorageService.deleteSession(session.id);
  });
});
