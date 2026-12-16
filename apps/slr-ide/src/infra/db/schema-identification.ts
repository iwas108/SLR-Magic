import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { projectsTable } from './schema-core';

export const searchesTable = sqliteTable(
  'searches',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    sourceDb: text('source_db').notNull(),
    searchArm: text('search_arm').notNull(),
    prismaColumn: text('prisma_column').notNull(),
    platformInterface: text('platform_interface').notNull().default(''),
    searchDate: text('search_date').notNull(),
    searchString: text('search_string').notNull().default(''),
    filters: text('filters').notNull().default(''),
    hitsReported: integer('hits_reported'),
    notes: text('notes').notNull().default(''),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_searches_project').on(table.projectId, table.searchArm)]
);

export const importBatchesTable = sqliteTable(
  'import_batches',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    searchId: text('search_id')
      .notNull()
      .references(() => searchesTable.id, { onDelete: 'cascade' }),
    format: text('format').notNull(),
    fileName: text('file_name').notNull(),
    fileSha256: text('file_sha256').notNull(),
    rowsInFile: integer('rows_in_file').notNull(),
    rowsInvalid: integer('rows_invalid').notNull(),
    rowsDupWithinFile: integer('rows_dup_within_file').notNull(),
    rowsDupExisting: integer('rows_dup_existing').notNull(),
    rowsInserted: integer('rows_inserted').notNull(),
    automationRemovedCount: integer('automation_removed_count')
      .notNull()
      .default(0),
    automationRemovedReason: text('automation_removed_reason')
      .notNull()
      .default(''),
    otherRemovedCount: integer('other_removed_count').notNull().default(0),
    otherRemovedReason: text('other_removed_reason').notNull().default(''),
    isLegacy: integer('is_legacy').notNull().default(0),
    notes: text('notes').notNull().default(''),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_import_batches_project').on(table.projectId, table.createdAt),
    index('idx_import_batches_sha').on(table.projectId, table.fileSha256),
  ]
);

export const sourceRowsTable = sqliteTable(
  'source_rows',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    batchId: text('batch_id')
      .notNull()
      .references(() => importBatchesTable.id, { onDelete: 'cascade' }),
    rowIndex: integer('row_index').notNull(),
    dbRecordId: text('db_record_id'),
    rawDoi: text('raw_doi'),
    rawTitle: text('raw_title'),
    rawYear: text('raw_year'),
    rawAuthors: text('raw_authors'),
    rawRowJson: text('raw_row_json').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_source_rows_project_batch').on(
      table.projectId,
      table.batchId,
      table.rowIndex
    ),
  ]
);

export const recordsTable = sqliteTable(
  'records',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    canonicalIntoId: text('canonical_into_id'),
    primaryStudyRecordId: text('primary_study_record_id'),
    title: text('title').notNull(),
    titleNorm: text('title_norm').notNull(),
    abstract: text('abstract').notNull().default(''),
    authors: text('authors').notNull().default(''),
    year: integer('year'),
    doi: text('doi'),
    doiNorm: text('doi_norm'),
    authorKeywords: text('author_keywords').notNull().default(''),
    indexTerms: text('index_terms').notNull().default(''),
    venue: text('venue').notNull().default(''),
    documentType: text('document_type').notNull().default(''),
    dbRecordId: text('db_record_id'),
    citationCount: integer('citation_count'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_records_project_doi').on(table.projectId, table.doiNorm),
    index('idx_records_project_title').on(
      table.projectId,
      table.titleNorm,
      table.year
    ),
    index('idx_records_project_canonical').on(
      table.projectId,
      table.canonicalIntoId
    ),
    index('idx_records_project_primary_study').on(
      table.projectId,
      table.primaryStudyRecordId
    ),
  ]
);

export const recordSourcesTable = sqliteTable(
  'record_sources',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    batchId: text('batch_id')
      .notNull()
      .references(() => importBatchesTable.id, { onDelete: 'cascade' }),
    sourceRowId: text('source_row_id')
      .notNull()
      .references(() => sourceRowsTable.id, { onDelete: 'cascade' }),
    recordId: text('record_id').references(() => recordsTable.id, {
      onDelete: 'cascade',
    }),
    status: text('status').notNull(),
    matchedBy: text('matched_by'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_record_sources_project_record').on(
      table.projectId,
      table.recordId
    ),
    index('idx_record_sources_project_batch').on(
      table.projectId,
      table.batchId
    ),
    index('idx_record_sources_project_status').on(
      table.projectId,
      table.status
    ),
  ]
);

export const dedupeDecisionsTable = sqliteTable(
  'dedupe_decisions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    recordAId: text('record_a_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    recordBId: text('record_b_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    similarityScore: real('similarity_score').notNull(),
    action: text('action').notNull(),
    actor: text('actor').notNull(),
    reason: text('reason').notNull().default(''),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_dedupe_decisions_project_pair').on(
      table.projectId,
      table.recordAId,
      table.recordBId
    ),
  ]
);

export const recordTagsTable = sqliteTable(
  'record_tags',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    recordId: text('record_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    tag: text('tag').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_record_tags_project_tag').on(
      table.projectId,
      table.tag,
      table.recordId
    ),
    index('idx_record_tags_proj_rec').on(
      table.projectId,
      table.recordId
    ),
  ]
);

export const referenceDecisionsTable = sqliteTable(
  'reference_decisions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    recordId: text('record_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    sourceLabel: text('source_label').notNull(),
    stage: text('stage').notNull(),
    decision: text('decision').notNull(),
    exclusionCode: text('exclusion_code'),
    disagreementLabel: text('disagreement_label'),
    notes: text('notes').notNull().default(''),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_reference_decisions_project_record').on(
      table.projectId,
      table.recordId
    ),
  ]
);
