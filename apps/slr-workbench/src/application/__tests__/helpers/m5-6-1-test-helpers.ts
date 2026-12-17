import type {
  AbsentPayload,
  HumanDecision,
  NeedsHumanReason,
  RunRecord,
  Stage1DerivedResult,
} from '@/domain/screening/types';
import type { ScreeningRepositoryPort } from '../../ports';

export function makeRun(params: {
  id: string;
  projectId: string;
  protocolVersionId: string;
  stage: 'STAGE_1' | 'STAGE_2';
  runKind: 'PILOT' | 'PRODUCTION' | 'REPEAT_SAMPLE';
  createdAt: string;
}): RunRecord {
  return {
    id: params.id,
    projectId: params.projectId,
    protocolVersionId: params.protocolVersionId,
    stage: params.stage,
    runKind: params.runKind,
    provider: 'MOCK',
    modelId: 'mock-stage1-v2',
    thinkingLevel: 'LOW',
    temperature: 0,
    serviceTier: 'standard',
    maxOutputTokens: 2048,
    concurrency: 1,
    minDelayMs: 0,
    budgetCapUsd: 10,
    spentUsd: 0,
    status: 'COMPLETED',
    totalJobs: 1,
    completedJobs: 1,
    failedJobs: 0,
    promptSha256: 'p-sha',
    schemaSha256: 's-sha',
    modelDataSha256: 'm-sha',
    pdfTokensPerPage: 258,
    countedInputTokens: null,
    modelSpecVersion: 1,
    projectStageSettingsVersion: 1,
    departureReason: null,
    sampleSeed: null,
    primaryRunId: null,
    createdAt: params.createdAt,
    startedAt: params.createdAt,
    finishedAt: params.createdAt,
  };
}

export function insertStageResultWithCall(
  deps: {
    readonly screening: ScreeningRepositoryPort;
    readonly dbHandle: {
      readonly sqlite: {
        prepare(sql: string): { run(...args: unknown[]): unknown };
      };
    };
  },
  params: {
    id: string;
    projectId: string;
    runId: string;
    recordId: string;
    stage: 'STAGE_1' | 'STAGE_2';
    decision: 'INCLUDE' | 'EXCLUDE' | null;
    primaryCode?: 'NONE' | 'EC-1' | 'EC-2' | 'EC-4' | null;
    needsHuman?: boolean;
    needsHumanReasons?: readonly NeedsHumanReason[];
    createdAt: string;
  }
): void {
  const jobId = `job-${params.id}`;
  const callId = `call-${params.id}`;
  deps.dbHandle.sqlite
    .prepare(
      `INSERT OR IGNORE INTO jobs (id, project_id, run_id, record_id, status, attempts, last_error, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'SUCCEEDED', 1, NULL, ?, ?)`
    )
    .run(jobId, params.projectId, params.runId, params.recordId, params.createdAt, params.createdAt);

  deps.screening.insertLlmCall(params.projectId, {
    id: callId,
    projectId: params.projectId,
    runId: params.runId,
    jobId,
    recordId: params.recordId,
    provider: 'MOCK',
    attemptNumber: 1,
    modelId: 'mock-stage1-v2',
    thinkingLevel: 'LOW',
    status: 'completed',
    errorCode: null,
    errorMessage: null,
    interactionId: null,
    serviceTier: null,
    temperature: null,
    maxOutputTokens: null,
    inputMethod: 'text_only',
    pdfSha256: null,
    fileUri: null,
    requestHash: 'req-hash',
    rawResponseText: '{}',
    rawRequestJson: '{}',
    inputTokens: 100,
    outputTokens: 20,
    thinkingTokens: 0,
    cachedTokens: 0,
    usageJson: '{}',
    costUsd: 0,
    warning: null,
    durationMs: 10,
    sdkVersion: null,
    createdAt: params.createdAt,
  });

  const code = params.primaryCode === undefined
    ? (params.decision === 'EXCLUDE' ? 'EC-1' : params.decision === 'INCLUDE' ? 'NONE' : null)
    : params.primaryCode;
  const allCodes = code && code !== 'NONE' ? [code] : [];
  const needsHuman = params.needsHuman ?? (params.decision === null);
  const needsHumanReasons: readonly NeedsHumanReason[] =
    params.needsHumanReasons ?? (params.decision === null ? ['OUTPUT_TOKEN_CUTOFF'] : []);
  const payload: AbsentPayload = { absent: true, reason: 'OUTPUT_TOKEN_CUTOFF' };
  const derived: Stage1DerivedResult = {
    decision: params.decision,
    primaryCode: code,
    allCodes,
    needsHuman,
    needsHumanReasons,
    quoteChecks: [],
  };

  deps.screening.insertStageResult(params.projectId, {
    id: params.id,
    projectId: params.projectId,
    runId: params.runId,
    llmCallId: callId,
    recordId: params.recordId,
    stage: params.stage,
    payload,
    derived,
    decision: params.decision,
    primaryCode: code,
    allCodes,
    qaTotal: null,
    qaBand: null,
    needsHuman,
    needsHumanReasons,
    quoteChecks: [],
    createdAt: params.createdAt,
  });
}

export function makeHumanDecision(params: {
  id: string;
  projectId: string;
  protocolVersionId: string;
  recordId: string;
  stage: 'STAGE_1' | 'STAGE_2';
  decision: 'INCLUDE' | 'EXCLUDE' | null;
  mode: 'STANDARD' | 'BLIND_AUDIT' | 'INTRA_RATER';
  primaryCode?: 'NONE' | 'EC-1' | 'EC-4' | null;
  createdAt: string;
}): HumanDecision {
  const code = params.primaryCode === undefined
    ? (params.decision === 'EXCLUDE' ? 'EC-1' : params.decision === 'INCLUDE' ? 'NONE' : null)
    : params.primaryCode;
  return {
    id: params.id,
    projectId: params.projectId,
    protocolVersionId: params.protocolVersionId,
    recordId: params.recordId,
    stage: params.stage,
    decision: params.decision,
    primaryCode: code,
    allCodes: code && code !== 'NONE' ? [code] : [],
    qaScoresJson: null,
    qaTotal: null,
    qaBand: null,
    rationale: 'Test decision',
    mode: params.mode,
    sampleId: null,
    createdAt: params.createdAt,
  };
}
