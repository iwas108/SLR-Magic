import { describe, it, expect } from 'vitest';
import { ENUM_DISPLAY_LABELS, formatEnumLabel, formatSectionLabel } from '../enum-labels';
import { BACKUP_TRIGGERS } from '@/domain/backup/backup-policy';
import {
  DISAGREEMENT_LABELS,
  SAMPLE_STAGES,
  SAMPLE_TYPES,
} from '@/domain/validation/types';
import { VALID_NOT_RETRIEVED_REASONS } from '@/domain/fulltext/fulltext-rules';

const RETRIEVAL_STATUSES = ['SOUGHT', 'RETRIEVED', 'NOT_RETRIEVED'] as const;
const NOT_RETRIEVED_REASONS = VALID_NOT_RETRIEVED_REASONS;
const RETRIEVAL_SOURCES = ['MANUAL', 'FOLDER_MATCH', 'UNPAYWALL', 'PDFISH', 'V1_IMPORT'] as const;
const FILE_MATCH_METHODS = [
  'MANUAL', 'RECORD_ID_FILENAME', 'FILENAME_DOI', 'METADATA_DOI', 'PAGE1_DOI',
  'FIRST_TWO_PAGES_DOI', 'TITLE_SIMILARITY', 'UNPAYWALL_OA', 'PDFISH_RECORD_ID', 'V1_IMPORT',
] as const;
const FILE_CHECK_STATUSES = ['OK', 'NEEDS_REVIEW', 'INVALID'] as const;
const FILE_CHECK_DECISION_ACTIONS = ['CONFIRM', 'REPLACE', 'REJECT'] as const;
const STAGE_SCOPE_LABELS = ['STAGE_1_TA', 'STAGE_2_FT', 'STAGE_1_2_BOTH'] as const;

const RUN_STATUSES = [
  'QUEUED', 'RUNNING', 'PAUSING', 'PAUSED', 'PAUSED_CALIBRATION',
  'COMPLETED', 'STOPPED_BUDGET', 'FAILED', 'CANCELLED',
] as const;
const JOB_STATUSES = ['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED'] as const;
const RUN_KINDS = ['PILOT', 'PRODUCTION', 'REPEAT_SAMPLE', 'CONNECTION_TEST'] as const;
const RUN_TARGET_SCOPES = [
  'ALL_UNSCREENED', 'RANDOM_SAMPLE', 'BENCHMARK_ONLY', 'ALL_CANONICAL', 'NOT_ASSESSED_ONLY', 'CUSTOM_LIMIT', 'STAGE2_PILOT_82', 'STAGE3_4_PILOT',
] as const;
const STAGES = [...SAMPLE_STAGES, ...STAGE_SCOPE_LABELS] as const;
const SCREENING_DECISIONS_AND_CRITERIA = [
  'INCLUDE', 'EXCLUDE', 'NEEDS_HUMAN', 'VIOLATED', 'NOT_VIOLATED', 'PASS',
] as const;
const EXCLUSION_AND_QA_CODES = [
  'EC-1', 'EC-2', 'EC-3', 'EC-4', 'EC-5', 'EC-6', 'EC-7', 'EC-8', 'EC-9',
  'QA-1', 'QA-2', 'QA-3', 'QA-4', 'QA-5', 'QA-6', 'QA-7', 'QA-8',
] as const;
const NEEDS_HUMAN_REASONS = [
  'UNVERIFIED_QUOTE', 'LOW_CONFIDENCE_EXCLUDE', 'ABSTRACT_MISSING_EXCLUDE',
  'CRITERION_NEEDS_HUMAN', 'GARBLED_FULLTEXT', 'SCHEMA_REPAIR_EXHAUSTED',
  'INCOMPLETE_RESPONSE', 'PDF_LIMIT_EXCEEDED', 'PDF_LIMIT_EXCEEDED_AFTER_OPTIMIZATION', 'PDF_WRONG_FILE',
  'DERIVATIVE_VALIDATION_FAILED', 'VISUAL_QUOTE_CHECK', 'MISSING_EVIDENCE', 'OUTPUT_TOKEN_CUTOFF',
] as const;
const QUOTE_MATCH_TYPES = [
  'EXACT', 'FUZZY', 'ELLIPSIS', 'NORMALISED', 'TABLE_CELLS', 'UNVERIFIED', 'NOT_REQUIRED', 'CHECK_IN_PDF_VISUAL',
] as const;
const QA_BANDS_AND_CONFIDENCE = ['HIGH', 'MODERATE', 'LOW'] as const;
const SEARCH_ARMS_AND_METHODS = [
  'S1', 'S2', 'GS1', 'GS2', 'REVIEW_SEEDS', 'BACKWARD_CITATION', 'FORWARD_CITATION',
  'MANUAL', 'OTHER', 'UNASSIGNED', 'DATABASES', 'OTHER_METHODS',
] as const;
const IMPORT_FORMATS = [
  'SCOPUS_CSV', 'IEEE_CSV', 'CAB_CSV', 'RIS', 'BIBTEX', 'ZOTERO_CSV', 'GENERIC_CSV',
] as const;
const DEDUPE_AND_PROVENANCE_VALUES = [
  'DISTINCT', 'DUPLICATE', 'DUP_EXISTING', 'DUP_WITHIN_FILE', 'REMOVED_AUTOMATION',
  'PRIMARY', 'DUPLICATE_OF', 'AUTO', 'FUZZY_REVIEW', 'CANDIDATE', 'RESOLVED', 'PENDING',
  'DOI', 'doi', 'TITLE_YEAR', 'title_year', 'MERGE_B_INTO_A', 'MERGE_A_INTO_B',
  'KEEP_BOTH_DISTINCT', 'KEEP_SEPARATE', 'SPLIT', 'STANDARD', 'BLIND_AUDIT',
] as const;
const PROTOCOL_AND_SYSTEM_STATUSES = [
  'DRAFT', 'FROZEN', 'SUPERSEDED', 'ONLINE', 'OFFLINE', 'STALE', 'IDLE', 'BUSY', 'UNSET', 'UNLOCKED', 'LOCKED',
] as const;
const JOURNEY_AND_DERIVATIVE_STATUSES = [
  'HUMAN_CONFIRMED', 'HUMAN_OVERRIDDEN', 'WITHHELD_D38', 'COMPANION_D23',
  'REMOVED_PRE', 'READY', 'SKIPPED', 'BACKWARD', 'FORWARD',
] as const;
const CODING_AND_CODEBOOK_VALUES = [
  'AI', 'HUMAN', 'CONSENSUS', 'VALID', 'VALID_WITH_FLAGS', 'INVALID', 'NEEDS_REVIEW',
  'VERIFIED', 'UNVERIFIED', 'CODED', 'OK', 'single_choice', 'multi_choice', 'item_list',
  'measurement', 'text', 'boolean', 'evidence_ref', 'DT_SELF', 'DT_FUNCTIONAL',
  'DT_FUNCTIONAL_CANDIDATE', 'NO_TWIN', 'UNCLEAR', 'HOST', 'TARGET', 'SIMULATED', 'NR', 'NA',
  'MCU', 'SBC', 'ACCEL', 'FPGA_SOC', 'IPC_PLC', 'MOBILE', 'EDGE_SERVER', 'RT_SIM', 'DESKTOP',
  'SERVER', 'CLOUD', 'TWIN_HOST', 'GATEWAY', 'SENSING', 'PLANT_EMULATOR', 'TRAINING_ONLY',
  'EDGE_ONLY', 'EDGE_FOG', 'EDGE_CLOUD', 'FOG_CENTRED', 'LATENCY', 'MEMORY', 'ENERGY',
  'THERMAL', 'NETWORK', 'COMPUTE_UTIL', 'SIZE_MASS', 'RUNTIME', 'TRAINING', 'MAINS',
  'VEHICLE', 'BATTERY', 'HARVEST', 'MIXED', 'LAB', 'HIL', 'SCALED', 'FIELD', 'REAL', 'EMULATED',
  'PRECISION_AQUACULTURE', 'MANUF', 'AQUACULTURE', 'MOBILITY', 'AERO', 'CITY', 'CIVIL',
  'AGRI_CEA', 'AGRI_OTHER', 'HEALTH',
] as const;
const DISAGREEMENT_AND_SAMPLE_ALIASES = [
  ...DISAGREEMENT_LABELS, 'INTENDED_CHANGE', ...SAMPLE_TYPES,
  'STAGE1_EXCLUSION_AUDIT', 'STAGE2_EXCLUSION_AUDIT', 'REPEAT_RUN_AUDIT',
  'RUN_RECONCILED', 'INTER_RATER_AUDIT', 'BLIND_CODING_SAMPLE',
] as const;
const FULLTEXT_AND_HYGIENE_VALUES = [
  ...RETRIEVAL_STATUSES, ...NOT_RETRIEVED_REASONS, ...RETRIEVAL_SOURCES,
  ...FILE_MATCH_METHODS, ...FILE_CHECK_STATUSES, ...FILE_CHECK_DECISION_ACTIONS,
  'ALL_SOUGHT', 'FLAGGED_TEXT', 'TOO_SHORT', 'GARBLED',
] as const;

describe('ENUM_DISPLAY_LABELS completeness', () => {
  const enumGroups: Record<string, readonly string[]> = {
    BACKUP_TRIGGERS,
    RUN_STATUSES,
    JOB_STATUSES,
    RUN_KINDS,
    RUN_TARGET_SCOPES,
    STAGES,
    SCREENING_DECISIONS_AND_CRITERIA,
    EXCLUSION_AND_QA_CODES,
    NEEDS_HUMAN_REASONS,
    QUOTE_MATCH_TYPES,
    QA_BANDS_AND_CONFIDENCE,
    SEARCH_ARMS_AND_METHODS,
    IMPORT_FORMATS,
    DEDUPE_AND_PROVENANCE_VALUES,
    PROTOCOL_AND_SYSTEM_STATUSES,
    JOURNEY_AND_DERIVATIVE_STATUSES,
    CODING_AND_CODEBOOK_VALUES,
    DISAGREEMENT_AND_SAMPLE_ALIASES,
    FULLTEXT_AND_HYGIENE_VALUES,
  };

  for (const [groupName, values] of Object.entries(enumGroups)) {
    it(`has non-empty display labels for every value in ${groupName}`, () => {
      for (const code of values) {
        expect(
          ENUM_DISPLAY_LABELS[code],
          `Missing ENUM_DISPLAY_LABELS entry for '${code}' in ${groupName}`,
        ).toBeDefined();
        expect(ENUM_DISPLAY_LABELS[code]!.trim().length).toBeGreaterThan(0);
        expect(() => formatEnumLabel(code)).not.toThrow();
        expect(formatEnumLabel(code)).toBe(ENUM_DISPLAY_LABELS[code]);
      }
    });
  }

  it('returns an em-dash for null, undefined, or empty values and throws on unknown codes in non-production', () => {
    expect(formatEnumLabel(null)).toBe('—');
    expect(formatEnumLabel(undefined)).toBe('—');
    expect(formatEnumLabel('')).toBe('—');
    expect(() => formatEnumLabel('UNKNOWN_ENUM_CODE_XYZ')).toThrow(
      /Unknown enum code encountered in formatEnumLabel: 'UNKNOWN_ENUM_CODE_XYZ'/,
    );
  });

  it('strips leading letter prefixes in formatSectionLabel', () => {
    expect(formatSectionLabel('A. Metadata')).toBe('Metadata');
    expect(formatSectionLabel(null)).toBe('');
  });
});
