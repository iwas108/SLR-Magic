import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { projectsTable } from './schema-core';
import { recordsTable } from './schema-identification';

export const samplesTable = sqliteTable(
  'samples',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    sampleType: text('sample_type').notNull(),
    stage: text('stage').notNull(),
    seed: text('seed').notNull(),
    targetSize: integer('target_size').notNull(),
    populationSize: integer('population_size').notNull(),
    poolScope: text('pool_scope'),
    poolFrozenAt: text('pool_frozen_at'),
    supersededAt: text('superseded_at'),
    supersededReason: text('superseded_reason'),
    supersededByDecision: text('superseded_by_decision'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_samples_project').on(
      table.projectId,
      table.sampleType,
      table.createdAt
    ),
  ]
);

export const sampleMembersTable = sqliteTable(
  'sample_members',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    sampleId: text('sample_id')
      .notNull()
      .references(() => samplesTable.id, { onDelete: 'cascade' }),
    recordId: text('record_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    sampleOrder: integer('sample_order').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_sample_members_project_sample').on(
      table.projectId,
      table.sampleId,
      table.sampleOrder
    ),
  ]
);
