import type { CodingDerivedVariables, CodingValidationResult, CodingValidationStatus, Stage4Payload } from '@/domain/coding/types';
import type { CanonicalRecord } from '@/domain/identification/types';
import type { ProtocolVersion } from '@/domain/protocol/protocol-version';
import type { RunRecord, StageResult } from '@/domain/screening/types';
import { generateUlid } from '@/domain/shared/ulid';
import type { CodingRepositoryPort } from '../ports/coding-ports';
import type { ScreeningUseCaseDeps } from './screening-dto';

export function saveStage4CodingEntityIfApplicable(params: {
  readonly deps: ScreeningUseCaseDeps;
  readonly projectId: string;
  readonly run: RunRecord;
  readonly protocol: ProtocolVersion;
  readonly record: CanonicalRecord;
  readonly builtStageResult: StageResult;
  readonly activeCallRecordId: string;
  readonly promptSha256: string;
}): void {
  const cr = (params.deps as unknown as { coding?: CodingRepositoryPort }).coding;
  if (!cr) return;

  const valObj = (params.builtStageResult as unknown as { validation?: CodingValidationResult }).validation;
  const valStatus = (valObj?.status ?? (params.builtStageResult.needsHuman ? 'VALID_WITH_FLAGS' : 'VALID')) as CodingValidationStatus;
  const entity = {
    id: generateUlid(params.deps.clock.nowMs(), params.deps.clock.randomBytes(10)),
    projectId: params.projectId,
    recordId: params.record.id,
    protocolVersionId: params.protocol.id,
    coderType: 'AI' as const,
    coderId: params.run.modelId,
    codebookVersion: params.protocol.codebook.version ?? '1.0.0',
    codebookSha256: params.protocol.codebook.content_sha256 ?? '',
    promptTemplateId: 'stage4_system',
    promptHash: params.promptSha256,
    llmAuditLogId: params.activeCallRecordId,
    payload: params.builtStageResult.payload as Stage4Payload,
    validation: valObj ?? { status: valStatus, flags: [], unverifiedQuotes: [] },
    derived: params.builtStageResult.derived as CodingDerivedVariables,
    status: valStatus,
    supersededBy: null,
    createdAt: params.builtStageResult.createdAt,
  };
  const curAi = cr.getCurrentByRecordId(params.projectId, params.record.id, 'AI');
  if (curAi) {
    cr.supersedeRecord(params.projectId, curAi.id, entity);
  } else {
    cr.insertCodingRecord(params.projectId, entity);
  }
}
