import {
  index,
  integer,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';
import { projectsTable } from './schema-core';
import { recordsTable } from './schema-identification';

export const codingRecordsTable = sqliteTable(
  'coding_records',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    recordId: text('record_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    protocolVersionId: text('protocol_version_id'),
    coderType: text('coder_type').notNull(),
    coderId: text('coder_id').notNull(),
    codebookVersion: text('codebook_version').notNull(),
    codebookSha256: text('codebook_sha256').notNull(),
    promptTemplateId: text('prompt_template_id').notNull(),
    promptHash: text('prompt_hash').notNull(),
    llmAuditLogId: text('llm_audit_log_id'),
    payloadJson: text('payload_json').notNull(),
    validationJson: text('validation_json').notNull(),
    derivedJson: text('derived_json').notNull(),
    status: text('status').notNull(),
    codingRole: text('coding_role'),
    supersededBy: text('superseded_by'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_coding_records_project').on(table.projectId),
    index('idx_coding_records_record').on(table.projectId, table.recordId),
    index('idx_coding_records_status').on(table.projectId, table.status),
    index('idx_coding_records_role').on(table.projectId, table.recordId, table.codingRole),
  ]
);

export const protocolAmendmentsTable = sqliteTable(
  'protocol_amendments',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    fromProtocolVersion: text('from_protocol_version').notNull(),
    toProtocolVersion: text('to_protocol_version').notNull(),
    fieldId: text('field_id').notNull(),
    fromCode: text('from_code').notNull(),
    newCode: text('new_code').notNull(),
    newLabel: text('new_label').notNull(),
    rationale: text('rationale').notNull(),
    author: text('author').notNull().default('human'),
    affectedRecordsCount: integer('affected_records_count').notNull().default(0),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_protocol_amendments_project').on(table.projectId),
  ]
);
