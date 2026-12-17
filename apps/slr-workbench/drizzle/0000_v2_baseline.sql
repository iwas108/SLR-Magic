CREATE TABLE `app_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `audit_events` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text,
	`event_type` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`payload_json` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_audit_events_project` ON `audit_events` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_audit_events_type` ON `audit_events` (`event_type`,`created_at`);--> statement-breakpoint
CREATE TABLE `backups` (
	`id` text PRIMARY KEY NOT NULL,
	`trigger` text NOT NULL,
	`file_path` text NOT NULL,
	`file_sha256` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`includes_pdfs` integer DEFAULT 0 NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_backups_created_at` ON `backups` (`created_at`);--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`domain_context` text DEFAULT 'general' NOT NULL,
	`pdfish_config_json` text DEFAULT '{"enabled":false}' NOT NULL,
	`hosting_mode` text DEFAULT 'loopback' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_projects_created_at` ON `projects` (`created_at`);--> statement-breakpoint
CREATE TABLE `protocol_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`version_number` integer NOT NULL,
	`semver` text NOT NULL,
	`status` text NOT NULL,
	`parent_version_id` text,
	`criteria_json` text NOT NULL,
	`prompts_json` text NOT NULL,
	`schemas_json` text NOT NULL,
	`codebook_json` text NOT NULL,
	`consistency_rules_json` text DEFAULT '[]' NOT NULL,
	`viz_template_yaml` text,
	`qa_thresholds_json` text NOT NULL,
	`content_sha256` text NOT NULL,
	`change_note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`frozen_at` text,
	`stage_settings_snapshot_json` text,
	`stage_fingerprints_json` text,
	`stage_inheritance_json` text,
	`hash_scheme` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_protocol_versions_project` ON `protocol_versions` (`project_id`,`version_number`);--> statement-breakpoint
CREATE INDEX `idx_protocol_versions_status` ON `protocol_versions` (`project_id`,`status`);--> statement-breakpoint
CREATE TABLE `vault` (
	`id` text PRIMARY KEY NOT NULL,
	`kdf_salt_hex` text NOT NULL,
	`kdf_iterations` integer NOT NULL,
	`verifier_iv_hex` text NOT NULL,
	`verifier_ciphertext_hex` text NOT NULL,
	`verifier_auth_tag_hex` text NOT NULL,
	`secrets_iv_hex` text NOT NULL,
	`secrets_ciphertext_hex` text NOT NULL,
	`secrets_auth_tag_hex` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `dedupe_decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`record_a_id` text NOT NULL,
	`record_b_id` text NOT NULL,
	`similarity_score` real NOT NULL,
	`action` text NOT NULL,
	`actor` text NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`record_a_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`record_b_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_dedupe_decisions_project_pair` ON `dedupe_decisions` (`project_id`,`record_a_id`,`record_b_id`);--> statement-breakpoint
CREATE TABLE `import_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`search_id` text NOT NULL,
	`format` text NOT NULL,
	`file_name` text NOT NULL,
	`file_sha256` text NOT NULL,
	`rows_in_file` integer NOT NULL,
	`rows_invalid` integer NOT NULL,
	`rows_dup_within_file` integer NOT NULL,
	`rows_dup_existing` integer NOT NULL,
	`rows_inserted` integer NOT NULL,
	`automation_removed_count` integer DEFAULT 0 NOT NULL,
	`automation_removed_reason` text DEFAULT '' NOT NULL,
	`other_removed_count` integer DEFAULT 0 NOT NULL,
	`other_removed_reason` text DEFAULT '' NOT NULL,
	`is_legacy` integer DEFAULT 0 NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`search_id`) REFERENCES `searches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_import_batches_project` ON `import_batches` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_import_batches_sha` ON `import_batches` (`project_id`,`file_sha256`);--> statement-breakpoint
CREATE TABLE `record_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`batch_id` text NOT NULL,
	`source_row_id` text NOT NULL,
	`record_id` text,
	`status` text NOT NULL,
	`matched_by` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`batch_id`) REFERENCES `import_batches`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_row_id`) REFERENCES `source_rows`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_record_sources_project_record` ON `record_sources` (`project_id`,`record_id`);--> statement-breakpoint
CREATE INDEX `idx_record_sources_project_batch` ON `record_sources` (`project_id`,`batch_id`);--> statement-breakpoint
CREATE INDEX `idx_record_sources_project_status` ON `record_sources` (`project_id`,`status`);--> statement-breakpoint
CREATE TABLE `record_tags` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`record_id` text NOT NULL,
	`tag` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_record_tags_project_tag` ON `record_tags` (`project_id`,`tag`,`record_id`);--> statement-breakpoint
CREATE INDEX `idx_record_tags_proj_rec` ON `record_tags` (`project_id`,`record_id`);--> statement-breakpoint
CREATE TABLE `records` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`canonical_into_id` text,
	`primary_study_record_id` text,
	`title` text NOT NULL,
	`title_norm` text NOT NULL,
	`abstract` text DEFAULT '' NOT NULL,
	`authors` text DEFAULT '' NOT NULL,
	`year` integer,
	`doi` text,
	`doi_norm` text,
	`author_keywords` text DEFAULT '' NOT NULL,
	`index_terms` text DEFAULT '' NOT NULL,
	`venue` text DEFAULT '' NOT NULL,
	`document_type` text DEFAULT '' NOT NULL,
	`db_record_id` text,
	`citation_count` integer,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_records_project_doi` ON `records` (`project_id`,`doi_norm`);--> statement-breakpoint
CREATE INDEX `idx_records_project_title` ON `records` (`project_id`,`title_norm`,`year`);--> statement-breakpoint
CREATE INDEX `idx_records_project_canonical` ON `records` (`project_id`,`canonical_into_id`);--> statement-breakpoint
CREATE INDEX `idx_records_project_primary_study` ON `records` (`project_id`,`primary_study_record_id`);--> statement-breakpoint
CREATE TABLE `reference_decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`record_id` text NOT NULL,
	`source_label` text NOT NULL,
	`stage` text NOT NULL,
	`decision` text NOT NULL,
	`exclusion_code` text,
	`disagreement_label` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_reference_decisions_project_record` ON `reference_decisions` (`project_id`,`record_id`);--> statement-breakpoint
CREATE TABLE `searches` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`source_db` text NOT NULL,
	`search_arm` text NOT NULL,
	`prisma_column` text NOT NULL,
	`platform_interface` text DEFAULT '' NOT NULL,
	`search_date` text NOT NULL,
	`search_string` text DEFAULT '' NOT NULL,
	`filters` text DEFAULT '' NOT NULL,
	`hits_reported` integer,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_searches_project` ON `searches` (`project_id`,`search_arm`);--> statement-breakpoint
CREATE TABLE `source_rows` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`batch_id` text NOT NULL,
	`row_index` integer NOT NULL,
	`db_record_id` text,
	`raw_doi` text,
	`raw_title` text,
	`raw_year` text,
	`raw_authors` text,
	`raw_row_json` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`batch_id`) REFERENCES `import_batches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_source_rows_project_batch` ON `source_rows` (`project_id`,`batch_id`,`row_index`);--> statement-breakpoint
CREATE TABLE `human_decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`record_id` text NOT NULL,
	`stage` text NOT NULL,
	`mode` text NOT NULL,
	`sample_id` text,
	`decision` text,
	`primary_code` text,
	`all_codes_json` text DEFAULT '[]' NOT NULL,
	`qa_scores_json` text,
	`qa_total` real,
	`qa_band` text,
	`rationale` text DEFAULT '' NOT NULL,
	`protocol_version_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`protocol_version_id`) REFERENCES `protocol_versions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_human_decisions_project_record` ON `human_decisions` (`project_id`,`record_id`,`stage`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_human_decisions_scope` ON `human_decisions` (`project_id`,`stage`,`record_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`run_id` text NOT NULL,
	`record_id` text NOT NULL,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`last_error_code` text,
	`claimed_by` text,
	`claimed_at` text,
	`fallback_mode` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_jobs_project_run` ON `jobs` (`project_id`,`run_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_jobs_project_record` ON `jobs` (`project_id`,`record_id`);--> statement-breakpoint
CREATE TABLE `llm_calls` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`run_id` text NOT NULL,
	`job_id` text NOT NULL,
	`record_id` text NOT NULL,
	`attempt_number` integer NOT NULL,
	`provider` text NOT NULL,
	`model_id` text NOT NULL,
	`thinking_level` text NOT NULL,
	`status` text DEFAULT 'completed' NOT NULL,
	`error_code` text,
	`error_message` text,
	`interaction_id` text,
	`service_tier` text,
	`temperature` real,
	`max_output_tokens` integer,
	`input_method` text,
	`pdf_sha256` text,
	`derivative_id` text,
	`original_file_sha256` text,
	`uploaded_file_sha256` text,
	`file_uri` text,
	`request_hash` text NOT NULL,
	`raw_response_text` text NOT NULL,
	`raw_request_json` text,
	`input_tokens` integer NOT NULL,
	`output_tokens` integer NOT NULL,
	`thinking_tokens` integer DEFAULT 0 NOT NULL,
	`cached_tokens` integer DEFAULT 0 NOT NULL,
	`usage_json` text,
	`cost_usd` real NOT NULL,
	`warning` text,
	`duration_ms` integer NOT NULL,
	`streamed` integer DEFAULT false NOT NULL,
	`segments` integer DEFAULT 1 NOT NULL,
	`sdk_version` text,
	`batch_job_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_llm_calls_project_job` ON `llm_calls` (`project_id`,`job_id`);--> statement-breakpoint
CREATE INDEX `idx_llm_calls_project_record` ON `llm_calls` (`project_id`,`record_id`);--> statement-breakpoint
CREATE INDEX `idx_llm_calls_project_batch_job` ON `llm_calls` (`project_id`,`batch_job_id`);--> statement-breakpoint
CREATE TABLE `model_prices` (
	`model_id` text NOT NULL,
	`tier` text NOT NULL,
	`effective_from` text NOT NULL,
	`input_usd_per_mtok` real NOT NULL,
	`output_usd_per_mtok` real NOT NULL,
	`cached_input_usd_per_mtok` real,
	`tier2_threshold_tokens` integer,
	`tier2_input_usd_per_mtok` real,
	`tier2_output_usd_per_mtok` real,
	`tier2_cached_input_usd_per_mtok` real,
	`source_url` text NOT NULL,
	`retrieved_at` text NOT NULL,
	PRIMARY KEY(`model_id`, `tier`, `effective_from`)
);
--> statement-breakpoint
CREATE TABLE `model_specs` (
	`id` text PRIMARY KEY NOT NULL,
	`model_id` text NOT NULL,
	`version` integer NOT NULL,
	`allowed_thinking_levels_json` text,
	`default_thinking_level` text,
	`thinking_mode` text DEFAULT 'levels' NOT NULL,
	`flex_supported` text NOT NULL,
	`output_allowance_tokens` integer NOT NULL,
	`streaming_output_token_limit` integer,
	`thinking_allowance_by_level_json` text NOT NULL,
	`source_url` text NOT NULL,
	`retrieved_at` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_model_specs_model_version` ON `model_specs` (`model_id`,`version`);--> statement-breakpoint
CREATE TABLE `runs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`protocol_version_id` text NOT NULL,
	`stage` text NOT NULL,
	`run_kind` text NOT NULL,
	`provider` text NOT NULL,
	`model_id` text NOT NULL,
	`thinking_level` text NOT NULL,
	`temperature` real,
	`service_tier` text,
	`batch_fallback_tier` text,
	`max_output_tokens` integer,
	`stream` integer DEFAULT false NOT NULL,
	`concurrency` integer NOT NULL,
	`min_delay_ms` integer NOT NULL,
	`budget_cap_usd` real NOT NULL,
	`spent_usd` real DEFAULT 0 NOT NULL,
	`status` text NOT NULL,
	`total_jobs` integer NOT NULL,
	`completed_jobs` integer DEFAULT 0 NOT NULL,
	`failed_jobs` integer DEFAULT 0 NOT NULL,
	`prompt_sha256` text NOT NULL,
	`schema_sha256` text NOT NULL,
	`model_data_sha256` text,
	`pdf_tokens_per_page` integer,
	`counted_input_tokens` integer,
	`model_spec_version` integer,
	`project_stage_settings_version` integer,
	`departure_reason` text,
	`sample_id` text,
	`source_run_id` text,
	`created_at` text NOT NULL,
	`started_at` text,
	`finished_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`protocol_version_id`) REFERENCES `protocol_versions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_runs_project` ON `runs` (`project_id`,`stage`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_runs_id_pv` ON `runs` (`id`,`protocol_version_id`);--> statement-breakpoint
CREATE TABLE `stage_results` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`run_id` text NOT NULL,
	`llm_call_id` text NOT NULL,
	`record_id` text NOT NULL,
	`stage` text NOT NULL,
	`payload_json` text NOT NULL,
	`derived_json` text NOT NULL,
	`decision` text,
	`primary_code` text,
	`all_codes_json` text DEFAULT '[]' NOT NULL,
	`qa_total` real,
	`qa_band` text,
	`needs_human` integer DEFAULT 0 NOT NULL,
	`needs_human_reasons_json` text DEFAULT '[]' NOT NULL,
	`quote_checks_json` text NOT NULL,
	`outcome_status` text DEFAULT 'ASSESSED' NOT NULL,
	`error_code` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`llm_call_id`) REFERENCES `llm_calls`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_stage_results_project_record` ON `stage_results` (`project_id`,`record_id`,`stage`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_stage_results_project_queue` ON `stage_results` (`project_id`,`stage`,`needs_human`);--> statement-breakpoint
CREATE INDEX `idx_stage_results_scope` ON `stage_results` (`project_id`,`stage`,`record_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `token_counts` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`model_id` text NOT NULL,
	`stage` text NOT NULL,
	`record_id` text NOT NULL,
	`prompt_sha256` text NOT NULL,
	`input_tokens` integer NOT NULL,
	`counted_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_token_counts_cache` ON `token_counts` (`project_id`,`model_id`,`stage`,`record_id`,`prompt_sha256`);--> statement-breakpoint
CREATE TABLE `batch_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`run_id` text NOT NULL,
	`batch_name` text,
	`stage` text NOT NULL,
	`state` text NOT NULL,
	`input_file_name` text,
	`output_file_name` text,
	`uploaded_pdf_files_json` text DEFAULT '[]' NOT NULL,
	`request_count` integer DEFAULT 0 NOT NULL,
	`succeeded_count` integer DEFAULT 0 NOT NULL,
	`failed_count` integer DEFAULT 0 NOT NULL,
	`submitted_at` text,
	`completed_at` text,
	`last_polled_at` text,
	`error_message` text,
	`files_deleted_at` text,
	`submission_progress_json` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_batch_jobs_project_run` ON `batch_jobs` (`project_id`,`run_id`,`state`);--> statement-breakpoint
CREATE TABLE `file_check_decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`file_id` text NOT NULL,
	`action` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`actor` text DEFAULT 'HUMAN' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_file_check_decisions_project_file` ON `file_check_decisions` (`project_id`,`file_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `file_checks` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`file_id` text NOT NULL,
	`status` text NOT NULL,
	`reasons_json` text DEFAULT '[]' NOT NULL,
	`title_similarity` real DEFAULT 0 NOT NULL,
	`matched_rule` text DEFAULT 'NONE' NOT NULL,
	`settings_json` text DEFAULT '{}' NOT NULL,
	`settings_hash` text DEFAULT '' NOT NULL,
	`checked_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_file_checks_project_file` ON `file_checks` (`project_id`,`file_id`);--> statement-breakpoint
CREATE INDEX `idx_file_checks_project_status` ON `file_checks` (`project_id`,`status`);--> statement-breakpoint
CREATE TABLE `file_texts` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`file_id` text NOT NULL,
	`page_number` integer NOT NULL,
	`text_raw` text NOT NULL,
	`text_norm` text NOT NULL,
	`extractor_version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_file_texts_project_file_ver` ON `file_texts` (`project_id`,`file_id`,`page_number`,`extractor_version`);--> statement-breakpoint
CREATE TABLE `files` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`record_id` text NOT NULL,
	`relative_path` text NOT NULL,
	`file_name` text NOT NULL,
	`file_sha256` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`page_count` integer,
	`matched_by` text NOT NULL,
	`created_at` text NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_files_project_record` ON `files` (`project_id`,`record_id`);--> statement-breakpoint
CREATE INDEX `idx_files_project_sha` ON `files` (`project_id`,`file_sha256`);--> statement-breakpoint
CREATE INDEX `idx_files_project_record_created` ON `files` (`project_id`,`record_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_files_project_deleted` ON `files` (`project_id`,`deleted_at`);--> statement-breakpoint
CREATE TABLE `retrieval_events` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`record_id` text NOT NULL,
	`status` text NOT NULL,
	`source` text NOT NULL,
	`not_retrieved_reason` text,
	`file_id` text,
	`detail_json` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_retrieval_events_project_record` ON `retrieval_events` (`project_id`,`record_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_retrieval_events_project_record_status` ON `retrieval_events` (`project_id`,`record_id`,`status`);--> statement-breakpoint
CREATE TABLE `unpaywall_cache` (
	`doi` text PRIMARY KEY NOT NULL,
	`is_oa` integer NOT NULL,
	`oa_url` text,
	`response_json` text,
	`cached_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `file_derivatives` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`record_id` text NOT NULL,
	`original_file_id` text NOT NULL,
	`original_sha256` text NOT NULL,
	`derived_sha256` text,
	`derived_rel_path` text,
	`original_size_bytes` integer NOT NULL,
	`derived_size_bytes` integer,
	`page_count` integer NOT NULL,
	`method` text NOT NULL,
	`ladder_rung` text,
	`params_json` text DEFAULT '{}' NOT NULL,
	`tool_versions_json` text DEFAULT '{}' NOT NULL,
	`validation_json` text DEFAULT '{}' NOT NULL,
	`status` text NOT NULL,
	`confirmed_by` text,
	`confirmed_at` text,
	`rejection_reason` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`original_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_file_derivatives_project_file` ON `file_derivatives` (`project_id`,`original_file_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_file_derivatives_project_record_status` ON `file_derivatives` (`project_id`,`record_id`,`status`);--> statement-breakpoint
CREATE TABLE `sample_members` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`sample_id` text NOT NULL,
	`record_id` text NOT NULL,
	`sample_order` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`sample_id`) REFERENCES `samples`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_sample_members_project_sample` ON `sample_members` (`project_id`,`sample_id`,`sample_order`);--> statement-breakpoint
CREATE TABLE `samples` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`sample_type` text NOT NULL,
	`stage` text NOT NULL,
	`seed` text NOT NULL,
	`target_size` integer NOT NULL,
	`population_size` integer NOT NULL,
	`pool_scope` text,
	`pool_frozen_at` text,
	`superseded_at` text,
	`superseded_reason` text,
	`superseded_by_decision` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_samples_project` ON `samples` (`project_id`,`sample_type`,`created_at`);--> statement-breakpoint
CREATE TABLE `coding_records` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`record_id` text NOT NULL,
	`protocol_version_id` text,
	`coder_type` text NOT NULL,
	`coder_id` text NOT NULL,
	`codebook_version` text NOT NULL,
	`codebook_sha256` text NOT NULL,
	`prompt_template_id` text NOT NULL,
	`prompt_hash` text NOT NULL,
	`llm_audit_log_id` text,
	`payload_json` text NOT NULL,
	`validation_json` text NOT NULL,
	`derived_json` text NOT NULL,
	`status` text NOT NULL,
	`coding_role` text,
	`superseded_by` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_coding_records_project` ON `coding_records` (`project_id`);--> statement-breakpoint
CREATE INDEX `idx_coding_records_record` ON `coding_records` (`project_id`,`record_id`);--> statement-breakpoint
CREATE INDEX `idx_coding_records_status` ON `coding_records` (`project_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_coding_records_role` ON `coding_records` (`project_id`,`record_id`,`coding_role`);--> statement-breakpoint
CREATE TABLE `protocol_amendments` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`from_protocol_version` text NOT NULL,
	`to_protocol_version` text NOT NULL,
	`field_id` text NOT NULL,
	`from_code` text NOT NULL,
	`new_code` text NOT NULL,
	`new_label` text NOT NULL,
	`rationale` text NOT NULL,
	`author` text DEFAULT 'human' NOT NULL,
	`affected_records_count` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_protocol_amendments_project` ON `protocol_amendments` (`project_id`);--> statement-breakpoint
CREATE TABLE `snowball_fetch_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`iteration_number` integer NOT NULL,
	`fetch_date` text NOT NULL,
	`seed_record_ids_json` text NOT NULL,
	`status` text NOT NULL,
	`preview_json` text NOT NULL,
	`imported_batch_ids_json` text,
	`imported_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_snowball_fetch_runs_project` ON `snowball_fetch_runs` (`project_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `snowball_iterations` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`iteration_number` integer NOT NULL,
	`direction` text NOT NULL,
	`batch_id` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`batch_id`) REFERENCES `import_batches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_snowball_iterations_project` ON `snowball_iterations` (`project_id`,`iteration_number`);--> statement-breakpoint
CREATE TABLE `snowball_links` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`iteration_id` text NOT NULL,
	`seed_record_id` text NOT NULL,
	`found_record_id` text NOT NULL,
	`direction` text NOT NULL,
	`source_row_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`iteration_id`) REFERENCES `snowball_iterations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`seed_record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`found_record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_row_id`) REFERENCES `source_rows`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_snowball_links_project_seed` ON `snowball_links` (`project_id`,`seed_record_id`);--> statement-breakpoint
CREATE INDEX `idx_snowball_links_project_found` ON `snowball_links` (`project_id`,`found_record_id`);--> statement-breakpoint
CREATE TABLE `snowball_raw_responses` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`fetch_run_id` text NOT NULL,
	`seed_record_id` text,
	`seed_doi` text,
	`source` text NOT NULL,
	`direction` text NOT NULL,
	`request_url` text NOT NULL,
	`http_status` integer NOT NULL,
	`raw_body_json` text NOT NULL,
	`fetch_date` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`fetch_run_id`) REFERENCES `snowball_fetch_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_snowball_raw_responses_run` ON `snowball_raw_responses` (`project_id`,`fetch_run_id`);--> statement-breakpoint
CREATE INDEX `idx_snowball_raw_responses_seed` ON `snowball_raw_responses` (`project_id`,`seed_record_id`,`source`,`direction`);--> statement-breakpoint
CREATE TABLE `snowball_seed_chases` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`iteration_number` integer NOT NULL,
	`seed_record_id` text NOT NULL,
	`direction` text NOT NULL,
	`batch_id` text NOT NULL,
	`chased_date` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`seed_record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`batch_id`) REFERENCES `import_batches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_snowball_seed_chases_project_seed` ON `snowball_seed_chases` (`project_id`,`seed_record_id`);--> statement-breakpoint
CREATE INDEX `idx_snowball_seed_chases_project_batch` ON `snowball_seed_chases` (`project_id`,`batch_id`);--> statement-breakpoint
CREATE TABLE `snowball_seed_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`seed_record_id` text NOT NULL,
	`note` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`seed_record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_snowball_seed_notes_project_seed` ON `snowball_seed_notes` (`project_id`,`seed_record_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `api_models` (
	`id` text PRIMARY KEY NOT NULL,
	`model_id` text NOT NULL,
	`name` text NOT NULL,
	`display_name` text,
	`description` text,
	`supported_generation_methods_json` text NOT NULL,
	`input_token_limit` integer,
	`output_token_limit` integer,
	`thinking` integer,
	`base_model_id` text,
	`version` text,
	`temperature` real,
	`max_temperature` real,
	`top_p` real,
	`top_k` integer,
	`retrieved_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_api_models_retrieved` ON `api_models` (`model_id`,`retrieved_at`);--> statement-breakpoint
CREATE TABLE `connection_tests` (
	`id` text PRIMARY KEY NOT NULL,
	`model` text NOT NULL,
	`service_tier` text NOT NULL,
	`temperature` real NOT NULL,
	`thinking_level` text,
	`max_output_tokens` integer NOT NULL,
	`counted_input_tokens` integer,
	`status` text NOT NULL,
	`error_stage` text,
	`error_code` text,
	`error_message` text,
	`interaction_id` text,
	`input_tokens` integer,
	`output_tokens` integer,
	`thinking_tokens` integer,
	`cached_tokens` integer,
	`usage_json` text,
	`raw_request_json` text,
	`raw_response_text` text,
	`cost_usd` real,
	`duration_ms` integer,
	`sdk_version` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_connection_tests_created` ON `connection_tests` (`created_at`);--> statement-breakpoint
CREATE TABLE `project_stage_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`stage_group` text NOT NULL,
	`version` integer NOT NULL,
	`model_id` text NOT NULL,
	`service_tier` text NOT NULL,
	`thinking_level` text NOT NULL,
	`max_output_tokens` integer NOT NULL,
	`stream` integer DEFAULT false NOT NULL,
	`changed_by` text DEFAULT 'researcher' NOT NULL,
	`change_reason` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_project_stage_settings_unique` ON `project_stage_settings` (`project_id`,`stage_group`,`version`);--> statement-breakpoint
CREATE TABLE `gemini_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text,
	`kind` text NOT NULL,
	`payload_json` text NOT NULL,
	`status` text NOT NULL,
	`result_json` text,
	`error_code` text,
	`error_message` text,
	`created_at` text NOT NULL,
	`started_at` text,
	`finished_at` text,
	`claimed_by` text,
	`claimed_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_gemini_requests_status` ON `gemini_requests` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_gemini_requests_project` ON `gemini_requests` (`project_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `quote_verifications` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`stage_result_id` text NOT NULL,
	`criterion_code` text NOT NULL,
	`quote_index` integer NOT NULL,
	`verifier_version` integer NOT NULL,
	`extractor_version` integer NOT NULL,
	`match_type` text NOT NULL,
	`quote_verified` integer NOT NULL,
	`similarity_score` real NOT NULL,
	`page` integer,
	`match_start` integer,
	`match_end` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`stage_result_id`) REFERENCES `stage_results`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_quote_verifications_project_stage_result` ON `quote_verifications` (`project_id`,`stage_result_id`,`verifier_version`);--> statement-breakpoint
CREATE INDEX `idx_quote_verifications_lookup` ON `quote_verifications` (`project_id`,`stage_result_id`,`criterion_code`,`quote_index`,`verifier_version`);--> statement-breakpoint
CREATE INDEX `idx_quote_verifications_scope` ON `quote_verifications` (`project_id`,`verifier_version`);--> statement-breakpoint
CREATE TABLE `hitl_decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`paper_id` text NOT NULL,
	`protocol_version_id` text NOT NULL,
	`reviewer_id` text NOT NULL,
	`track` text NOT NULL,
	`stage` integer NOT NULL,
	`decision` text NOT NULL,
	`rationale` text DEFAULT '' NOT NULL,
	`extracted_json` text DEFAULT '{}' NOT NULL,
	`quality_json` text DEFAULT '{}' NOT NULL,
	`verified_quotes_json` text DEFAULT '[]' NOT NULL,
	`provenance_badge` text NOT NULL,
	`signed_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`protocol_version_id`) REFERENCES `protocol_versions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_hitl_decisions_stage` ON `hitl_decisions` (`project_id`,`protocol_version_id`,`stage`);--> statement-breakpoint
CREATE INDEX `idx_hitl_decisions_paper` ON `hitl_decisions` (`project_id`,`paper_id`);--> statement-breakpoint
CREATE TABLE `llm_proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`paper_id` text NOT NULL,
	`protocol_version_id` text NOT NULL,
	`stage` integer NOT NULL,
	`model_profile_id` text NOT NULL,
	`run_group_id` text NOT NULL,
	`decision` text,
	`rationale` text DEFAULT '' NOT NULL,
	`extracted_json` text DEFAULT '{}' NOT NULL,
	`quality_json` text DEFAULT '{}' NOT NULL,
	`quote_spans_json` text DEFAULT '[]' NOT NULL,
	`grounding_status` text DEFAULT 'UNVERIFIED' NOT NULL,
	`schema_valid` integer DEFAULT 0 NOT NULL,
	`token_usage_json` text DEFAULT '{}' NOT NULL,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`protocol_version_id`) REFERENCES `protocol_versions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_llm_proposals_run_group` ON `llm_proposals` (`project_id`,`protocol_version_id`,`stage`,`run_group_id`);--> statement-breakpoint
CREATE INDEX `idx_llm_proposals_paper` ON `llm_proposals` (`project_id`,`paper_id`);--> statement-breakpoint
CREATE TABLE `model_consistency_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`protocol_version_id` text NOT NULL,
	`stage` integer NOT NULL,
	`run_group_id` text NOT NULL,
	`model_profile_ids_json` text NOT NULL,
	`fleiss_kappa` real,
	`krippendorff_alpha` real,
	`percent_agreement` real NOT NULL,
	`quote_grounding_rate` real NOT NULL,
	`summary_json` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`protocol_version_id`) REFERENCES `protocol_versions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_model_consistency_runs_stage` ON `model_consistency_runs` (`project_id`,`protocol_version_id`,`stage`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_audit_events_project_entity` ON `audit_events` (`project_id`, `entity_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_audit_events_project_type` ON `audit_events` (`project_id`, `event_type`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_dedupe_decisions_project_b` ON `dedupe_decisions` (`project_id`, `record_b_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_record_sources_project_source_row` ON `record_sources` (`project_id`, `source_row_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_records_project_updated` ON `records` (`project_id`, `updated_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_stage_results_project_run_rec` ON `stage_results` (`project_id`, `run_id`, `record_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_coding_records_project_active` ON `coding_records` (`project_id`, `superseded_by`, `status`);
--> statement-breakpoint
INSERT OR IGNORE INTO `model_specs` (
  `id`, `model_id`, `version`, `allowed_thinking_levels_json`, `default_thinking_level`, `thinking_mode`,
  `flex_supported`, `output_allowance_tokens`, `thinking_allowance_by_level_json`, `streaming_output_token_limit`,
  `source_url`, `retrieved_at`, `created_at`
) VALUES (
  'gemini-4-argon-v1', 'gemini-4-argon', 1, '["low","medium","high"]', 'medium', 'levels',
  'yes', 2048, '{"minimal":0,"low":500,"medium":1500,"high":3000}', 65536,
  'Gemini thinking page, retrieved 2026-10-22', '2026-10-22', '2026-10-22'
);
--> statement-breakpoint
INSERT OR IGNORE INTO `model_prices` (
  `model_id`, `tier`, `effective_from`, `input_usd_per_mtok`, `output_usd_per_mtok`, `cached_input_usd_per_mtok`,
  `tier2_threshold_tokens`, `tier2_input_usd_per_mtok`, `tier2_output_usd_per_mtok`, `tier2_cached_input_usd_per_mtok`,
  `source_url`, `retrieved_at`
) VALUES
  ('gemini-4-argon', 'standard', '2026-10-22', 2.00, 10.00, 0.10, NULL, NULL, NULL, NULL, 'Google pricing page, retrieved 2026-10-22', '2026-10-22'),
  ('gemini-4-argon', 'standard', '2026-12-01', 4.00, 20.00, 0.20, NULL, NULL, NULL, NULL, 'Google pricing page, retrieved 2026-10-22', '2026-10-22'),
  ('gemini-4-argon', 'flex', '2026-10-22', 1.00, 5.00, 0.05, NULL, NULL, NULL, NULL, 'Google pricing page, retrieved 2026-10-22', '2026-10-22'),
  ('gemini-4-argon', 'flex', '2026-12-01', 2.00, 10.00, 0.10, NULL, NULL, NULL, NULL, 'Google pricing page, retrieved 2026-10-22', '2026-10-22');
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `idx_snowball_seed_chases_unique` ON `snowball_seed_chases` (`project_id`, `seed_record_id`, `direction`, `batch_id`);
