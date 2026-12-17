import type { CodingRecordEntity } from '../coding/types';
import type { CodebookDef } from '../coding/validate';
import type { CanonicalRecord } from '../identification/types';
import type {
  EffectiveScreeningStatus,
  ExclusionCode,
  HumanDecision,
  ScreeningDecision,
  StageQuoteLocationItem,
  StageResult,
  TechnicalOutcomeStatus,
} from '../screening/types';

export interface VerificationPackStage2Criterion {
  readonly status: string;
  readonly rationale: string;
  readonly quotes: readonly StageQuoteLocationItem[];
  readonly needs_human: boolean;
}

export interface VerificationPackRuntimeItem {
  readonly dimension: string;
  readonly metric_type: string;
  readonly metric_verbatim: string;
  readonly value: string;
  readonly unit: string;
  readonly statistic: string;
  readonly scope: string;
  readonly measured_on: string;
  readonly phase: string;
  readonly device_ref: string;
  readonly quote: string | null;
  readonly location: string;
  readonly evidence_ids: readonly string[];
  readonly rmn: 'R' | 'M';
}

export interface VerificationPackHardwareUnit {
  readonly unit_id: string;
  readonly model_verbatim: string;
  readonly tier: string;
  readonly role: string;
}

export interface VerificationPackModelItem {
  readonly name_verbatim: string;
  readonly family: string;
  readonly function: string;
  readonly host: string;
  readonly role: string;
  readonly device_ref: string;
}

export interface VerificationPackDerivedFlags {
  readonly NO_R_DESPITE_EC6: boolean;
  readonly TARGET_NOT_EDGE_TWIN_HOST: boolean;
  readonly off_edge_twin_host: boolean;
  readonly hil_flag: boolean;
  readonly partial_emulation_flag: boolean;
  readonly core_triad_R: boolean;
  readonly updated_on_edge: boolean | 'NR';
  readonly accuracy_off_target_after_optimisation: boolean | 'NR';
  readonly validation_flags: readonly string[];
  readonly active_flags: readonly string[];
}

export interface VerificationPackIncludeItem {
  readonly record_id: string;
  readonly short_id: string;
  readonly title: string;
  readonly authors: string;
  readonly year: number | null;
  readonly doi: string | null;
  readonly pdf_filename: string | null;
  readonly pdf_stored_path: string | null;
  readonly pdf_original_path?: string;
  readonly stage2: {
    readonly decision: string | null;
    readonly source: string;
    readonly primary_code: string | null;
    readonly all_codes: readonly string[];
    readonly human_rationale: string | null;
    readonly human_decided_at: string | null;
    readonly model_decision: string | null;
    readonly twin_label: string | null;
    readonly hil: boolean | null;
    readonly criteria: Readonly<
      Record<'EC-4' | 'EC-5' | 'EC-6' | 'EC-7' | 'EC-8' | 'EC-9', VerificationPackStage2Criterion | null>
    >;
  };
  readonly stage4_blind_locked?: boolean;
  readonly stage4: {
    readonly coding_id: string;
    readonly coder_type: string;
    readonly status: string;
    readonly codebook_version: string;
    readonly created_at: string;
    readonly rmn_by_dimension: Readonly<Record<string, 'R' | 'M' | 'N'>>;
    readonly r_count_by_dimension: Readonly<Record<string, number>>;
    readonly runtime_measurements: readonly VerificationPackRuntimeItem[];
    readonly hardware_units: readonly VerificationPackHardwareUnit[];
    readonly models: readonly VerificationPackModelItem[];
    readonly derived_flags: VerificationPackDerivedFlags;
  } | null;
}

export interface VerificationPackDocument {
  readonly schema_version: 'm5.40-verification-pack-v1';
  readonly project_id: string;
  readonly exported_at: string;
  readonly protocol_version_id: string | null;
  readonly protocol_semver: string | null;
  readonly included_count: number;
  readonly includes: readonly VerificationPackIncludeItem[];
}

export interface VerificationPackRecordInput {
  readonly record: CanonicalRecord;
  readonly stage2Status: EffectiveScreeningStatus;
  readonly codingRecord: CodingRecordEntity | null;
  readonly stage4BlindLocked?: boolean;
  readonly codebook: CodebookDef;
  readonly pdfFilename: string | null;
  readonly pdfStoredPath: string | null;
  readonly pdfOriginalPath: string | null;
}

export interface VerificationPackDecisionChangeItem {
  readonly record_id: string;
  readonly short_id: string;
  readonly title: string;
  readonly previous_effective_decision: ScreeningDecision | null;
  readonly current_effective_decision: ScreeningDecision | null;
  readonly criterion: ExclusionCode | null;
  readonly human_note: string | null;
  readonly timestamp: string;
}

export interface VerificationPackDecisionsSinceDocument {
  readonly schema_version: 'm5.40.3-decisions-since-v1';
  readonly project_id: string;
  readonly exported_at: string;
  readonly protocol_version_id: string | null;
  readonly protocol_semver: string | null;
  readonly since_date: string;
  readonly since_iso: string;
  readonly changed_count: number;
  readonly decisions: readonly VerificationPackDecisionChangeItem[];
}

export interface VerificationPackStage2HistoryInput {
  readonly record: CanonicalRecord;
  readonly stageResults: readonly StageResult[];
  readonly humanDecisions: readonly HumanDecision[];
}

export interface VerificationPackStage2StatusSnapshot {
  readonly source: 'HUMAN' | 'AI' | 'UNSCREENED';
  readonly decision: ScreeningDecision | null;
  readonly primary_code: ExclusionCode | null;
  readonly all_codes: readonly ExclusionCode[];
  readonly needs_human: boolean;
  readonly outcome_status: TechnicalOutcomeStatus;
}

export interface VerificationPackTiebreakRecordItem {
  readonly record_id: string;
  readonly short_id: string;
  readonly title: string;
  readonly tied_human_decision_timestamps: readonly string[];
  readonly tied_stage_result_timestamps: readonly string[];
  readonly status_differs: boolean;
  readonly status_with_rowid_asc: VerificationPackStage2StatusSnapshot;
  readonly status_without_tiebreak: VerificationPackStage2StatusSnapshot | null;
}

export interface VerificationPackTiebreakCheckDocument {
  readonly schema_version: 'm5.40.4-tiebreak-check-v1';
  readonly project_id: string;
  readonly exported_at: string;
  readonly protocol_version_id: string | null;
  readonly protocol_semver: string | null;
  readonly tied_record_count: number;
  readonly differing_status_count: number;
  readonly records: readonly VerificationPackTiebreakRecordItem[];
}
