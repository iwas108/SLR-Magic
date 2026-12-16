import { z } from 'zod';

export const PDFISH_MAX_FILE_SIZE_MB = 250;
export const PDFISH_MAX_TOTAL_MULTIPLIER = 2;

export const PdfishConfigSchema = z.object({
  enabled: z.boolean().default(false),
  baseUrl: z.string().url().optional(),
  apiKeyVaultKey: z.string().min(1).optional(),
  maxFileSizeMb: z.number().min(1).max(PDFISH_MAX_FILE_SIZE_MB).default(50),
  maxTotalMultiplier: z.number().min(1).max(PDFISH_MAX_TOTAL_MULTIPLIER).default(2),
  timeoutMs: z.number().int().min(1000).max(300000).default(30000),
});

export type PdfishConfig = z.infer<typeof PdfishConfigSchema>;

export const PdfishBatchItemSchema = z.object({
  paperId: z.string().min(1),
  doi: z.string().nullable().optional(),
  title: z.string().min(1),
  url: z.string().url().optional(),
});

export const PdfishBatchRequestSchema = z.object({
  projectId: z.string().min(1),
  batchId: z.string().min(1),
  items: z.array(PdfishBatchItemSchema).min(1),
});

export type PdfishBatchRequest = z.infer<typeof PdfishBatchRequestSchema>;

export const PdfishBatchStatusSchema = z.object({
  projectId: z.string().min(1),
  batchId: z.string().min(1),
  status: z.enum(['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED']),
  items: z.array(
    z.object({
      paperId: z.string().min(1),
      status: z.enum(['PENDING', 'DOWNLOADED', 'FAILED']),
      downloadUrl: z.string().optional(),
      sha256: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
      sizeBytes: z.number().int().nonnegative().optional(),
      error: z.string().optional(),
    })
  ),
});

export type PdfishBatchStatus = z.infer<typeof PdfishBatchStatusSchema>;

export function isPdfHeaderValid(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 5) return false;
  return (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}
