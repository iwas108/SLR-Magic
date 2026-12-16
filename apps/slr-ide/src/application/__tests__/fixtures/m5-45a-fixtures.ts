import fs from 'node:fs';
import path from 'node:path';
import type { CodingRecordEntity, Stage4Payload } from '@/domain/coding/types';
import type { IdentificationUseCaseDeps } from '../../use-cases/identification-dto';
import { createManualRecord } from '../../use-cases/manual-and-v1-import-use-cases';
import { freezeProtocol, seedProtocolFromDocs, type ProtocolUseCaseDeps } from '../../use-cases/protocol-use-cases';
import type { ScreeningUseCaseDeps } from '../../use-cases/screening-dto';

type FixtureDeps = IdentificationUseCaseDeps &
  ProtocolUseCaseDeps &
  Pick<ScreeningUseCaseDeps, 'screening' | 'fulltexts'>;

export function seedFrozenV2Protocol(
  container: ProtocolUseCaseDeps,
  projectId: string
): { readonly protocolId: string; readonly codebookVersion: string } {
  const v1 = seedProtocolFromDocs(container, projectId);
  if (!v1.ok) throw new Error('seed v1 failed');
  const frozen1 = freezeProtocol(container, projectId, v1.value.id);
  if (!frozen1.ok) throw new Error('freeze v1 failed');
  const docsPath = fs.existsSync(path.resolve(process.cwd(), 'docs/codebook_v2_draft.json'))
    ? path.resolve(process.cwd(), 'docs/codebook_v2_draft.json')
    : path.resolve(process.cwd(), '../docs/codebook_v2_draft.json');
  const codebookV2 = JSON.parse(fs.readFileSync(docsPath, 'utf8'));
  const protoId = `proto-v2-${projectId}`;
  container.protocols.insert(projectId, {
    ...frozen1.value,
    id: protoId,
    parentVersionId: frozen1.value.id,
    versionNumber: 2,
    semver: '2.3.0',
    status: 'FROZEN',
    codebook: codebookV2,
    createdAt: '2026-11-01T00:00:00Z',
    frozenAt: '2026-11-01T00:00:00Z',
  });
  return { protocolId: protoId, codebookVersion: codebookV2.version ?? '2.3.0' };
}

export function insertIncludedPaper(
  container: FixtureDeps,
  projectId: string,
  title: string,
  searchArm: 'S1' | 'BACKWARD_CITATION' | 'FORWARD_CITATION' | 'GS1' | 'GS2' | 'MANUAL'
): string {
  const res = createManualRecord(container, projectId, {
    title,
    authors: 'Author, A.',
    year: '2026',
    searchArm,
  });
  if (!res.ok || !res.value.recordId) throw new Error(`Failed to create ${title}`);
  const id = res.value.recordId;
  const nowIso = container.clock.nowIso();
  const fileId = `file-${id}`;
  container.fulltexts.insertFileWithTextsAndEvent(
    projectId,
    {
      id: fileId,
      projectId,
      recordId: id,
      relativePath: `pdfs/${projectId}/${id}.pdf`,
      fileName: `${id}.pdf`,
      fileSha256: `sha-${id}`,
      sizeBytes: 1024,
      pageCount: 2,
      matchedBy: 'MANUAL',
      createdAt: nowIso,
    },
    [],
    {
      id: `ret-${id}`,
      projectId,
      recordId: id,
      status: 'RETRIEVED',
      source: 'MANUAL',
      notRetrievedReason: null,
      fileId,
      detailJson: '{}',
      createdAt: nowIso,
    }
  );
  for (const stage of ['STAGE_1', 'STAGE_2', 'STAGE_3'] as const) {
    container.screening.insertHumanDecision(projectId, {
      id: `dec-${stage}-${id}`,
      projectId,
      recordId: id,
      stage,
      mode: 'STANDARD',
      sampleId: null,
      decision: 'INCLUDE',
      primaryCode: 'NONE',
      allCodes: [],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: `${stage} include`,
      protocolVersionId: null,
      createdAt: nowIso,
    });
  }
  return id;
}

export function makeStage4Coding(params: {
  id: string;
  projectId: string;
  recordId: string;
  protocolVersionId: string;
  codebookVersion: string;
  coderType: 'AI' | 'HUMAN';
  status: 'VALID' | 'VALID_WITH_FLAGS' | 'INCOMPLETE';
  latencyR: boolean;
  quoteText?: string;
  noREc6?: boolean;
  createdAt: string;
}): CodingRecordEntity {
  const quote = params.quoteText ?? `Quote for ${params.recordId}`;
  const evidence = params.quoteText === '' ? [] : [{ id: 'E1', quote, location: 'Sec. 3' }];
  const eRefs = evidence.length > 0 ? ['E1'] : [];
  const payload: Stage4Payload = {
    evidence,
    fields: {
      topology: { codes: ['EDGE_ONLY'], evidence_ids: eRefs },
      test_setting: { codes: ['LAB'], evidence_ids: eRefs },
      physical_twin_type: { codes: ['REAL'], evidence_ids: eRefs },
      hardware_units: {
        status: 'CODED',
        items: [{ unit_id: 'u1', model_verbatim: 'RPi 4', role: 'TWIN_HOST', tier: 'SBC', evidence_ids: eRefs }],
      },
      runtime_measurements: params.latencyR
        ? {
            status: 'CODED',
            items: [{
              dimension: 'LATENCY', metric_type: 'LAT_STEP', metric_verbatim: 'step time', value: '5', unit: 'ms',
              measured_on: 'TARGET', phase: 'RUNTIME', scope: 'MODEL', device_ref: 'u1', location: 'Sec. 3', evidence_ids: eRefs,
            }],
          }
        : { status: 'NR', items: [] },
    },
  };
  return {
    id: params.id,
    projectId: params.projectId,
    recordId: params.recordId,
    protocolVersionId: params.protocolVersionId,
    coderType: params.coderType,
    coderId: params.coderType === 'AI' ? 'gemini-test' : 'researcher',
    codebookVersion: params.codebookVersion,
    codebookSha256: 'sha',
    promptTemplateId: 'stage4_v2',
    promptHash: 'h',
    llmAuditLogId: null,
    payload,
    validation: {
      status: params.status,
      flags: params.noREc6 ? [{ rule: 'NO_R_DESPITE_EC6', message: 'No R despite EC-6', severity: 'WARNING' }] : [],
      unverifiedQuotes: [],
    },
    derived: {
      status_LATENCY: params.latencyR ? 'R' : 'N',
      status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N',
      status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N',
      lowest_twin_tier: 'SBC', agri_label: 'Other', hil_flag: false,
      NO_R_DESPITE_EC6: Boolean(params.noREc6),
    },
    status: params.status,
    supersededBy: null,
    createdAt: params.createdAt,
  };
}

export function seedStage4BatchCallAndResult(params: {
  container: Pick<FixtureDeps, 'screening'>;
  projectId: string;
  protocolId: string;
  runId: string;
  recordId: string;
  createdAt: string;
}): void {
  const { container, projectId, protocolId, runId, recordId, createdAt } = params;
  container.screening.insertRunWithJobs(
    projectId,
    {
      id: runId, projectId, protocolVersionId: protocolId, stage: 'STAGE_4', runKind: 'PRODUCTION',
      provider: 'MOCK', modelId: 'gemini-test', thinkingLevel: 'MEDIUM', temperature: 1,
      serviceTier: 'batch', maxOutputTokens: 16384, stream: false, concurrency: 1, minDelayMs: 0,
      budgetCapUsd: 10, spentUsd: 0.05, totalJobs: 1, completedJobs: 1, failedJobs: 0, status: 'COMPLETED',
      promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null,
      createdAt, startedAt: createdAt, finishedAt: createdAt,
    },
    [{ id: `job-${recordId}`, projectId, runId, recordId, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt, updatedAt: createdAt }]
  );
  container.screening.insertLlmCall(projectId, {
    id: `call-${recordId}`, projectId, runId, jobId: `job-${recordId}`, recordId, attemptNumber: 1,
    provider: 'MOCK', modelId: 'gemini-test', thinkingLevel: 'MEDIUM', status: 'completed',
    errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'batch', temperature: 1,
    maxOutputTokens: 16384, inputMethod: 'text_only', pdfSha256: null, fileUri: null,
    requestHash: `req-${recordId}`, rawResponseText: '{"secret":"RAW_JSON_LEAK_SB1"}', rawRequestJson: null,
    inputTokens: 1200, outputTokens: 350, thinkingTokens: 100, cachedTokens: 0, usageJson: null,
    costUsd: 0.02, durationMs: 4200, sdkVersion: '2.30.0', createdAt,
  });
  container.screening.insertStageResult(projectId, {
    id: `sr-${recordId}`, projectId, runId, llmCallId: `call-${recordId}`, recordId, stage: 'STAGE_4',
    payload: {} as never, derived: {} as never, decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [],
    qaTotal: null, qaBand: null, needsHuman: true, needsHumanReasons: ['MISSING_EVIDENCE'],
    quoteChecks: [{ criterionCode: 'EC-6', quote: 'SECRET_STAGE_RESULT_QUOTE_SB1', quoteVerified: true, matchType: 'EXACT', similarityScore: 1, page: 1 }],
    outcomeStatus: 'ASSESSED', errorCode: null, createdAt,
  });
}
