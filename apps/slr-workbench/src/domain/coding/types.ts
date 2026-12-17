export type CoderType = 'AI' | 'HUMAN' | 'CONSENSUS';

export type CodingRole = 'FULL_REVIEW' | 'BLIND_CORE_CHECK';

export function isBlindCoreCodingRole(role: string | null | undefined): boolean {
  return role === 'BLIND_CORE_CHECK';
}

export function normalizeCodingRole(role: string | null | undefined): CodingRole {
  return role === 'BLIND_CORE_CHECK' ? 'BLIND_CORE_CHECK' : 'FULL_REVIEW';
}

export type CodingRecordStatus = 'VALID' | 'VALID_WITH_FLAGS' | 'INVALID' | 'INCOMPLETE';

export type CodingValidationSeverity = 'ERROR' | 'WARNING';

export type CodingValidationStatus = 'VALID' | 'VALID_WITH_FLAGS' | 'INVALID' | 'INCOMPLETE';

export type QuoteVerificationStatus =
  | 'EXACT'
  | 'FUZZY'
  | 'ELLIPSIS'
  | 'NORMALISED'
  | 'TABLE_CELLS'
  | 'NOT_REQUIRED'
  | 'UNVERIFIED'
  | 'CHECK_IN_PDF_VISUAL';

export type RuntimeDimension =
  | 'LATENCY'
  | 'MEMORY'
  | 'ENERGY'
  | 'THERMAL'
  | 'NETWORK'
  | 'COMPUTE_UTIL'
  | 'SIZE_MASS';

export type RuntimeReportingStatus = 'R' | 'M' | 'N';

export interface Stage4EvidenceItem {
  readonly id: string;
  readonly quote: string;
  readonly location: string;
  readonly quote_verified?: QuoteVerificationStatus;
  readonly page?: number | null;
}

export interface Stage4FieldSingleChoice {
  readonly codes: readonly string[];
  readonly other_text?: string;
  readonly evidence_ids: readonly string[];
  readonly confidence?: 'HIGH' | 'MEDIUM' | 'LOW';
  readonly needs_review?: boolean;
}

export interface Stage4ItemListItem {
  readonly model_verbatim?: string;
  readonly tier?: string;
  readonly role?: string;
  readonly dimension?: RuntimeDimension | string;
  readonly metric_verbatim?: string;
  readonly value?: string;
  readonly unit?: string;
  readonly measured_on?: 'TARGET' | 'HOST' | 'SIMULATED' | 'NR' | string;
  readonly phase?: 'RUNTIME' | 'TRAINING' | 'NR' | string;
  readonly location?: string;
  readonly evidence_ids: readonly string[];
  readonly [subfield: string]: unknown;
}

export interface Stage4FieldItemList {
  readonly status: 'CODED' | 'NR';
  readonly items: readonly Stage4ItemListItem[];
  readonly confidence?: 'HIGH' | 'MEDIUM' | 'LOW';
  readonly needs_review?: boolean;
}

export interface Stage4FieldMeasurement {
  readonly status?: 'CODED' | 'NR';
  readonly codes?: readonly string[];
  readonly value?: string | number | boolean;
  readonly unit?: string;
  readonly single_run?: boolean;
  readonly location?: string;
  readonly evidence_text?: string;
  readonly evidence_ids?: readonly string[];
  readonly other_text?: string;
  readonly confidence?: 'HIGH' | 'MEDIUM' | 'LOW';
  readonly needs_review?: boolean;
}

export type Stage4FieldEntry =
  | Stage4FieldSingleChoice
  | Stage4FieldItemList
  | Stage4FieldMeasurement;

export function isStage4FieldItemList(
  field: Stage4FieldEntry
): field is Stage4FieldItemList {
  return (
    typeof field === 'object' &&
    field !== null &&
    'status' in field &&
    ((field as Stage4FieldItemList).status === 'CODED' ||
      (field as Stage4FieldItemList).status === 'NR') &&
    Array.isArray((field as Stage4FieldItemList).items)
  );
}

export function isStage4FieldMeasurement(
  field: Stage4FieldEntry
): field is Stage4FieldMeasurement {
  if (typeof field !== 'object' || field === null || isStage4FieldItemList(field)) {
    return false;
  }
  const rec = field as unknown as Record<string, unknown>;
  if (Array.isArray(rec.codes)) {
    return false;
  }
  return (
    rec.status === 'CODED' ||
    rec.status === 'NR' ||
    typeof rec.value === 'string' ||
    typeof rec.value === 'number' ||
    typeof rec.value === 'boolean' ||
    typeof rec.unit === 'string' ||
    typeof rec.single_run === 'boolean'
  );
}

export interface Stage4Payload {
  readonly evidence: readonly Stage4EvidenceItem[];
  readonly fields: Readonly<Record<string, Stage4FieldEntry>>;
  readonly [key: string]: unknown;
}

export interface CodingValidationFlag {
  readonly fieldId?: string;
  readonly rule: string;
  readonly message: string;
  readonly severity: CodingValidationSeverity;
}

export interface CodingValidationResult {
  readonly status: CodingValidationStatus;
  readonly flags: readonly CodingValidationFlag[];
  readonly unverifiedQuotes: readonly string[];
}

export interface CodingDerivedVariables {
  readonly status_LATENCY: RuntimeReportingStatus;
  readonly status_MEMORY: RuntimeReportingStatus;
  readonly status_ENERGY: RuntimeReportingStatus;
  readonly status_THERMAL: RuntimeReportingStatus;
  readonly status_NETWORK: RuntimeReportingStatus;
  readonly status_COMPUTE_UTIL: RuntimeReportingStatus;
  readonly status_SIZE_MASS: RuntimeReportingStatus;
  readonly lowest_twin_tier: string;
  readonly agri_label: string;
  readonly full_footprint?: boolean;
  readonly hil_flag: boolean;
  readonly accuracy_on_edge_level?: 'ON_TARGET' | 'OFF_TARGET_ONLY' | 'NR' | 'NA';
  readonly accuracy_off_target_after_optimisation?: boolean | 'NR';
  readonly [key: string]: unknown;
}

export interface CodingRecordEntity {
  readonly id: string;
  readonly projectId: string;
  readonly recordId: string;
  readonly protocolVersionId: string | null;
  readonly coderType: CoderType;
  readonly coderId: string;
  readonly codebookVersion: string;
  readonly codebookSha256: string;
  readonly promptTemplateId: string;
  readonly promptHash: string;
  readonly llmAuditLogId: string | null;
  readonly payload: Stage4Payload;
  readonly validation: CodingValidationResult;
  readonly derived: CodingDerivedVariables;
  readonly status: CodingRecordStatus;
  readonly codingRole?: CodingRole | null;
  readonly studyStatus?: 'AI_ONLY' | 'IN_REVIEW' | 'VERIFIED';
  readonly supersededBy: string | null;
  readonly createdAt: string;
}

export interface ProtocolAmendmentEntity {
  readonly id: string;
  readonly projectId: string;
  readonly fromProtocolVersion: string;
  readonly toProtocolVersion: string;
  readonly fieldId: string;
  readonly fromCode: string;
  readonly newCode: string;
  readonly newLabel: string;
  readonly rationale: string;
  readonly author?: string;
  readonly affectedRecordsCount: number;
  readonly createdAt: string;
}
