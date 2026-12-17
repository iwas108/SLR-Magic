import type {
  AuditEventRepositoryPort,
  BackupEnginePort,
  BackupRepositoryPort,
  ClockPort,
  ProjectRepositoryPort,
} from '@/application/ports';
import type { TechnicalErrorCode } from '@/domain/screening/types';
import { canonicalJsonStringify, sha256Hex } from '@/domain/shared/sha256';
import { generateUlid } from '@/domain/shared/ulid';

export interface TechnicalRemediationCandidateRow {
  readonly stageResultId: string;
  readonly runId: string;
  readonly llmCallId: string;
  readonly recordId: string;
  readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
  readonly title: string;
  readonly outcomeStatus: string | null;
  readonly errorCode: string | null;
  readonly decision: string | null;
  readonly primaryCode: string | null;
  readonly qaTotal: number | null;
  readonly needsHumanReasonsJson: string;
  readonly payloadJson: string;
  readonly callWarning: string | null;
  readonly callErrorCode: string | null;
  readonly createdAt: string;
}

export interface InvalidCodingRecordRow {
  readonly codingRecordId: string;
  readonly recordId: string;
  readonly title: string;
  readonly status: string;
}

export interface AppliedRemediationInsertItem {
  readonly newStageResultId: string;
  readonly auditEventId: string;
  readonly previousStageResultId: string;
  readonly runId: string;
  readonly llmCallId: string;
  readonly recordId: string;
  readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
  readonly targetErrorCode: TechnicalErrorCode;
  readonly payloadJson: string;
  readonly derivedJson: string;
  readonly needsHumanReasonsJson: string;
  readonly auditPayloadJson: string;
  readonly createdAt: string;
}

export interface TechnicalRemediationRepositoryPort {
  listRemediationCandidates(projectId: string): TechnicalRemediationCandidateRow[];
  listInvalidCodingRecords(projectId: string): InvalidCodingRecordRow[];
  countRemediatedEventsByDryRunHash(projectId: string, dryRunHash: string): number;
  countTotalRemediatedEvents(projectId: string): number;
  applyRemediationBatch(projectId: string, items: readonly AppliedRemediationInsertItem[]): number;
}

export interface RemediateTechnicalErrorsDeps {
  readonly projects: ProjectRepositoryPort;
  readonly technicalRemediation: TechnicalRemediationRepositoryPort;
  readonly backupEngine: BackupEnginePort;
  readonly backups: BackupRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly appSettings?: import('../ports').AppSettingsRepositoryPort;
  readonly clock: ClockPort;
}

export interface RemediationCandidate {
  readonly runId: string;
  readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
  readonly recordId: string;
  readonly title: string;
  readonly currentStageResultId: string;
  readonly currentDecision: string | null;
  readonly currentPrimaryCode: string | null;
  readonly targetOutcomeStatus: 'NOT_ASSESSED';
  readonly targetErrorCode: TechnicalErrorCode;
  readonly matchReason: string;
}

export interface TechnicalRemediationReport {
  readonly mode: 'DRY_RUN' | 'APPLY';
  readonly projectId: string;
  readonly dryRunHash: string;
  readonly candidateCount: number;
  readonly invalidCodingCount: number;
  readonly remediatedCount: number;
  readonly alreadyRemediatedCount: number;
  readonly backupPath: string | null;
  readonly backupSha256: string | null;
  readonly candidates: readonly RemediationCandidate[];
  readonly invalidCodingRecords: readonly InvalidCodingRecordRow[];
}

const KNOWN_ERROR_CODES: readonly TechnicalErrorCode[] = [
  'PDF_LIMIT_EXCEEDED',
  'OUTPUT_TOKEN_CUTOFF',
  'PDF_EXTRACTION_FAILED',
  'PDF_MISSING_ON_DISK',
  'LLM_TIMEOUT',
  'LLM_HTTP_ERROR',
  'SCHEMA_VALIDATION_FAILED',
  'PARSE_FAILED',
];

export function inferTechnicalErrorCode(row: TechnicalRemediationCandidateRow): {
  readonly errorCode: TechnicalErrorCode;
  readonly matchReason: string;
} {
  for (const code of KNOWN_ERROR_CODES) {
    if (row.needsHumanReasonsJson.includes(code)) {
      return { errorCode: code, matchReason: `needsHumanReasons:${code}` };
    }
  }
  if (row.payloadJson.includes('PDF limit exceeded')) {
    return { errorCode: 'PDF_LIMIT_EXCEEDED', matchReason: 'payload:PDF limit exceeded' };
  }
  if (row.callWarning === 'OUTPUT_TOKEN_CUTOFF') {
    return { errorCode: 'OUTPUT_TOKEN_CUTOFF', matchReason: 'llmCall:OUTPUT_TOKEN_CUTOFF' };
  }
  const matchedCallCode = KNOWN_ERROR_CODES.find((c) => c === row.errorCode || c === row.callErrorCode);
  if (matchedCallCode) {
    return { errorCode: matchedCallCode, matchReason: `errorCode:${matchedCallCode}` };
  }
  return { errorCode: 'PARSE_FAILED', matchReason: 'payload:absent_or_technical_failure' };
}

export function buildDryRunReport(
  deps: RemediateTechnicalErrorsDeps,
  projectId: string
): TechnicalRemediationReport {
  const rows = deps.technicalRemediation.listRemediationCandidates(projectId);
  const invalidCodingRecords = deps.technicalRemediation.listInvalidCodingRecords(projectId);
  const candidates: RemediationCandidate[] = rows
    .map((row) => {
      const inferred = inferTechnicalErrorCode(row);
      return {
        runId: row.runId,
        stage: row.stage,
        recordId: row.recordId,
        title: row.title,
        currentStageResultId: row.stageResultId,
        currentDecision: row.decision,
        currentPrimaryCode: row.primaryCode,
        targetOutcomeStatus: 'NOT_ASSESSED' as const,
        targetErrorCode: inferred.errorCode,
        matchReason: inferred.matchReason,
      };
    })
    .sort((a, b) =>
      `${a.stage}:${a.runId}:${a.recordId}:${a.currentStageResultId}`.localeCompare(
        `${b.stage}:${b.runId}:${b.recordId}:${b.currentStageResultId}`
      )
    );

  const dryRunHash = sha256Hex(canonicalJsonStringify({ projectId, candidates, invalidCodingRecords }));
  const alreadyRemediatedCount = deps.technicalRemediation.countTotalRemediatedEvents(projectId);

  return {
    mode: 'DRY_RUN',
    projectId,
    dryRunHash,
    candidateCount: candidates.length,
    invalidCodingCount: invalidCodingRecords.length,
    remediatedCount: 0,
    alreadyRemediatedCount,
    backupPath: null,
    backupSha256: null,
    candidates,
    invalidCodingRecords,
  };
}

export function buildAppliedItem(params: {
  readonly deps: RemediateTechnicalErrorsDeps;
  readonly row: TechnicalRemediationCandidateRow;
  readonly candidate: RemediationCandidate;
  readonly dryRunHash: string;
  readonly backupPath: string | null;
  readonly backupSha256: string | null;
  readonly createdAt: string;
  readonly nowMs: number;
}): AppliedRemediationInsertItem {
  const newStageResultId = generateUlid(params.nowMs, params.deps.clock.randomBytes(10));
  const auditEventId = generateUlid(params.nowMs, params.deps.clock.randomBytes(10));
  const derivedJson =
    params.candidate.stage === 'STAGE_3'
      ? JSON.stringify({
          qaTotal: null, qaBand: null, numericScores: {},
          thresholdsUsed: { highMin: 6, moderateMin: 4 },
          needsHuman: true, needsHumanReasons: [params.candidate.targetErrorCode], quoteChecks: [],
        })
      : JSON.stringify({
          decision: null, primaryCode: null, allCodes: [],
          needsHuman: true, needsHumanReasons: [params.candidate.targetErrorCode], quoteChecks: [],
        });

  return {
    newStageResultId,
    auditEventId,
    previousStageResultId: params.candidate.currentStageResultId,
    runId: params.row.runId,
    llmCallId: params.row.llmCallId,
    recordId: params.row.recordId,
    stage: params.candidate.stage,
    targetErrorCode: params.candidate.targetErrorCode,
    payloadJson: JSON.stringify({
      absent: true, outcome: 'NOT_ASSESSED', reason: params.candidate.targetErrorCode,
      errorCode: params.candidate.targetErrorCode,
      detail: `Remediated from ${params.candidate.currentStageResultId} (${params.candidate.matchReason})`,
      remediatedFromStageResultId: params.candidate.currentStageResultId,
      previousDecision: params.candidate.currentDecision,
      previousPrimaryCode: params.candidate.currentPrimaryCode,
    }),
    derivedJson,
    needsHumanReasonsJson: JSON.stringify([params.candidate.targetErrorCode]),
    auditPayloadJson: JSON.stringify({
      backupPath: params.backupPath, backupSha256: params.backupSha256, dryRunHash: params.dryRunHash,
      runId: params.row.runId, stage: params.candidate.stage, recordId: params.row.recordId,
      previousStageResultId: params.candidate.currentStageResultId,
      newStageResultId, targetErrorCode: params.candidate.targetErrorCode,
    }),
    createdAt: params.createdAt,
  };
}
