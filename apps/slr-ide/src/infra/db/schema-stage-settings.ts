import {
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { projectsTable } from './schema-core';

export const projectStageSettingsTable = sqliteTable(
  'project_stage_settings',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    stageGroup: text('stage_group').notNull(),
    version: integer('version').notNull(),
    modelId: text('model_id').notNull(),
    serviceTier: text('service_tier').notNull(),
    thinkingLevel: text('thinking_level').notNull(),
    maxOutputTokens: integer('max_output_tokens').notNull(),
    stream: integer('stream', { mode: 'boolean' }).notNull().default(false),
    changedBy: text('changed_by').notNull().default('researcher'),
    changeReason: text('change_reason'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_project_stage_settings_unique').on(
      table.projectId,
      table.stageGroup,
      table.version
    ),
  ]
);
