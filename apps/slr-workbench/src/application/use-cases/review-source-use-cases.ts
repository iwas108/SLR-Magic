import type { FilePageText, StoredFile } from '@/domain/fulltext/fulltext-rules';
import { selectActiveFileForRecord } from '@/domain/fulltext/active-file-selection';
import {
  isFileEligibleForScreening,
  type FileCheckDecisionRecord,
  type FileCheckRecord,
} from '@/domain/fulltext/pdf-checks';
import type { CanonicalRecord } from '@/domain/identification/types';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import type { HumanDecision, StageResult } from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';
import type { ScreeningUseCaseDeps } from './screening-dto';

export interface RecordSourceDetailDto {
  readonly recordId: string;
  readonly record?: CanonicalRecord | null;
  readonly latestStageResult?: StageResult | null;
  readonly latestHumanDecision?: HumanDecision | null;
  readonly activeFile: StoredFile | null;
  readonly fileCheck: FileCheckRecord | null;
  readonly fileDecision: FileCheckDecisionRecord | null;
  readonly fileNeedsCheck: boolean;
  readonly pages: ReadonlyArray<FilePageText>;
}

export function getRecordSourceDetail(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  recordId: string,
  options?: {
    readonly stage?: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
    readonly protocolVersionId?: string;
  }
): Result<RecordSourceDetailDto> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }

  const record = deps.identification.findRecordById(projectId, recordId);
  if (!record) {
    return err('NOT_FOUND', `Record not found (id: ${recordId}).`);
  }

  const stage = options?.stage ?? 'STAGE_1';
  const allProtocols = deps.protocols.listByProject(projectId);
  const activeProtocol = selectActiveProtocolVersion(allProtocols, options?.protocolVersionId);
  const activePvId = activeProtocol?.id ?? '';
  const stageSourcePvId = resolveStageSourceVersion(
    deps.protocols,
    projectId,
    activePvId,
    stage
  ).sourceVersionId;

  const stageResults = deps.screening.listStageResults(projectId, stage, stageSourcePvId);
  const recResults = stageResults.filter((r) => r.recordId === recordId);
  const latestStageResult = recResults.length > 0 ? recResults[recResults.length - 1]! : null;

  const humanDecisions = deps.screening.listHumanDecisions(projectId, stage);
  const recHuman = humanDecisions.filter((h) => h.recordId === recordId && h.mode === 'STANDARD');
  const latestHumanDecision = recHuman.length > 0 ? recHuman[recHuman.length - 1]! : null;

  const files = deps.fulltexts.listFiles(projectId).filter((f) => f.recordId === recordId);
  const activeFile = selectActiveFileForRecord({
    recordId,
    files,
    getFileDecision: (fileId) => deps.fulltexts.findLatestDecisionByFile(projectId, fileId),
  });

  if (!activeFile) {
    const latestFile = files.length > 0 ? files[files.length - 1]! : null;
    const fileDecision = latestFile ? deps.fulltexts.findLatestDecisionByFile(projectId, latestFile.id) : null;
    const fileCheck = latestFile ? deps.fulltexts.findLatestCheckByFile(projectId, latestFile.id) : null;

    const fallbackFile = deps.fulltexts.findLatestAnyFileByRecord(projectId, recordId);
    const isDeletedFile = Boolean(fallbackFile?.deletedAt);
    const pages = isDeletedFile && fallbackFile ? deps.fulltexts.listFileTextsByFile(projectId, fallbackFile.id) : [];

    return ok({
      recordId,
      record,
      latestStageResult,
      latestHumanDecision,
      activeFile: isDeletedFile ? fallbackFile : null,
      fileCheck,
      fileDecision,
      fileNeedsCheck: Boolean(fileDecision?.action === 'REJECT'),
      pages,
    });
  }

  const fileCheck = deps.fulltexts.findLatestCheckByFile(projectId, activeFile.id);
  const fileDecision = deps.fulltexts.findLatestDecisionByFile(projectId, activeFile.id);
  const fileNeedsCheck = !isFileEligibleForScreening(fileCheck, fileDecision);
  const pages = deps.fulltexts.listFileTextsByFile(projectId, activeFile.id);

  return ok({
    recordId,
    record,
    latestStageResult,
    latestHumanDecision,
    activeFile,
    fileCheck,
    fileDecision,
    fileNeedsCheck,
    pages,
  });
}
