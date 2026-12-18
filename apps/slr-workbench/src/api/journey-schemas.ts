import { z } from 'zod';

export const journeyQuerySchema = z.object({
  view: z.enum(['flow', 'records', 'sources', 'diff', 'export', 'dossier']).optional(),
  recordId: z.string().min(1).optional(),
  sourceRowId: z.string().min(1).optional(),
  protocolVersionId: z.string().min(1).optional(),
  compareProtocolVersionId: z.string().min(1).optional(),
  format: z.enum(['csv', 'json', 'md']).optional(),
  arm: z.enum(['ALL', 'DATABASES', 'OTHER_METHODS']).optional(),
  scope: z.enum(['canonical', 'all_with_dupes', 'sources']).optional(),
  bucket: z.string().min(1).optional(),
  sourceDb: z.string().min(1).optional(),
  exclusionCode: z.string().min(1).optional(),
  actor: z.string().min(1).optional(),
  qaBand: z.string().min(1).optional(),
  codingStatus: z.string().min(1).optional(),
  tag: z.string().min(1).optional(),
  status: z.string().min(1).optional(),
  batchId: z.string().min(1).optional(),
  q: z.string().optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(10).max(200).optional(),
});
