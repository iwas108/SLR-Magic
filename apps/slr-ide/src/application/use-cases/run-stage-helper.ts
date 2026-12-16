import {
  assembleFullTextForPrompt,
  assessFullTextHygiene,
  computeEffectiveRetrievalState,
  type StoredFile,
} from '@/domain/fulltext/fulltext-rules';
import {
  isFileEligibleForScreening,
  type FileCheckDecisionRecord,
  type FileCheckRecord,
} from '@/domain/fulltext/pdf-checks';
import type { CanonicalRecord } from '@/domain/identification/types';
import { renderStage4SystemPrompt } from '@/domain/protocol/codebook-renderer';
import {
  computeProtocolComponentHashes,
  type ProtocolVersion,
} from '@/domain/protocol/protocol-version';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import {
  computeEffectiveScreeningStatus,
  isStage1IncludedFinal,
  isStage2IncludedFinal,
} from '@/domain/screening/effective-status';
import type { EnabledStagesConfig } from '@/domain/project/workflow-config';
import { projectWorkflowConfigKey } from './project-workflow-use-cases';
import type { AppSettingsRepositoryPort } from '@/application/ports';
import {
  renderStage1UserPrompt,
  renderStage2Or3UserPrompt,
} from '@/domain/screening/prompt-and-cost';
import type { Result } from '@/domain/shared/result';
import { err, ok } from '@/domain/shared/result';
import { sha256Hex } from '@/domain/shared/sha256';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';
import { indexByRecord } from './validation-workbench-helper';
import type { ScreeningUseCaseDeps } from './screening-dto';

export function buildLatestEligibleFileMap(
  deps: Pick<ScreeningUseCaseDeps, 'fulltexts'>,
  projectId: string
): Map<string, StoredFile> {
  const files = deps.fulltexts.listFiles(projectId);
  if (files.length === 0) return new Map();

  const latestCheckByFile = new Map<string, FileCheckRecord>();
  for (const c of deps.fulltexts.listFileChecks(projectId)) {
    latestCheckByFile.set(c.fileId, c);
  }
  const latestDecisionByFile = new Map<string, FileCheckDecisionRecord>();
  for (const d of deps.fulltexts.listFileCheckDecisions(projectId)) {
    latestDecisionByFile.set(d.fileId, d);
  }

  const eligibleByRecord = new Map<string, StoredFile>();
  for (const f of files) {
    const check = latestCheckByFile.get(f.id) ?? null;
    const decision = latestDecisionByFile.get(f.id) ?? null;
    if (isFileEligibleForScreening(check, decision)) {
      eligibleByRecord.set(f.recordId, f);
    }
  }
  return eligibleByRecord;
}

export function findLatestEligibleFileByRecord(
  deps: Pick<ScreeningUseCaseDeps, 'fulltexts'>,
  projectId: string,
  recordId: string
): StoredFile | null {
  return buildLatestEligibleFileMap(deps, projectId).get(recordId) ?? null;
}

export function countTargetFileExtractorVersions(
  deps: Pick<ScreeningUseCaseDeps, 'fulltexts'>,
  projectId: string,
  targetRecords: ReadonlyArray<{ readonly id: string }>,
  eligibleFiles?: ReadonlyMap<string, StoredFile>
): { readonly v1FilesCount: number; readonly v2FilesCount: number } {
  const fileMap = eligibleFiles ?? buildLatestEligibleFileMap(deps, projectId);
  let v1FilesCount = 0;
  let v2FilesCount = 0;
  for (const r of targetRecords) {
    const file = fileMap.get(r.id) ?? deps.fulltexts.findLatestFileByRecord(projectId, r.id);
    if (!file) continue;
    const pages = deps.fulltexts.listFileTextsByFile(projectId, file.id);
    const maxVer = pages[0]?.extractorVersion ?? 1; // invariant-ok: default extractor version 1 when no pages
    if (maxVer >= 2) v2FilesCount += 1;
    else v1FilesCount += 1;
  }
  return { v1FilesCount, v2FilesCount };
}

export function getStagePromptAndSchemaConfig(
  protocol: ProtocolVersion,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4'
): {
  readonly systemPrompt: string;
  readonly userPromptTemplate: string;
  readonly responseSchema: Record<string, unknown>;
  readonly promptSha256: string;
  readonly schemaSha256: string;
} {
  const hashes = computeProtocolComponentHashes({
    semver: protocol.semver,
    criteria: protocol.criteria,
    prompts: protocol.prompts,
    schemas: protocol.schemas,
    codebook: protocol.codebook,
    qaThresholds: protocol.qaThresholds,
    stageSettingsSnapshot: protocol.stageSettingsSnapshot,
    hashScheme: protocol.hashScheme,
  });
  if (stage === 'STAGE_4') {
    const renderedSystem = renderStage4SystemPrompt(protocol.prompts.stage4.systemPrompt, protocol.codebook);
    return {
      systemPrompt: renderedSystem,
      userPromptTemplate: protocol.prompts.stage4.userPrompt,
      responseSchema: protocol.schemas.stage4,
      promptSha256: sha256Hex(`${hashes.stage4SystemRenderedSha256}:${hashes.stage4UserSha256}`),
      schemaSha256: hashes.stage4SchemaSha256,
    };
  }
  if (stage === 'STAGE_2') {
    return {
      systemPrompt: protocol.prompts.stage2.systemPrompt,
      userPromptTemplate: protocol.prompts.stage2.userPrompt,
      responseSchema: protocol.schemas.stage2,
      promptSha256: sha256Hex(`${hashes.stage2SystemSha256}:${hashes.stage2UserSha256}`),
      schemaSha256: hashes.stage2SchemaSha256,
    };
  }
  if (stage === 'STAGE_3') {
    return {
      systemPrompt: protocol.prompts.stage3.systemPrompt,
      userPromptTemplate: protocol.prompts.stage3.userPrompt,
      responseSchema: protocol.schemas.stage3,
      promptSha256: sha256Hex(`${hashes.stage3SystemSha256}:${hashes.stage3UserSha256}`),
      schemaSha256: hashes.stage3SchemaSha256,
    };
  }
  return {
    systemPrompt: protocol.prompts.stage1.systemPrompt,
    userPromptTemplate: protocol.prompts.stage1.userPrompt,
    responseSchema: protocol.schemas.stage1,
    promptSha256: sha256Hex(`${hashes.stage1SystemSha256}:${hashes.stage1UserSha256}`),
    schemaSha256: hashes.stage1SchemaSha256,
  };
}

export function loadRecordFullTextContext(
  deps: Pick<ScreeningUseCaseDeps, 'fulltexts'>,
  projectId: string,
  recordId: string
): {
  readonly fullText: string;
  readonly isGarbledOrShort: boolean;
  readonly needsCheck?: boolean;
} {
  const latestFile = findLatestEligibleFileByRecord(deps, projectId, recordId);
  if (!latestFile) {
    const anyFile = deps.fulltexts.findLatestFileByRecord(projectId, recordId);
    return { fullText: '', isGarbledOrShort: true, needsCheck: anyFile !== null };
  }
  const pages = deps.fulltexts.listFileTextsByFile(projectId, latestFile.id);
  const fullText = assembleFullTextForPrompt(pages);
  const hygiene = assessFullTextHygiene(pages);
  return {
    fullText,
    isGarbledOrShort: hygiene.needsHumanReview,
    needsCheck: false,
  };
}

export { loadRecordPdfDocument } from './run-pdf-loader';

export function renderUserPromptForStageRecord(
  deps: Pick<ScreeningUseCaseDeps, 'fulltexts'>,
  projectId: string,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4',
  template: string,
  record: CanonicalRecord
): string {
  if (stage === 'STAGE_1') return renderStage1UserPrompt(template, record);
  const { fullText } = loadRecordFullTextContext(deps, projectId, record.id);
  return renderStage2Or3UserPrompt(template, record, fullText);
}

export { validateAndBuildStageResult } from './run-stage-validator';

export function listStage4IncludedCanonicalRecords(
  deps: Pick<ScreeningUseCaseDeps, 'identification' | 'screening' | 'fulltexts' | 'protocols'> & { readonly appSettings?: AppSettingsRepositoryPort },
  projectId: string,
  options?: {
    readonly protocolVersionId?: string;
    readonly requireActiveFile?: boolean;
    readonly enabledStages?: EnabledStagesConfig;
  }
): CanonicalRecord[] {
  const wfCfg = deps.appSettings?.get<{ enabledStages?: EnabledStagesConfig }>(projectWorkflowConfigKey(projectId));
  const enabledStages = options?.enabledStages ?? wfCfg?.enabledStages;
  const stage2Enabled = enabledStages?.stage2 !== false;
  const listMeta = (deps.identification.listRecordMetadata ?? deps.identification.listRecords).bind(deps.identification);
  const canonical = listMeta(projectId).filter((r) => r.canonicalIntoId === null);
  const activePvId = options?.protocolVersionId ?? selectActiveProtocolVersion(deps.protocols.listByProject(projectId))?.id ?? '';
  const s1SourceId = resolveStageSourceVersion(deps.protocols, projectId, activePvId, 'STAGE_1').sourceVersionId;
  const s2SourceId = resolveStageSourceVersion(deps.protocols, projectId, activePvId, 'STAGE_2').sourceVersionId;
  const listSummary = (deps.screening.listStageResultsSummary ?? deps.screening.listStageResults).bind(deps.screening);
  const s1ResByRec = indexByRecord(listSummary(projectId, 'STAGE_1', s1SourceId));
  const s1HumByRec = indexByRecord(deps.screening.listHumanDecisions(projectId, 'STAGE_1'));
  const s2ResByRec = indexByRecord(listSummary(projectId, 'STAGE_2', s2SourceId));
  const s2HumByRec = indexByRecord(deps.screening.listHumanDecisions(projectId, 'STAGE_2'));
  const requireActiveFile = options?.requireActiveFile ?? true;
  const events = requireActiveFile ? deps.fulltexts.listRetrievalEvents(projectId) : [];
  const eligibleFiles = requireActiveFile ? buildLatestEligibleFileMap(deps, projectId) : null;
  const EMPTY_ARR: never[] = [];

  return canonical.filter((rec) => {
    if (rec.primaryStudyRecordId !== null && rec.primaryStudyRecordId !== undefined) return false;
    const s1 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: s1ResByRec.get(rec.id) ?? EMPTY_ARR,
      humanDecisions: s1HumByRec.get(rec.id) ?? EMPTY_ARR,
    });
    if (stage2Enabled ? s1.effectiveDecision !== 'INCLUDE' : !isStage1IncludedFinal(s1)) return false;
    if (requireActiveFile && eligibleFiles) {
      const eligibleFile = eligibleFiles.get(rec.id);
      if (!eligibleFile) return false;
      const retrieval = computeEffectiveRetrievalState({ recordId: rec.id, events, files: [eligibleFile], pages: [] });
      if (retrieval.status !== 'RETRIEVED' || retrieval.activeFile === null) return false;
    }
    if (!stage2Enabled) return true;
    const s2 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: s2ResByRec.get(rec.id) ?? EMPTY_ARR,
      humanDecisions: s2HumByRec.get(rec.id) ?? EMPTY_ARR,
    });
    return isStage2IncludedFinal(s2);
  });
}

export function listEligibleCanonicalRecordsForStage(
  deps: Pick<ScreeningUseCaseDeps, 'identification' | 'screening' | 'fulltexts' | 'protocols'> & { readonly appSettings?: AppSettingsRepositoryPort },
  projectId: string,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4',
  protocolVersionId?: string
): CanonicalRecord[] {
  const enabledStages = deps.appSettings?.get<{ enabledStages?: EnabledStagesConfig }>(projectWorkflowConfigKey(projectId))?.enabledStages;
  if (stage === 'STAGE_2' && enabledStages?.stage2 === false) return [];
  if (stage === 'STAGE_3' && enabledStages?.stage3 === false) return [];
  if (stage === 'STAGE_4' && enabledStages?.stage4 === false) return [];
  if (stage === 'STAGE_3' || stage === 'STAGE_4') {
    return listStage4IncludedCanonicalRecords(deps, projectId, { protocolVersionId, requireActiveFile: true, enabledStages });
  }
  const listMeta = (deps.identification.listRecordMetadata ?? deps.identification.listRecords).bind(deps.identification);
  const canonical = listMeta(projectId).filter((r) => r.canonicalIntoId === null);
  if (stage === 'STAGE_1') return canonical;

  const activePvId = protocolVersionId ?? selectActiveProtocolVersion(deps.protocols.listByProject(projectId))?.id ?? '';
  const s1SourceId = resolveStageSourceVersion(deps.protocols, projectId, activePvId, 'STAGE_1').sourceVersionId;
  const s1ResByRec = indexByRecord(deps.screening.listStageResults(projectId, 'STAGE_1', s1SourceId));
  const s1HumByRec = indexByRecord(deps.screening.listHumanDecisions(projectId, 'STAGE_1'));
  const events = deps.fulltexts.listRetrievalEvents(projectId);
  const eligibleFiles = buildLatestEligibleFileMap(deps, projectId);
  const EMPTY_ARR: never[] = [];

  return canonical.filter((rec) => {
    const s1 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: s1ResByRec.get(rec.id) ?? EMPTY_ARR,
      humanDecisions: s1HumByRec.get(rec.id) ?? EMPTY_ARR,
    });
    if (s1.effectiveDecision !== 'INCLUDE') return false;
    const eligibleFile = eligibleFiles.get(rec.id);
    if (!eligibleFile) return false;
    const retrieval = computeEffectiveRetrievalState({ recordId: rec.id, events, files: [eligibleFile], pages: [] });
    return retrieval.status === 'RETRIEVED' && retrieval.activeFile !== null;
  });
}

export function resolveSupportedScreeningStage(
  rawStage?: string
): Result<'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4'> {
  const stage = (rawStage ?? 'STAGE_1').trim().toUpperCase();
  if (stage === 'STAGE_1' || stage === 'STAGE_2' || stage === 'STAGE_3' || stage === 'STAGE_4') {
    return ok(stage);
  }
  return err('VALIDATION_ERROR', `Unsupported stage: ${rawStage}`);
}
