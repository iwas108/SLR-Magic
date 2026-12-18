import { z } from 'zod';

export const reportingExportQuerySchema = z.object({
  type: z.enum([
    'screening_long',
    'evidence_quotes',
    'methods_log',
    'stage1_decisions',
    'stage2_decisions',
    'stage3_decisions',
    'quality_appraisal',
    'search_and_import_log',
    'deduplication_log',
    'rmn_synthesis',
    'validation_results',
    'coding_wide',
    'coding_long',
    'evidence_supplement',
    'coding_agreement',
    'independent_core_agreement',
    'independent_core_summary',
    'included_studies',
    'fulltext_exclusions',
    'retrieval_log',
    'prisma_counts_csv',
    'prisma_counts_json',
    'decisions_log',
    'protocol_files',
    'prisma_checklist_md',
    'prisma_checklist_csv',
    'table1_markdown',
    'table1_csv',
    'included_studies_ris',
    'included_studies_csl_json',
  ]),
});

export type ReportingExportQuery = z.infer<typeof reportingExportQuerySchema>;
