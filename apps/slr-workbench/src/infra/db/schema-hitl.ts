import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projectsTable, protocolVersionsTable } from './schema-core';

export const llmProposalsTable = sqliteTable(
  'llm_proposals',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    paperId: text('paper_id').notNull(),
    protocolVersionId: text('protocol_version_id')
      .notNull()
      .references(() => protocolVersionsTable.id, { onDelete: 'cascade' }),
    stage: integer('stage').notNull(),
    modelProfileId: text('model_profile_id').notNull(),
    runGroupId: text('run_group_id').notNull(),
    decision: text('decision'),
    rationale: text('rationale').notNull().default(''),
    extractedJson: text('extracted_json').notNull().default('{}'),
    qualityJson: text('quality_json').notNull().default('{}'),
    quoteSpansJson: text('quote_spans_json').notNull().default('[]'),
    groundingStatus: text('grounding_status').notNull().default('UNVERIFIED'),
    schemaValid: integer('schema_valid').notNull().default(0),
    tokenUsageJson: text('token_usage_json').notNull().default('{}'),
    costUsd: real('cost_usd').notNull().default(0),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_llm_proposals_run_group').on(
      table.projectId,
      table.protocolVersionId,
      table.stage,
      table.runGroupId
    ),
    index('idx_llm_proposals_paper').on(table.projectId, table.paperId),
  ]
);

export const hitlDecisionsTable = sqliteTable(
  'hitl_decisions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    paperId: text('paper_id').notNull(),
    protocolVersionId: text('protocol_version_id')
      .notNull()
      .references(() => protocolVersionsTable.id, { onDelete: 'cascade' }),
    reviewerId: text('reviewer_id').notNull(),
    track: text('track').notNull(),
    stage: integer('stage').notNull(),
    decision: text('decision').notNull(),
    rationale: text('rationale').notNull().default(''),
    extractedJson: text('extracted_json').notNull().default('{}'),
    qualityJson: text('quality_json').notNull().default('{}'),
    verifiedQuotesJson: text('verified_quotes_json').notNull().default('[]'),
    provenanceBadge: text('provenance_badge').notNull(),
    signedAt: text('signed_at').notNull(),
  },
  (table) => [
    index('idx_hitl_decisions_stage').on(
      table.projectId,
      table.protocolVersionId,
      table.stage
    ),
    index('idx_hitl_decisions_paper').on(table.projectId, table.paperId),
  ]
);

export const modelConsistencyRunsTable = sqliteTable(
  'model_consistency_runs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    protocolVersionId: text('protocol_version_id')
      .notNull()
      .references(() => protocolVersionsTable.id, { onDelete: 'cascade' }),
    stage: integer('stage').notNull(),
    runGroupId: text('run_group_id').notNull(),
    modelProfileIdsJson: text('model_profile_ids_json').notNull(),
    fleissKappa: real('fleiss_kappa'),
    krippendorffAlpha: real('krippendorff_alpha'),
    percentAgreement: real('percent_agreement').notNull(),
    quoteGroundingRate: real('quote_grounding_rate').notNull(),
    summaryJson: text('summary_json').notNull().default('{}'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_model_consistency_runs_stage').on(
      table.projectId,
      table.protocolVersionId,
      table.stage
    ),
  ]
);
