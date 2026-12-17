import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projectsTable } from './schema-core';
import { recordsTable } from './schema-identification';
import { filesTable } from './schema-fulltext';

export const fileDerivativesTable = sqliteTable(
  'file_derivatives',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    recordId: text('record_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    originalFileId: text('original_file_id')
      .notNull()
      .references(() => filesTable.id, { onDelete: 'cascade' }),
    originalSha256: text('original_sha256').notNull(),
    derivedSha256: text('derived_sha256'),
    derivedRelPath: text('derived_rel_path'),
    originalSizeBytes: integer('original_size_bytes').notNull(),
    derivedSizeBytes: integer('derived_size_bytes'),
    pageCount: integer('page_count').notNull(),
    method: text('method').notNull(),
    ladderRung: text('ladder_rung'),
    paramsJson: text('params_json').notNull().default('{}'),
    toolVersionsJson: text('tool_versions_json').notNull().default('{}'),
    validationJson: text('validation_json').notNull().default('{}'),
    status: text('status').notNull(),
    confirmedBy: text('confirmed_by'),
    confirmedAt: text('confirmed_at'),
    rejectionReason: text('rejection_reason'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_file_derivatives_project_file').on(
      table.projectId,
      table.originalFileId,
      table.createdAt
    ),
    index('idx_file_derivatives_project_record_status').on(
      table.projectId,
      table.recordId,
      table.status
    ),
  ]
);
