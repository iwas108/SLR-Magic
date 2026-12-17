import {
  index,
  integer,
  real,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';
import { projectsTable } from './schema-core';
import { stageResultsTable } from './schema-screening';

export const quoteVerificationsTable = sqliteTable(
  'quote_verifications',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    stageResultId: text('stage_result_id')
      .notNull()
      .references(() => stageResultsTable.id, { onDelete: 'cascade' }),
    criterionCode: text('criterion_code').notNull(),
    quoteIndex: integer('quote_index').notNull(),
    verifierVersion: integer('verifier_version').notNull(),
    extractorVersion: integer('extractor_version').notNull(),
    matchType: text('match_type').notNull(),
    quoteVerified: integer('quote_verified').notNull(),
    similarityScore: real('similarity_score').notNull(),
    page: integer('page'),
    matchStart: integer('match_start'),
    matchEnd: integer('match_end'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_quote_verifications_project_stage_result').on(
      table.projectId,
      table.stageResultId,
      table.verifierVersion
    ),
    index('idx_quote_verifications_lookup').on(
      table.projectId,
      table.stageResultId,
      table.criterionCode,
      table.quoteIndex,
      table.verifierVersion
    ),
    index('idx_quote_verifications_scope').on(
      table.projectId,
      table.verifierVersion
    ),
  ]
);
