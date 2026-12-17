import type {
  AuditEventRepositoryPort,
  ClockPort,
  FulltextRepositoryPort,
  IdentificationRepositoryPort,
  ProtocolRepositoryPort,
  ValidationRepositoryPort,
} from '@/application/ports';
import type { CodingRepositoryPort } from '@/application/ports/coding-ports';
import { evaluateCodingPayload } from '@/domain/coding/evaluate';
import {
  analyzeHumanCodingForCodebook,
  applyExactHumanCodingMappings,
  shouldIgnoreNativeFormatMigration,
  type HumanMigrationApplyResult,
  type HumanMigrationExactMapping,
  type HumanMigrationPaperReport,
  type HumanMigrationPreviewResult,
} from '@/domain/coding/human-coding-migration';
import { resolveCoreFieldIds } from '@/domain/validation/independent-core-check';
import { isBlindCoreCodingRole, type CodingRecordEntity } from '@/domain/coding/types';
import { extractMaxQuoteWordsFromStage4Schema, type CodebookDef } from '@/domain/coding/validate';
import { assembleFullTextForPrompt } from '@/domain/fulltext/fulltext-rules';
import { isFileEligibleForScreening } from '@/domain/fulltext/pdf-checks';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { generateUlid } from '@/domain/shared/ulid';

export type {
  HumanMigrationApplyResult,
  HumanMigrationPaperReport,
  HumanMigrationPreviewResult,
};

export interface CodingHumanMigrationDeps {
  readonly clock: ClockPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly fulltexts: FulltextRepositoryPort;
  readonly coding: CodingRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly validation?: ValidationRepositoryPort;
}

function getIndependentCoreRecordIdSet(
  deps: Pick<CodingHumanMigrationDeps, 'validation'>,
  projectId: string
): ReadonlySet<string> {
  if (!deps.validation) return new Set();
  const samples = deps.validation
    .listSamples(projectId)
    .filter((s) => s.sampleType === 'STAGE4_INDEPENDENT_CORE');
  const ids = new Set<string>();
  for (const sample of samples) {
    for (const m of deps.validation.listSampleMembers(projectId, sample.id)) {
      ids.add(m.recordId);
    }
  }
  return ids;
}

export function previewHumanCodingMigration(
  deps: Pick<CodingHumanMigrationDeps, 'protocols' | 'identification' | 'coding' | 'validation'>,
  projectId: string
): HumanMigrationPreviewResult {
  const protocols = deps.protocols.listByProject(projectId);
  const activeProto = selectActiveProtocolVersion(protocols);
  if (!activeProto) {
    return {
      activeProtocolVersionId: null,
      activeProtocolSemver: null,
      codebookVersion: null,
      totalHumanRecords: 0,
      papersNeedingAction: 0,
      papers: [],
    };
  }

  const codebook = (activeProto.codebook ?? { fields: [] }) as unknown as CodebookDef;
  const targetCodebookVersion = codebook.version ?? activeProto.semver;
  const independentCoreIds = getIndependentCoreRecordIdSet(deps, projectId);
  const coreFieldSet = new Set<string>(resolveCoreFieldIds(codebook));
  const recordsById = new Map(deps.identification.listRecords(projectId).map((r) => [r.id, r]));
  const currentHuman = deps.coding
    .listAllCurrent(projectId)
    .filter((c) => c.coderType === 'HUMAN' && (!c.protocolVersionId || c.protocolVersionId === activeProto.id));

  const papers: HumanMigrationPaperReport[] = [];
  for (const hc of currentHuman) {
    const rec = recordsById.get(hc.recordId);
    const isIndependentCoreBlind = isBlindCoreCodingRole(hc.codingRole) || (hc.status === 'INCOMPLETE' && independentCoreIds.has(hc.recordId));
    const analysis = analyzeHumanCodingForCodebook(hc.payload, codebook, {
      allowedFieldIds: isIndependentCoreBlind ? coreFieldSet : undefined,
    });
    const ignoredNative = shouldIgnoreNativeFormatMigration({
      sourceCodebookVersion: hc.codebookVersion,
      targetCodebookVersion,
      exactMappings: analysis.exactMappings,
      unmappedItems: analysis.unmappedItems,
    });
    const exactMappings = ignoredNative ? [] : analysis.exactMappings;
    const unmappedItems = ignoredNative ? [] : analysis.unmappedItems;
    const needsAction = exactMappings.length > 0 || unmappedItems.length > 0;
    papers.push({
      recordId: hc.recordId,
      shortId: hc.recordId.slice(-8),
      title: rec?.title ?? hc.recordId,
      codingRecordId: hc.id,
      codebookVersion: hc.codebookVersion,
      exactMappings,
      unmappedItems,
      needsAction,
    });
  }

  return {
    activeProtocolVersionId: activeProto.id,
    activeProtocolSemver: activeProto.semver,
    codebookVersion: codebook.version ?? activeProto.semver,
    totalHumanRecords: currentHuman.length,
    papersNeedingAction: papers.filter((p) => p.needsAction).length,
    papers,
  };
}

export function applyHumanCodingExactMappings(
  deps: CodingHumanMigrationDeps,
  projectId: string,
  recordIds?: readonly string[]
): HumanMigrationApplyResult {
  const protocols = deps.protocols.listByProject(projectId);
  const activeProto = selectActiveProtocolVersion(protocols);
  if (!activeProto) {
    throw new Error('No active protocol version found for human coding migration.');
  }

  const codebook = (activeProto.codebook ?? { fields: [] }) as unknown as CodebookDef;
  let maxQuoteWords: number | undefined;
  try {
    const s4 = activeProto.schemas?.stage4 as unknown as
      | Record<string, unknown>
      | undefined;
    if (s4) maxQuoteWords = extractMaxQuoteWordsFromStage4Schema(s4);
  } catch {
    maxQuoteWords = undefined;
  }

  const targetSet = recordIds && recordIds.length > 0 ? new Set(recordIds) : null;
  const independentCoreIds = getIndependentCoreRecordIdSet(deps, projectId);
  const coreFieldSet = new Set<string>(resolveCoreFieldIds(codebook));
  const currentHuman = deps.coding
    .listAllCurrent(projectId)
    .filter(
      (c) =>
        c.coderType === 'HUMAN' &&
        (!c.protocolVersionId || c.protocolVersionId === activeProto.id) &&
        (!targetSet || targetSet.has(c.recordId))
    );

  const nowIso = deps.clock.nowIso();
  const appliedByRecord: Array<{
    readonly recordId: string;
    readonly codingRecordId: string;
    readonly appliedMappings: readonly HumanMigrationExactMapping[];
    readonly remainingUnmappedCount: number;
    readonly status: CodingRecordEntity['status'];
  }> = [];

  for (const hc of currentHuman) {
    const isIndependentCoreBlind = isBlindCoreCodingRole(hc.codingRole) || (hc.status === 'INCOMPLETE' && independentCoreIds.has(hc.recordId));
    const { migratedPayload, appliedMappings, remainingUnmapped } = applyExactHumanCodingMappings(
      hc.payload,
      codebook,
      { allowedFieldIds: isIndependentCoreBlind ? coreFieldSet : undefined }
    );
    if (appliedMappings.length === 0) continue;

    let fullText = '';
    const latestFile = deps.fulltexts.findLatestFileByRecord(projectId, hc.recordId);
    if (latestFile) {
      const check = deps.fulltexts.findLatestCheckByFile(projectId, latestFile.id);
      const decision = deps.fulltexts.findLatestDecisionByFile(projectId, latestFile.id);
      if (isFileEligibleForScreening(check, decision)) {
        const pages = deps.fulltexts.listFileTextsByFile(projectId, latestFile.id);
        fullText = assembleFullTextForPrompt(pages);
      }
    }

    const evaluated = evaluateCodingPayload({
      payload: migratedPayload,
      codebook,
      fullText,
      maxQuoteWords,
      allowIncomplete: true,
      consistencyRules: activeProto.consistencyRules,
    });

    const newId = generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
    const newRecord: CodingRecordEntity = {
      ...hc,
      id: newId,
      protocolVersionId: hc.protocolVersionId ?? activeProto.id,
      codebookVersion: codebook.version ?? activeProto.semver,
      codebookSha256:
        (activeProto.codebook as { content_sha256?: string })?.content_sha256 ?? hc.codebookSha256,
      payload: evaluated.verifiedPayload,
      validation: evaluated.validation,
      derived: evaluated.derived,
      status: evaluated.validation.status,
      studyStatus: evaluated.validation.status === 'INCOMPLETE' ? 'IN_REVIEW' : hc.studyStatus,
      supersededBy: null,
      createdAt: nowIso,
    };

    deps.coding.supersedeRecord(projectId, hc.id, newRecord);
    deps.auditEvents.insertProjectScoped(projectId, {
      id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
      eventType: 'HUMAN_CODING_EXACT_MIGRATION_APPLIED',
      entityType: 'CODING_RECORD',
      entityId: newRecord.id,
      payloadJson: JSON.stringify({
        recordId: hc.recordId,
        previousCodingRecordId: hc.id,
        appliedMappings,
        remainingUnmappedCount: remainingUnmapped.length,
        status: newRecord.status,
      }),
      createdAt: nowIso,
    });

    appliedByRecord.push({
      recordId: hc.recordId,
      codingRecordId: newRecord.id,
      appliedMappings,
      remainingUnmappedCount: remainingUnmapped.length,
      status: newRecord.status,
    });
  }

  return {
    updatedCount: appliedByRecord.length,
    appliedByRecord,
    preview: previewHumanCodingMigration(deps, projectId),
  };
}
