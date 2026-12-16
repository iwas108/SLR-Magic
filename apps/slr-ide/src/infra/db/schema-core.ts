import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const projectsTable = sqliteTable(
  'projects',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    domainContext: text('domain_context').notNull().default('general'),
    pdfishConfigJson: text('pdfish_config_json').notNull().default('{"enabled":false}'),
    hostingMode: text('hosting_mode').notNull().default('loopback'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('idx_projects_created_at').on(table.createdAt)]
);

export const protocolVersionsTable = sqliteTable(
  'protocol_versions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    semver: text('semver').notNull(),
    status: text('status').notNull(),
    parentVersionId: text('parent_version_id'),
    criteriaJson: text('criteria_json').notNull(),
    promptsJson: text('prompts_json').notNull(),
    schemasJson: text('schemas_json').notNull(),
    codebookJson: text('codebook_json').notNull(),
    consistencyRulesJson: text('consistency_rules_json').notNull().default('[]'),
    vizTemplateYaml: text('viz_template_yaml'),
    qaThresholdsJson: text('qa_thresholds_json').notNull(),
    contentSha256: text('content_sha256').notNull(),
    changeNote: text('change_note').notNull().default(''),
    createdAt: text('created_at').notNull(),
    frozenAt: text('frozen_at'),
    stageSettingsSnapshotJson: text('stage_settings_snapshot_json'),
    stageFingerprintsJson: text('stage_fingerprints_json'),
    stageInheritanceJson: text('stage_inheritance_json'),
    hashScheme: integer('hash_scheme').notNull().default(1),
  },
  (table) => [
    uniqueIndex('idx_protocol_versions_project').on(
      table.projectId,
      table.versionNumber
    ),
    index('idx_protocol_versions_status').on(table.projectId, table.status),
  ]
);

export const appSettingsTable = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const vaultTable = sqliteTable('vault', {
  id: text('id').primaryKey(),
  kdfSaltHex: text('kdf_salt_hex').notNull(),
  kdfIterations: integer('kdf_iterations').notNull(),
  verifierIvHex: text('verifier_iv_hex').notNull(),
  verifierCiphertextHex: text('verifier_ciphertext_hex').notNull(),
  verifierAuthTagHex: text('verifier_auth_tag_hex').notNull(),
  secretsIvHex: text('secrets_iv_hex').notNull(),
  secretsCiphertextHex: text('secrets_ciphertext_hex').notNull(),
  secretsAuthTagHex: text('secrets_auth_tag_hex').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const backupsTable = sqliteTable(
  'backups',
  {
    id: text('id').primaryKey(),
    trigger: text('trigger').notNull(),
    filePath: text('file_path').notNull(),
    fileSha256: text('file_sha256').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    includesPdfs: integer('includes_pdfs').notNull().default(0),
    notes: text('notes').notNull().default(''),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_backups_created_at').on(table.createdAt)]
);

export const auditEventsTable = sqliteTable(
  'audit_events',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').references(() => projectsTable.id, {
      onDelete: 'cascade',
    }),
    eventType: text('event_type').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    payloadJson: text('payload_json').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_audit_events_project').on(table.projectId, table.createdAt),
    index('idx_audit_events_type').on(table.eventType, table.createdAt),
  ]
);
