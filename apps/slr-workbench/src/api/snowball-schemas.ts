import { z } from 'zod';

export const snowballImportBodySchema = z.object({
  action: z.literal('IMPORT').default('IMPORT'),
  seedRecordId: z.string().min(1, 'Seed record ID is required'),
  direction: z.enum(['BACKWARD', 'FORWARD']),
  fileName: z.string().min(1, 'File name is required'),
  fileContent: z.string().min(1, 'File content cannot be empty'),
  format: z
    .enum([
      'SCOPUS_CSV',
      'IEEE_CSV',
      'CAB_CSV',
      'ZOTERO_CSV',
      'GENERIC_CSV',
      'RIS',
      'BIBTEX',
    ])
    .optional(),
  notes: z.string().optional(),
});

export const snowballLinkBulkImportsSchema = z.object({
  action: z.literal('LINK_BULK_IMPORTS'),
  assignments: z
    .array(
      z.object({
        batchId: z.string().min(1, 'Batch ID is required'),
        direction: z.enum(['BACKWARD', 'FORWARD']),
      })
    )
    .min(1, 'At least one import batch assignment is required'),
  seedSelectionMode: z
    .enum(['ALL_WITH_DOI', 'EXPLICIT_IDS'])
    .default('ALL_WITH_DOI'),
  seedRecordIds: z.array(z.string().min(1)).optional(),
  notes: z.string().optional(),
});

export const snowballAddSeedNoteSchema = z.object({
  action: z.literal('ADD_SEED_NOTE'),
  seedRecordId: z.string().min(1, 'Seed record ID is required'),
  note: z
    .string()
    .trim()
    .min(1, 'Note cannot be empty')
    .max(2000, 'Note must be at most 2000 characters'),
});

export const snowballFetchSecondSourceSchema = z.object({
  action: z.literal('FETCH_SECOND_SOURCE'),
  seedRecordIds: z.array(z.string().min(1)).optional(),
  enableProtocol8Filter: z.boolean().optional(),
  sources: z.array(z.enum(['OPENCITATIONS', 'SEMANTIC_SCHOLAR', 'OPENALEX'])).optional(),
  async: z.boolean().optional(),
});

export const snowballImportSecondSourceSchema = z.object({
  action: z.literal('IMPORT_SECOND_SOURCE'),
  fetchRunId: z.string().min(1, 'Fetch run ID is required'),
});

export const snowballActionBodySchema = z.discriminatedUnion('action', [
  snowballImportBodySchema,
  z.object({
    action: z.literal('CLOSE_ITERATION'),
  }),
  z.object({
    action: z.literal('OPEN_NEXT_ITERATION'),
  }),
  snowballLinkBulkImportsSchema,
  snowballAddSeedNoteSchema,
  snowballFetchSecondSourceSchema,
  snowballImportSecondSourceSchema,
]);

export type SnowballImportBody = z.infer<typeof snowballImportBodySchema>;
export type SnowballActionBody = z.infer<typeof snowballActionBodySchema>;

export const snowballExportQuerySchema = z.object({
  type: z.enum(['links', 'prisma']).default('links'),
});

export type SnowballExportQuery = z.infer<typeof snowballExportQuerySchema>;
