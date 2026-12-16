import type { ClockPort } from '@/application/ports';
import { evaluateCodingPayload } from '@/domain/coding/evaluate';
import { pruneEmptyOrOrphanEvidence } from '@/domain/coding/evidence-helpers';
import {
  normalizeCodingRole,
  type CodingRecordEntity,
  type CodingRole,
  type Stage4Payload,
} from '@/domain/coding/types';
import { extractMaxQuoteWordsFromStage4Schema, type CodebookDef } from '@/domain/coding/validate';
import { selectActiveFileForRecord } from '@/domain/fulltext/active-file-selection';
import { assembleFullTextForPrompt } from '@/domain/fulltext/fulltext-rules';
import { isFileEligibleForScreening } from '@/domain/fulltext/pdf-checks';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { generateUlid } from '@/domain/shared/ulid';
import type { Codebook } from '@/domain/protocol/codebook-types';
import type { CodingUseCaseDeps } from './coding-use-cases';
import { mirrorHumanCodingToHitl } from './hitl-sync-bridge';

function nextId(deps: { clock: ClockPort }): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export function reviewCodingRecord(
  deps: CodingUseCaseDeps,
  params: {
    readonly projectId: string;
    readonly recordId: string;
    readonly payload: Stage4Payload;
    readonly reviewerId: string;
    readonly protocolVersionId?: string;
    readonly notes?: Readonly<Record<string, string>>;
    readonly studyStatus?: 'IN_REVIEW' | 'VERIFIED';
    readonly requireNotesOnChanges?: boolean;
    readonly rejectIncomplete?: boolean;
    readonly codingRole?: CodingRole;
    readonly importedFromJson?: { readonly sha256: string };
  }
): CodingRecordEntity {
  const codingRole = normalizeCodingRole(params.codingRole);
  const existing = deps.coding.getCurrentByRecordId(params.projectId, params.recordId);
  const record = deps.identification.findRecordById(params.projectId, params.recordId);
  if (!existing && !record) {
    throw new Error(`No current coding record found for record ${params.recordId}`);
  }
  if (existing && !existing.protocolVersionId) {
    throw new Error(`Cannot review record ${params.recordId}: protocol version not recorded.`);
  }
  const allProtocols = deps.protocols.listByProject(params.projectId);
  const activePv = selectActiveProtocolVersion(allProtocols);
  const protocolVersionId = existing?.protocolVersionId ?? params.protocolVersionId ?? activePv?.id;
  if (!protocolVersionId) {
    throw new Error(`Cannot record coding: protocol version not found for record ${params.recordId}`);
  }
  const matchingProtocol = deps.protocols.findById(params.projectId, protocolVersionId);
  if (!matchingProtocol) {
    throw new Error(`Protocol version ${protocolVersionId} not found for record ${params.recordId}`);
  }
  const codebook = (matchingProtocol.codebook ?? {}) as unknown as CodebookDef;

  if (existing && params.requireNotesOnChanges && existing.payload?.fields) {
    for (const [fieldKey, newFieldVal] of Object.entries(params.payload.fields ?? {})) {
      const oldFieldVal = existing.payload.fields[fieldKey];
      if (oldFieldVal !== undefined && JSON.stringify(oldFieldVal) !== JSON.stringify(newFieldVal)) {
        const note =
          params.notes?.[fieldKey] ??
          (newFieldVal as Record<string, unknown>)?.notes ??
          (newFieldVal as Record<string, unknown>)?.note ??
          (newFieldVal as Record<string, unknown>)?.change_note;
        if (!note || (typeof note === 'string' && note.trim() === '')) {
          throw new Error(`Field "${fieldKey}" was modified but requires an explanatory note.`);
        }
      }
    }
  }

  const recordFiles = deps.fulltexts
    .listFiles(params.projectId)
    .filter((f) => f.recordId === params.recordId);
  const activeFile =
    recordFiles.length > 0
      ? selectActiveFileForRecord({
          recordId: params.recordId,
          files: recordFiles,
          getFileDecision: (fileId) => deps.fulltexts.findLatestDecisionByFile(params.projectId, fileId),
        })
      : deps.fulltexts.findLatestFileByRecord(params.projectId, params.recordId);
  let fullText = '';
  if (activeFile) {
    const check = deps.fulltexts.findLatestCheckByFile(params.projectId, activeFile.id);
    const decision = deps.fulltexts.findLatestDecisionByFile(params.projectId, activeFile.id);
    if (isFileEligibleForScreening(check, decision)) {
      const pages = deps.fulltexts.listFileTextsByFile(params.projectId, activeFile.id);
      fullText = assembleFullTextForPrompt(pages);
    }
  }

  let maxQuoteWords: number | undefined;
  try {
    const s4Schema = matchingProtocol.schemas?.stage4 as unknown as
      | Record<string, unknown>
      | undefined;
    if (s4Schema) maxQuoteWords = extractMaxQuoteWordsFromStage4Schema(s4Schema);
  } catch {
    maxQuoteWords = undefined;
  }

  const cleanedPayload = pruneEmptyOrOrphanEvidence(params.payload);
  const { validation, verifiedPayload, derived, incompleteSubfields } = evaluateCodingPayload({
    payload: cleanedPayload,
    codebook,
    fullText,
    maxQuoteWords,
    allowIncomplete: true,
    consistencyRules: matchingProtocol.consistencyRules,
  });
  if (params.rejectIncomplete && validation.status === 'INCOMPLETE') {
    const missing = (incompleteSubfields.length > 0
      ? incompleteSubfields.map((issue) => issue.message)
      : validation.flags.filter((f) => f.severity === 'ERROR' || f.rule === 'INCOMPLETE_REQUIRED_SUBFIELD').map((f) => f.message)
    ).slice(0, 5);
    throw new Error(
      `Review not saved: required subfields are missing (${missing.join('; ') || 'incomplete coding'}), so saving as incomplete would leave AI coding as the coding of record.`
    );
  }
  if (params.notes) {
    for (const [fKey, nVal] of Object.entries(params.notes)) {
      if (verifiedPayload.fields[fKey]) {
        (verifiedPayload.fields[fKey] as Record<string, unknown>).notes = nVal;
      }
    }
  }
  const nowIso = deps.clock.nowIso();

  const humanRecord: CodingRecordEntity = {
    id: nextId(deps),
    projectId: params.projectId,
    recordId: params.recordId,
    protocolVersionId,
    coderType: 'HUMAN',
    coderId: params.reviewerId,
    codebookVersion: existing?.codebookVersion ?? codebook.version ?? matchingProtocol.semver ?? '1.0.0',
    codebookSha256: existing?.codebookSha256 ?? (matchingProtocol.codebook as { content_sha256?: string })?.content_sha256 ?? '',
    promptTemplateId: existing?.promptTemplateId ?? 'stage4_system',
    promptHash: existing?.promptHash ?? matchingProtocol.stageFingerprints?.STAGE_4 ?? '',
    llmAuditLogId: null,
    payload: verifiedPayload,
    validation,
    derived,
    studyStatus: validation.status === 'INCOMPLETE' ? 'IN_REVIEW' : (params.studyStatus ?? 'VERIFIED'),
    status: validation.status,
    codingRole,
    supersededBy: null,
    createdAt: nowIso,
  };

  const existingHuman = deps.coding.getCurrentByRecordId(params.projectId, params.recordId, 'HUMAN', codingRole);
  if (existingHuman) {
    deps.coding.supersedeRecord(params.projectId, existingHuman.id, humanRecord);
  } else {
    deps.coding.insertCodingRecord(params.projectId, humanRecord);
  }
  mirrorHumanCodingToHitl(deps, params.projectId, humanRecord, matchingProtocol.codebook as unknown as Codebook);

  deps.auditEvents.insertProjectScoped(params.projectId, {
    id: nextId(deps),
    eventType: 'CODING_HUMAN_REVIEW',
    entityType: 'CODING_RECORD',
    entityId: humanRecord.id,
    payloadJson: JSON.stringify({
      previousId: existingHuman ? existingHuman.id : (existing ? existing.id : null),
      status: validation.status,
      codingRole,
      importedFromJsonSha256: params.importedFromJson?.sha256 ?? null,
    }),
    createdAt: nowIso,
  });

  if (params.importedFromJson?.sha256) {
    deps.auditEvents.insertProjectScoped(params.projectId, {
      id: nextId(deps),
      eventType: 'CODING_DRAFT_IMPORTED_FROM_JSON',
      entityType: 'CODING_RECORD',
      entityId: humanRecord.id,
      payloadJson: JSON.stringify({
        recordId: params.recordId,
        sha256: params.importedFromJson.sha256,
        status: validation.status,
      }),
      createdAt: nowIso,
    });
  }

  return humanRecord;
}
