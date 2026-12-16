import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { projectsTable, protocolVersionsTable } from './schema-core';
import { recordsTable } from './schema-identification';

export const modelSpecsTable = sqliteTable(
  'model_specs',
  {
    id: text('id').primaryKey(),
    modelId: text('model_id').notNull(),
    version: integer('version').notNull(),
    allowedThinkingLevelsJson: text('allowed_thinking_levels_json'),
    defaultThinkingLevel: text('default_thinking_level'),
    thinkingMode: text('thinking_mode').notNull().default('levels'),
    flexSupported: text('flex_supported').notNull(),
    outputAllowanceTokens: integer('output_allowance_tokens').notNull(),
    streamingOutputTokenLimit: integer('streaming_output_token_limit'),
    thinkingAllowanceByLevelJson: text('thinking_allowance_by_level_json').notNull(),
    sourceUrl: text('source_url').notNull(),
    retrievedAt: text('retrieved_at').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_model_specs_model_version').on(table.modelId, table.version),
  ]
);

export const modelPricesTable = sqliteTable(
  'model_prices',
  {
    modelId: text('model_id').notNull(),
    tier: text('tier').notNull(),
    effectiveFrom: text('effective_from').notNull(),
    inputUsdPerMtok: real('input_usd_per_mtok').notNull(),
    outputUsdPerMtok: real('output_usd_per_mtok').notNull(),
    cachedInputUsdPerMtok: real('cached_input_usd_per_mtok'),
    tier2ThresholdTokens: integer('tier2_threshold_tokens'),
    tier2InputUsdPerMtok: real('tier2_input_usd_per_mtok'),
    tier2OutputUsdPerMtok: real('tier2_output_usd_per_mtok'),
    tier2CachedInputUsdPerMtok: real('tier2_cached_input_usd_per_mtok'),
    sourceUrl: text('source_url').notNull(),
    retrievedAt: text('retrieved_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.modelId, table.tier, table.effectiveFrom] }),
  ]
);

export const runsTable = sqliteTable(
  'runs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    protocolVersionId: text('protocol_version_id')
      .notNull()
      .references(() => protocolVersionsTable.id, { onDelete: 'cascade' }),
    stage: text('stage').notNull(),
    runKind: text('run_kind').notNull(),
    provider: text('provider').notNull(),
    modelId: text('model_id').notNull(),
    thinkingLevel: text('thinking_level').notNull(),
    temperature: real('temperature'),
    serviceTier: text('service_tier'),
    batchFallbackTier: text('batch_fallback_tier'),
    maxOutputTokens: integer('max_output_tokens'),
    stream: integer('stream', { mode: 'boolean' }).notNull().default(false),
    concurrency: integer('concurrency').notNull(),
    minDelayMs: integer('min_delay_ms').notNull(),
    budgetCapUsd: real('budget_cap_usd').notNull(),
    spentUsd: real('spent_usd').notNull().default(0),
    status: text('status').notNull(),
    totalJobs: integer('total_jobs').notNull(),
    completedJobs: integer('completed_jobs').notNull().default(0),
    failedJobs: integer('failed_jobs').notNull().default(0),
    promptSha256: text('prompt_sha256').notNull(),
    schemaSha256: text('schema_sha256').notNull(),
    modelDataSha256: text('model_data_sha256'),
    pdfTokensPerPage: integer('pdf_tokens_per_page'),
    countedInputTokens: integer('counted_input_tokens'),
    modelSpecVersion: integer('model_spec_version'),
    projectStageSettingsVersion: integer('project_stage_settings_version'),
    departureReason: text('departure_reason'),
    sampleId: text('sample_id'),
    sourceRunId: text('source_run_id'),
    createdAt: text('created_at').notNull(),
    startedAt: text('started_at'),
    finishedAt: text('finished_at'),
  },
  (table) => [
    index('idx_runs_project').on(table.projectId, table.stage, table.createdAt),
    index('idx_runs_id_pv').on(table.id, table.protocolVersionId),
  ]
);

export const jobsTable = sqliteTable(
  'jobs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    runId: text('run_id')
      .notNull()
      .references(() => runsTable.id, { onDelete: 'cascade' }),
    recordId: text('record_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    status: text('status').notNull(),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    lastErrorCode: text('last_error_code'),
    claimedBy: text('claimed_by'),
    claimedAt: text('claimed_at'),
    fallbackMode: text('fallback_mode'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_jobs_project_run').on(
      table.projectId,
      table.runId,
      table.status
    ),
    index('idx_jobs_project_record').on(table.projectId, table.recordId),
  ]
);

export const llmCallsTable = sqliteTable(
  'llm_calls',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    runId: text('run_id')
      .notNull()
      .references(() => runsTable.id, { onDelete: 'cascade' }),
    jobId: text('job_id')
      .notNull()
      .references(() => jobsTable.id, { onDelete: 'cascade' }),
    recordId: text('record_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    attemptNumber: integer('attempt_number').notNull(),
    provider: text('provider').notNull(),
    modelId: text('model_id').notNull(),
    thinkingLevel: text('thinking_level').notNull(),
    status: text('status').notNull().default('completed'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    interactionId: text('interaction_id'),
    serviceTier: text('service_tier'),
    temperature: real('temperature'),
    maxOutputTokens: integer('max_output_tokens'),
    inputMethod: text('input_method'),
    pdfSha256: text('pdf_sha256'),
    derivativeId: text('derivative_id'),
    originalFileSha256: text('original_file_sha256'),
    uploadedFileSha256: text('uploaded_file_sha256'),
    fileUri: text('file_uri'),
    requestHash: text('request_hash').notNull(),
    rawResponseText: text('raw_response_text').notNull(),
    rawRequestJson: text('raw_request_json'),
    inputTokens: integer('input_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    thinkingTokens: integer('thinking_tokens').notNull().default(0),
    cachedTokens: integer('cached_tokens').notNull().default(0),
    usageJson: text('usage_json'),
    costUsd: real('cost_usd').notNull(),
    warning: text('warning'),
    durationMs: integer('duration_ms').notNull(),
    streamed: integer('streamed', { mode: 'boolean' }).notNull().default(false),
    segments: integer('segments').notNull().default(1),
    sdkVersion: text('sdk_version'),
    batchJobId: text('batch_job_id'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_llm_calls_project_job').on(table.projectId, table.jobId),
    index('idx_llm_calls_project_record').on(table.projectId, table.recordId),
    index('idx_llm_calls_project_batch_job').on(table.projectId, table.batchJobId),
  ]
);

export const stageResultsTable = sqliteTable(
  'stage_results',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    runId: text('run_id')
      .notNull()
      .references(() => runsTable.id, { onDelete: 'cascade' }),
    llmCallId: text('llm_call_id')
      .notNull()
      .references(() => llmCallsTable.id, { onDelete: 'cascade' }),
    recordId: text('record_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    stage: text('stage').notNull(),
    payloadJson: text('payload_json').notNull(),
    derivedJson: text('derived_json').notNull(),
    decision: text('decision'),
    primaryCode: text('primary_code'),
    allCodesJson: text('all_codes_json').notNull().default('[]'),
    qaTotal: real('qa_total'),
    qaBand: text('qa_band'),
    needsHuman: integer('needs_human').notNull().default(0),
    needsHumanReasonsJson: text('needs_human_reasons_json')
      .notNull()
      .default('[]'),
    quoteChecksJson: text('quote_checks_json').notNull(),
    outcomeStatus: text('outcome_status').notNull().default('ASSESSED'),
    errorCode: text('error_code'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_stage_results_project_record').on(
      table.projectId,
      table.recordId,
      table.stage,
      table.createdAt
    ),
    index('idx_stage_results_project_queue').on(
      table.projectId,
      table.stage,
      table.needsHuman
    ),
    index('idx_stage_results_scope').on(
      table.projectId,
      table.stage,
      table.recordId,
      table.createdAt
    ),
  ]
);

export const humanDecisionsTable = sqliteTable(
  'human_decisions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projectsTable.id, { onDelete: 'cascade' }),
    recordId: text('record_id')
      .notNull()
      .references(() => recordsTable.id, { onDelete: 'cascade' }),
    stage: text('stage').notNull(),
    mode: text('mode').notNull(),
    sampleId: text('sample_id'),
    decision: text('decision'),
    primaryCode: text('primary_code'),
    allCodesJson: text('all_codes_json').notNull().default('[]'),
    qaScoresJson: text('qa_scores_json'),
    qaTotal: real('qa_total'),
    qaBand: text('qa_band'),
    rationale: text('rationale').notNull().default(''),
    protocolVersionId: text('protocol_version_id').references(
      () => protocolVersionsTable.id
    ),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_human_decisions_project_record').on(
      table.projectId,
      table.recordId,
      table.stage,
      table.createdAt
    ),
    index('idx_human_decisions_scope').on(
      table.projectId,
      table.stage,
      table.recordId,
      table.createdAt
    ),
  ]
);

export * from './schema-token-counts';
export * from './schema-batch-jobs';

