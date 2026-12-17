import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projectsTable } from './schema-core';
import { runsTable } from './schema-screening';

export const batchJobsTable = sqliteTable(
  'batch_jobs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    runId: text('run_id')
      .notNull()
      .references(() => runsTable.id, { onDelete: 'cascade' }),
    batchName: text('batch_name'),
    stage: text('stage').notNull(),
    state: text('state').notNull(),
    inputFileName: text('input_file_name'),
    outputFileName: text('output_file_name'),
    uploadedPdfFilesJson: text('uploaded_pdf_files_json').notNull().default('[]'),
    requestCount: integer('request_count').notNull().default(0),
    succeededCount: integer('succeeded_count').notNull().default(0),
    failedCount: integer('failed_count').notNull().default(0),
    submittedAt: text('submitted_at'),
    completedAt: text('completed_at'),
    lastPolledAt: text('last_polled_at'),
    errorMessage: text('error_message'),
    filesDeletedAt: text('files_deleted_at'),
    submissionProgressJson: text('submission_progress_json'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_batch_jobs_project_run').on(table.projectId, table.runId, table.state),
  ]
);
