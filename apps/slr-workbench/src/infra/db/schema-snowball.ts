import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projectsTable } from './schema-core';
import {
  importBatchesTable,
  recordsTable,
  sourceRowsTable,
} from './schema-identification';

export const snowballIterationsTable = sqliteTable(
  'snowball_iterations',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    iterationNumber: integer('iteration_number').notNull(),
    direction: text('direction').notNull(), // 'BACKWARD' | 'FORWARD'
    batchId: text('batch_id')
      .notNull()
      .references(() => importBatchesTable.id, { onDelete: 'cascade' }),
    notes: text('notes').notNull().default(''),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_snowball_iterations_project').on(
      table.projectId,
      table.iterationNumber
    ),
  ]
);

export const snowballLinksTable = sqliteTable(
  'snowball_links',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    iterationId: text('iteration_id')
      .notNull()
      .references(() => snowballIterationsTable.id, { onDelete: 'cascade' }),
    seedRecordId: text('seed_record_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    foundRecordId: text('found_record_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    direction: text('direction').notNull(), // 'BACKWARD' | 'FORWARD'
    sourceRowId: text('source_row_id')
      .notNull()
      .references(() => sourceRowsTable.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_snowball_links_project_seed').on(
      table.projectId,
      table.seedRecordId
    ),
    index('idx_snowball_links_project_found').on(
      table.projectId,
      table.foundRecordId
    ),
  ]
);

export const snowballSeedChasesTable = sqliteTable(
  'snowball_seed_chases',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    iterationNumber: integer('iteration_number').notNull(),
    seedRecordId: text('seed_record_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    direction: text('direction').notNull(),
    batchId: text('batch_id')
      .notNull()
      .references(() => importBatchesTable.id, { onDelete: 'cascade' }),
    chasedDate: text('chased_date').notNull(),
    notes: text('notes').notNull().default(''),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_snowball_seed_chases_project_seed').on(
      table.projectId,
      table.seedRecordId
    ),
    index('idx_snowball_seed_chases_project_batch').on(
      table.projectId,
      table.batchId
    ),
  ]
);

export const snowballSeedNotesTable = sqliteTable(
  'snowball_seed_notes',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    seedRecordId: text('seed_record_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    note: text('note').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_snowball_seed_notes_project_seed').on(
      table.projectId,
      table.seedRecordId,
      table.createdAt
    ),
  ]
);

export const snowballFetchRunsTable = sqliteTable(
  'snowball_fetch_runs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    iterationNumber: integer('iteration_number').notNull(),
    fetchDate: text('fetch_date').notNull(),
    seedRecordIdsJson: text('seed_record_ids_json').notNull(),
    status: text('status').notNull(),
    previewJson: text('preview_json').notNull(),
    importedBatchIdsJson: text('imported_batch_ids_json'),
    importedAt: text('imported_at'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_snowball_fetch_runs_project').on(
      table.projectId,
      table.createdAt
    ),
  ]
);

export const snowballRawResponsesTable = sqliteTable(
  'snowball_raw_responses',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    fetchRunId: text('fetch_run_id')
      .notNull()
      .references(() => snowballFetchRunsTable.id, { onDelete: 'cascade' }),
    seedRecordId: text('seed_record_id'),
    seedDoi: text('seed_doi'),
    source: text('source').notNull(),
    direction: text('direction').notNull(),
    requestUrl: text('request_url').notNull(),
    httpStatus: integer('http_status').notNull(),
    rawBodyJson: text('raw_body_json').notNull(),
    fetchDate: text('fetch_date').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_snowball_raw_responses_run').on(
      table.projectId,
      table.fetchRunId
    ),
    index('idx_snowball_raw_responses_seed').on(
      table.projectId,
      table.seedRecordId,
      table.source,
      table.direction
    ),
  ]
);
