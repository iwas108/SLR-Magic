import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { projectsTable } from './schema-core';
import { recordsTable } from './schema-identification';

export const filesTable = sqliteTable(
  'files',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    recordId: text('record_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    relativePath: text('relative_path').notNull(),
    fileName: text('file_name').notNull(),
    fileSha256: text('file_sha256').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    pageCount: integer('page_count'),
    matchedBy: text('matched_by').notNull(),
    createdAt: text('created_at').notNull(),
    deletedAt: text('deleted_at'),
  },
  (table) => [
    index('idx_files_project_record').on(table.projectId, table.recordId),
    index('idx_files_project_sha').on(table.projectId, table.fileSha256),
    index('idx_files_project_record_created').on(
      table.projectId,
      table.recordId,
      table.createdAt
    ),
    index('idx_files_project_deleted').on(table.projectId, table.deletedAt),
  ]
);

export const fileTextsTable = sqliteTable(
  'file_texts',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    fileId: text('file_id')
      .notNull()
      .references(() => filesTable.id, { onDelete: 'cascade' }),
    pageNumber: integer('page_number').notNull(),
    textRaw: text('text_raw').notNull(),
    textNorm: text('text_norm').notNull(),
    extractorVersion: integer('extractor_version').notNull().default(1),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_file_texts_project_file_ver').on(
      table.projectId,
      table.fileId,
      table.pageNumber,
      table.extractorVersion
    ),
  ]
);

export const retrievalEventsTable = sqliteTable(
  'retrieval_events',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    recordId: text('record_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    status: text('status').notNull(),
    source: text('source').notNull(),
    notRetrievedReason: text('not_retrieved_reason'),
    fileId: text('file_id').references(() => filesTable.id, {
      onDelete: 'set null',
    }),
    detailJson: text('detail_json').notNull().default('{}'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_retrieval_events_project_record').on(
      table.projectId,
      table.recordId,
      table.createdAt
    ),
    index('idx_retrieval_events_project_record_status').on(
      table.projectId,
      table.recordId,
      table.status
    ),
  ]
);

export const fileChecksTable = sqliteTable(
  'file_checks',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    fileId: text('file_id')
      .notNull()
      .references(() => filesTable.id, { onDelete: 'cascade' }),
    status: text('status').notNull(),
    reasonsJson: text('reasons_json').notNull().default('[]'),
    titleSimilarity: real('title_similarity').notNull().default(0),
    matchedRule: text('matched_rule').notNull().default('NONE'),
    settingsJson: text('settings_json').notNull().default('{}'),
    settingsHash: text('settings_hash').notNull().default(''),
    checkedAt: text('checked_at').notNull(),
  },
  (table) => [
    index('idx_file_checks_project_file').on(table.projectId, table.fileId),
    index('idx_file_checks_project_status').on(table.projectId, table.status),
  ]
);

export const fileCheckDecisionsTable = sqliteTable(
  'file_check_decisions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    fileId: text('file_id')
      .notNull()
      .references(() => filesTable.id, { onDelete: 'cascade' }),
    action: text('action').notNull(),
    note: text('note').notNull().default(''),
    actor: text('actor').notNull().default('HUMAN'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_file_check_decisions_project_file').on(
      table.projectId,
      table.fileId,
      table.createdAt
    ),
  ]
);

export const unpaywallCacheTable = sqliteTable('unpaywall_cache', {
  doi: text('doi').primaryKey(),
  isOa: integer('is_oa').notNull(),
  oaUrl: text('oa_url'),
  responseJson: text('response_json'),
  cachedAt: text('cached_at').notNull(),
});
