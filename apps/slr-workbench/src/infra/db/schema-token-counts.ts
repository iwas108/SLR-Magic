import {
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { projectsTable } from './schema-core';
import { recordsTable } from './schema-identification';

export const tokenCountsTable = sqliteTable(
  'token_counts',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    modelId: text('model_id').notNull(),
    stage: text('stage').notNull(),
    recordId: text('record_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    promptSha256: text('prompt_sha256').notNull(),
    inputTokens: integer('input_tokens').notNull(),
    countedAt: text('counted_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_token_counts_cache').on(
      table.projectId,
      table.modelId,
      table.stage,
      table.recordId,
      table.promptSha256
    ),
  ]
);
