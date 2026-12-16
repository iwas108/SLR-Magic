import {
  index,
  integer,
  real,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';

export const connectionTestsTable = sqliteTable(
  'connection_tests',
  {
    id: text('id').primaryKey(),
    model: text('model').notNull(),
    serviceTier: text('service_tier').notNull(),
    temperature: real('temperature').notNull(),
    thinkingLevel: text('thinking_level'),
    maxOutputTokens: integer('max_output_tokens').notNull(),
    countedInputTokens: integer('counted_input_tokens'),
    status: text('status').notNull(),
    errorStage: text('error_stage'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    interactionId: text('interaction_id'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    thinkingTokens: integer('thinking_tokens'),
    cachedTokens: integer('cached_tokens'),
    usageJson: text('usage_json'),
    rawRequestJson: text('raw_request_json'),
    rawResponseText: text('raw_response_text'),
    costUsd: real('cost_usd'),
    durationMs: integer('duration_ms'),
    sdkVersion: text('sdk_version'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_connection_tests_created').on(table.createdAt),
  ]
);

export const apiModelsTable = sqliteTable(
  'api_models',
  {
    id: text('id').primaryKey(),
    modelId: text('model_id').notNull(),
    name: text('name').notNull(),
    displayName: text('display_name'),
    description: text('description'),
    supportedGenerationMethodsJson: text('supported_generation_methods_json').notNull(),
    inputTokenLimit: integer('input_token_limit'),
    outputTokenLimit: integer('output_token_limit'),
    thinking: integer('thinking', { mode: 'boolean' }),
    baseModelId: text('base_model_id'),
    version: text('version'),
    temperature: real('temperature'),
    maxTemperature: real('max_temperature'),
    topP: real('top_p'),
    topK: integer('top_k'),
    retrievedAt: text('retrieved_at').notNull(),
  },
  (table) => [
    index('idx_api_models_retrieved').on(table.modelId, table.retrievedAt),
  ]
);
