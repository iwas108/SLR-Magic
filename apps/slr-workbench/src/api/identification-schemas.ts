import { z } from 'zod';

export const SourceDbEnum = z.string().trim().min(1).max(120);

export const SearchArmEnum = z.enum([
  'S1',
  'S2',
  'GS1',
  'GS2',
  'REVIEW_SEEDS',
  'BACKWARD_CITATION',
  'FORWARD_CITATION',
  'MANUAL',
  'OTHER',
]);

export const ImportFormatEnum = z.enum([
  'SCOPUS_CSV',
  'IEEE_CSV',
  'CAB_CSV',
  'RIS',
  'BIBTEX',
  'ZOTERO_CSV',
  'GENERIC_CSV',
  'V1_IMPORT',
]);

export const CsvColumnMappingSchema = z.object({
  title: z.string().nullable().optional(),
  abstract: z.string().nullable().optional(),
  authors: z.string().nullable().optional(),
  year: z.string().nullable().optional(),
  doi: z.string().nullable().optional(),
  authorKeywords: z.string().nullable().optional(),
  indexTerms: z.string().nullable().optional(),
  venue: z.string().nullable().optional(),
  documentType: z.string().nullable().optional(),
  dbRecordId: z.string().nullable().optional(),
  citationCount: z.string().nullable().optional(),
});

export const PostIdentificationSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create_search'),
    sourceDb: SourceDbEnum,
    searchArm: SearchArmEnum,
    platformInterface: z.string().optional(),
    searchDate: z.string(),
    searchString: z.string().optional(),
    filters: z.string().optional(),
    hitsReported: z.number().int().nullable().optional(),
    notes: z.string().optional(),
  }),
  z.object({
    action: z.literal('preview_file'),
    fileName: z.string(),
    fileContent: z.string(),
    formatHint: ImportFormatEnum.optional(),
  }),
  z.object({
    action: z.literal('import_batch'),
    searchId: z.string(),
    fileName: z.string(),
    fileContent: z.string(),
    format: ImportFormatEnum.optional(),
    columnMapping: CsvColumnMappingSchema.optional(),
    automationRemovedCount: z.number().int().optional(),
    automationRemovedReason: z.string().optional(),
    removedAutomationContent: z.string().optional(),
    otherRemovedCount: z.number().int().optional(),
    otherRemovedReason: z.string().optional(),
    notes: z.string().optional(),
  }),
  z.object({
    action: z.literal('create_manual_record'),
    searchId: z.string().optional(),
    searchArm: SearchArmEnum.optional(),
    title: z.string(),
    authors: z.string().optional(),
    year: z.string().optional(),
    doi: z.string().optional(),
    abstract: z.string().optional(),
    venue: z.string().optional(),
    documentType: z.string().optional(),
    authorKeywords: z.string().optional(),
  }),
  z.object({
    action: z.literal('resolve_duplicate'),
    recordAId: z.string(),
    recordBId: z.string(),
    decisionAction: z.enum(['MERGE_B_INTO_A', 'MERGE_A_INTO_B', 'KEEP_SEPARATE', 'SPLIT']),
    reason: z.string(),
  }),
  z.object({
    action: z.literal('check_duplicates'),
    threshold: z.number().min(0.5).max(1.0).optional(),
    batchSize: z.number().int().positive().optional(),
    async: z.boolean().optional(),
  }),
]);

export const PostRecordsSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('toggle_tag'),
    recordId: z.string(),
    tag: z.string(),
  }),
  z.object({
    action: z.literal('link_companion'),
    recordId: z.string(),
    primaryStudyRecordId: z.string(),
    note: z.string(),
    confirmRemoveFromPilot: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('unlink_companion'),
    recordId: z.string(),
  }),
  z.object({
    action: z.literal('get_study_grouping_detail'),
    recordId: z.string(),
  }),
  z.object({
    action: z.literal('update_doi'),
    recordId: z.string().min(1),
    doi: z.string(),
  }),
  z.object({
    action: z.literal('resolve_missing_dois'),
    limit: z.number().int().min(1).max(50).optional(),
  }),
]);
