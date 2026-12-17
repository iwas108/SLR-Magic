import { z } from 'zod';

export const DistributionScopeSchema = z.enum([
  'PUBLICATION_SAFE',
  'INTERNAL_ONLY_CONTAINS_PDFS',
]);

export type DistributionScope = z.infer<typeof DistributionScopeSchema>;

export const EmbeddedPdfEntrySchema = z.object({
  paperId: z.string().min(1),
  entryPath: z.string().regex(/^pdfs\/[A-Za-z0-9._-]+\.pdf$/),
  fileName: z.string().min(1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sizeBytes: z.number().int().positive(),
});

export type EmbeddedPdfEntry = z.infer<typeof EmbeddedPdfEntrySchema>;

export const SlrContainerFormatSchema = z.enum([
  'slr-review',
  'slr-viewer',
  'slr-archive',
]);

export type SlrContainerFormat = z.infer<typeof SlrContainerFormatSchema>;

export const SlrContainerManifestV2Schema = z.object({
  schemaVersion: z.literal('2.0.0'),
  containerVersion: z.literal('1.0.0'),
  format: SlrContainerFormatSchema,
  distributionScope: DistributionScopeSchema,
  payloadFile: z.literal('payload.json'),
  payloadSha256: z.string().regex(/^[a-f0-9]{64}$/),
  pdfCount: z.number().int().nonnegative(),
  totalPdfBytes: z.number().int().nonnegative(),
  pdfs: z.array(EmbeddedPdfEntrySchema).default([]),
  createdAt: z.string().min(1),
});

export type SlrContainerManifestV2 = z.infer<typeof SlrContainerManifestV2Schema>;

/** Detects PKZIP local/empty/spanned header (`PK\x03\x04` or `PK\x05\x06`). */
export function isZipMagicBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05)
  );
}

/** Detects GZIP magic header (`0x1F 0x8B`). */
export function isGzipMagicBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/** Detects `%PDF-` header. */
export function isPdfMagicBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

/** Returns true if a bundle payload declares internal embedded PDFs. */
export function hasEmbeddedPdfsMeta(
  payload:
    | {
        readonly distributionScope?: string;
        readonly embeddedPdfs?: readonly unknown[];
      }
    | null
    | undefined,
): boolean {
  if (!payload) return false;
  if (payload.distributionScope === 'INTERNAL_ONLY_CONTAINS_PDFS') return true;
  return Array.isArray(payload.embeddedPdfs) && payload.embeddedPdfs.length > 0;
}

/** Returns a shallow clone stripped of embedded PDF metadata and marked publication-safe. */
export function stripEmbeddedPdfFields<T extends Record<string, unknown>>(payload: T): T {
  const clone: Record<string, unknown> = { ...payload };
  delete clone.embeddedPdfs;
  clone.distributionScope = 'PUBLICATION_SAFE';
  return clone as T;
}
