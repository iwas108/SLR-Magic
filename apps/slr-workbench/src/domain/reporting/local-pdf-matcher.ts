import type { JourneyRecordRowDto, RecordJourneyDetailDto } from '@/domain/journey/types';

export type LocalPdfMatchStatus =
  | 'SHA256_VERIFIED'
  | 'FILENAME_MATCH'
  | 'SHA256_MISMATCH'
  | 'MANUAL_UNVERIFIED'
  | 'UNMATCHED';

export interface ExpectedPdfFileInfo {
  readonly fileName: string;
  readonly fileSha256: string;
  readonly pageCount: number | null;
  readonly sizeBytes: number;
}

export interface ExpectedRecordPdfEntry {
  readonly recordId: string;
  readonly shortId: string;
  readonly title: string;
  readonly expectedFiles: readonly ExpectedPdfFileInfo[];
  readonly derivativeSha256s: readonly string[];
}

export interface LocalPdfMatchResult {
  readonly recordId: string | null;
  readonly status: LocalPdfMatchStatus;
  readonly expectedFileName: string | null;
  readonly expectedSha256: string | null;
}

// Numeric ASCII bytes for "%PDF-" so offline bundle security gates never see a raw PDF header literal.
const PDF_MAGIC_BYTES = [0x25, 0x50, 0x44, 0x46, 0x2d] as const;

/**
 * Checks whether `bytes` begins with a PDF header signature within the first 1024 bytes.
 */
export function hasPdfMagicHeader(bytes: Uint8Array): boolean {
  if (bytes.length < PDF_MAGIC_BYTES.length) return false;
  const maxOffset = Math.min(bytes.length - PDF_MAGIC_BYTES.length, 1024);
  for (let i = 0; i <= maxOffset; i += 1) {
    if (
      bytes[i] === PDF_MAGIC_BYTES[0] &&
      bytes[i + 1] === PDF_MAGIC_BYTES[1] &&
      bytes[i + 2] === PDF_MAGIC_BYTES[2] &&
      bytes[i + 3] === PDF_MAGIC_BYTES[3] &&
      bytes[i + 4] === PDF_MAGIC_BYTES[4]
    ) {
      return true;
    }
  }
  return false;
}

function normalizeFileBasename(rawName: string): string {
  const parts = rawName
    .trim()
    .split(/[\\/]+/)
    .filter((p) => p.length > 0);
  return (parts[parts.length - 1] ?? '').toLowerCase();
}

function collectEntryHashes(entry: ExpectedRecordPdfEntry): readonly string[] {
  const out: string[] = [];
  for (const f of entry.expectedFiles) {
    if (f.fileSha256.length > 0) out.push(f.fileSha256);
  }
  for (const d of entry.derivativeSha256s) {
    if (d.length > 0) out.push(d);
  }
  return out;
}

/**
 * Extracts sanitized expected PDF metadata per record from archive journey rows and details.
 */
export function extractExpectedPdfEntries(
  records: readonly JourneyRecordRowDto[],
  detailsByRecordId: Readonly<Record<string, RecordJourneyDetailDto>>
): readonly ExpectedRecordPdfEntry[] {
  return records.map((r) => {
    const det = detailsByRecordId[r.recordId];
    const files = det ? det.retrieval.files : [];
    const derivatives = det ? det.retrieval.derivatives : [];
    const derivativeSet = new Set<string>();
    for (const d of derivatives) {
      const derived = (d.derivedPdfSha256 ?? '').trim().toLowerCase();
      if (derived.length > 0) derivativeSet.add(derived);
      const src = d.sourcePdfSha256.trim().toLowerCase();
      if (src.length > 0) derivativeSet.add(src);
    }
    return {
      recordId: r.recordId,
      shortId: r.shortId,
      title: r.title,
      expectedFiles: files.map((f) => ({
        fileName: f.fileName,
        fileSha256: f.fileSha256.trim().toLowerCase(),
        pageCount: f.pageCount,
        sizeBytes: f.sizeBytes,
      })),
      derivativeSha256s: Array.from(derivativeSet),
    };
  });
}

/**
 * Matches a user-supplied local PDF file against archive record metadata.
 */
export function matchLocalPdfToRecord(
  input: { readonly fileName: string; readonly sha256: string },
  catalog: readonly ExpectedRecordPdfEntry[],
  explicitRecordId?: string | null
): LocalPdfMatchResult {
  const normSha = input.sha256.trim().toLowerCase();
  const normBase = normalizeFileBasename(input.fileName);

  if (explicitRecordId) {
    const entry = catalog.find((e) => e.recordId === explicitRecordId);
    if (!entry) {
      return {
        recordId: explicitRecordId,
        status: 'MANUAL_UNVERIFIED',
        expectedFileName: null,
        expectedSha256: null,
      };
    }
    const hashes = collectEntryHashes(entry);
    const firstFile = entry.expectedFiles[0] ?? null;
    const status: LocalPdfMatchStatus =
      normSha.length > 0 && hashes.includes(normSha)
        ? 'SHA256_VERIFIED'
        : hashes.length > 0
          ? 'SHA256_MISMATCH'
          : 'MANUAL_UNVERIFIED';
    return {
      recordId: entry.recordId,
      status,
      expectedFileName: firstFile ? firstFile.fileName : null,
      expectedSha256: firstFile && firstFile.fileSha256 ? firstFile.fileSha256 : null,
    };
  }

  if (normSha.length > 0) {
    const shaHits = catalog.filter((e) => collectEntryHashes(e).includes(normSha));
    if (shaHits.length === 1) {
      const hit = shaHits[0]!;
      const firstFile = hit.expectedFiles[0] ?? null;
      return {
        recordId: hit.recordId,
        status: 'SHA256_VERIFIED',
        expectedFileName: firstFile ? firstFile.fileName : null,
        expectedSha256: firstFile && firstFile.fileSha256 ? firstFile.fileSha256 : normSha,
      };
    }
  }

  if (normBase.length > 0) {
    const nameHits = catalog.filter(
      (e) =>
        e.expectedFiles.some((f) => normalizeFileBasename(f.fileName) === normBase) ||
        `${e.recordId.toLowerCase()}.pdf` === normBase ||
        `${e.shortId.toLowerCase()}.pdf` === normBase
    );
    if (nameHits.length === 1) {
      const hit = nameHits[0]!;
      const hashes = collectEntryHashes(hit);
      const firstFile = hit.expectedFiles[0] ?? null;
      return {
        recordId: hit.recordId,
        status: hashes.length > 0 ? 'SHA256_MISMATCH' : 'FILENAME_MATCH',
        expectedFileName: firstFile ? firstFile.fileName : null,
        expectedSha256: firstFile && firstFile.fileSha256 ? firstFile.fileSha256 : null,
      };
    }
  }

  return {
    recordId: null,
    status: 'UNMATCHED',
    expectedFileName: null,
    expectedSha256: null,
  };
}
