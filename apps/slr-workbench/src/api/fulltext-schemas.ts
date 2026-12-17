import { z } from 'zod';

export const NotRetrievedReasonEnum = z.enum([
  'NO_ACCESS',
  'BROKEN_DOI',
  'RETRACTED',
  'UNLOCATABLE',
  'OTHER',
]);

export const PostFullTextsActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('attach_manual'),
    recordId: z.string().min(1),
    fileName: z.string().min(1),
    rawContent: z.string().min(1),
    async: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('bulk_match_folder'),
    folderPath: z.string().min(1),
    previewOnly: z.boolean().optional(),
    async: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('mark_not_retrieved'),
    recordId: z.string().min(1),
    reason: NotRetrievedReasonEnum,
    notes: z.string().optional(),
  }),
  z.object({
    action: z.literal('lookup_unpaywall'),
    recordId: z.string().min(1),
    contactEmail: z.string().optional(),
    async: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('update_unpaywall_config'),
    enabled: z.boolean(),
    contactEmail: z.string(),
  }),
  z.object({
    action: z.literal('decide_file'),
    fileId: z.string().min(1),
    decision: z.enum(['CONFIRM', 'REPLACE', 'REJECT']),
    note: z.string().optional(),
  }),
  z.object({
    action: z.literal('delete_file'),
    fileId: z.string().min(1),
  }),
  z.object({
    action: z.literal('accept_proposals'),
    folderPath: z.string().min(1),
    methodFilter: z.enum(['ALL', 'DOI', 'TITLE_SIMILARITY']).optional(),
    proposals: z
      .array(
        z.object({
          fileName: z.string().min(1),
          recordId: z.string().min(1),
          matchedBy: z
            .enum([
              'MANUAL',
              'RECORD_ID_FILENAME',
              'FILENAME_DOI',
              'METADATA_DOI',
              'PAGE1_DOI',
              'FIRST_TWO_PAGES_DOI',
              'TITLE_SIMILARITY',
              'UNPAYWALL_OA',
              'PDFISH_RECORD_ID',
              'V1_IMPORT',
            ])
            .optional(),
        })
      )
      .optional(),
    async: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('rescan_record_folder'),
    recordId: z.string().min(1),
    folderPath: z.string().optional(),
    async: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('batch_unpaywall'),
    contactEmail: z.string().optional(),
    limit: z.number().int().positive().optional(),
    delayMs: z.number().int().nonnegative().optional(),
    excludeRecordIds: z.array(z.string()).optional(),
    async: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('run_checks'),
    fileId: z.string().min(1).optional(),
    async: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('rerun_all_checks'),
    async: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('preview_pdfish'),
    baseUrl: z.string().optional(),
    batchId: z.string().optional(),
    async: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('import_pdfish'),
    recordIds: z.array(z.string().min(1)).min(1),
    baseUrl: z.string().optional(),
    batchId: z.string().optional(),
    async: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('lookup_pdfish'),
    recordId: z.string().min(1),
    baseUrl: z.string().optional(),
    async: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('test_pdfish'),
    baseUrl: z.string().optional(),
    async: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('update_record_doi'),
    recordId: z.string().min(1),
    doi: z.string(),
  }),
  z.object({
    action: z.literal('update_pdfish_config'),
    enabled: z.boolean(),
    baseUrl: z.string(),
    batchId: z.string().optional(),
  }),
  z.object({
    action: z.literal('push_pdfish_queue'),
    uniqueFolderId: z.string().min(1),
    syncMode: z.enum(['replace_sought', 'merge']).optional(),
    baseUrl: z.string().optional(),
    async: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('reextract_v3'),
    limit: z.number().int().positive().optional(),
    async: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('bulk_confirm_ok'),
  }),
]);

export type PostFullTextsAction = z.infer<typeof PostFullTextsActionSchema>;
