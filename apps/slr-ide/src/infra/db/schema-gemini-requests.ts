import { index, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projectsTable } from './schema-core';

export const geminiRequestsTable = sqliteTable(
  'gemini_requests',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').references(() => projectsTable.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    payloadJson: text('payload_json').notNull(),
    status: text('status').notNull(),
    resultJson: text('result_json'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    createdAt: text('created_at').notNull(),
    startedAt: text('started_at'),
    finishedAt: text('finished_at'),
    claimedBy: text('claimed_by'),
    claimedAt: text('claimed_at'),
  },
  (table) => [
    index('idx_gemini_requests_status').on(table.status, table.createdAt),
    index('idx_gemini_requests_project').on(table.projectId, table.createdAt),
  ]
);
