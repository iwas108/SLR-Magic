import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import { canDiscardProtocolDraft } from '@/domain/protocol/protocol-discard';
import {
  DEFAULT_ELIGIBILITY_CRITERIA,
  DEFAULT_QA_THRESHOLDS,
  type ProtocolStageSettingsSnapshot,
} from '@/domain/protocol/protocol-version';
import {
  createInitialProtocolVersion,
  freezeProtocolVersion,
} from '@/domain/protocol/protocol-lifecycle';
import { diffProtocolVersions, type ProtocolDiffResult } from '@/domain/protocol/protocol-diff';
import {
  computeProtocolStageFingerprints,
  computeProtocolStageLineage,
} from '@/domain/protocol/protocol-lineage';
import type { ScreeningRepositoryPort } from '../ports/screening-ports';
import { enrichProtocolVersion, type ProtocolVersionDto } from './protocol-dto';
import { fillMissingStage4Snapshot } from './protocol-stage-snapshot';
import type { ProtocolUseCaseDeps } from './protocol-use-cases';

export function freezeProtocol(
  deps: ProtocolUseCaseDeps & { readonly screening?: ScreeningRepositoryPort },
  projectId: string,
  protocolVersionId: string
): Result<ProtocolVersionDto> {
  const existing = deps.protocols.findById(projectId, protocolVersionId);
  if (!existing) {
    return err('NOT_FOUND', `Protocol version not found (id: ${protocolVersionId}).`);
  }
  if (!deps.screening) {
    return err('VALIDATION_ERROR', 'Cannot freeze protocol: project stage settings for Stage 1 and Stages 2–4 must be stored before freezing.');
  }
  const stage1Settings = deps.screening.getProjectStageSettings(projectId, 'STAGE_1');
  const stages24Settings = deps.screening.getProjectStageSettings(projectId, 'STAGES_2_4');
  const stage4Settings = deps.screening.getProjectStageSettings(projectId, 'STAGE_4') ?? stages24Settings;
  if (!stage1Settings || !stages24Settings) {
    return err('VALIDATION_ERROR', 'Cannot freeze protocol: project stage settings for Stage 1 and Stages 2–4 must be stored before freezing.');
  }

  const effectiveStage4 = stage4Settings ?? stages24Settings;
  const filledExisting = existing.stageSettingsSnapshot
    ? fillMissingStage4Snapshot(deps.screening, projectId, existing.stageSettingsSnapshot)
    : null;
  const stageSettingsSnapshot: ProtocolStageSettingsSnapshot = filledExisting ?? {
    stage1: {
      stageGroup: 'STAGE_1',
      modelId: stage1Settings.modelId,
      serviceTier: stage1Settings.serviceTier,
      thinkingLevel: stage1Settings.thinkingLevel,
      maxOutputTokens: stage1Settings.maxOutputTokens,
      stream: stage1Settings.stream,
      settingsVersionId: stage1Settings.id,
      version: stage1Settings.version,
    },
    stages24: {
      stageGroup: 'STAGES_2_4',
      modelId: stages24Settings.modelId,
      serviceTier: stages24Settings.serviceTier,
      thinkingLevel: stages24Settings.thinkingLevel,
      maxOutputTokens: stages24Settings.maxOutputTokens,
      stream: stages24Settings.stream,
      settingsVersionId: stages24Settings.id,
      version: stages24Settings.version,
    },
    stage4: {
      stageGroup: 'STAGE_4',
      modelId: effectiveStage4.modelId,
      serviceTier: effectiveStage4.serviceTier,
      thinkingLevel: effectiveStage4.thinkingLevel,
      maxOutputTokens: effectiveStage4.maxOutputTokens,
      stream: effectiveStage4.stream,
      settingsVersionId: effectiveStage4.id,
      version: effectiveStage4.version,
    },
  };

  const frozenResult = freezeProtocolVersion(existing, deps.clock.nowIso(), stageSettingsSnapshot);
  if (!frozenResult.ok) return frozenResult;

  const stageFingerprints = computeProtocolStageFingerprints(frozenResult.value);
  const parent = existing.parentVersionId ? deps.protocols.findById(projectId, existing.parentVersionId) : null;
  const stageInheritance = computeProtocolStageLineage(
    { ...frozenResult.value, stageFingerprints },
    parent
  );

  const finalFrozen = {
    ...frozenResult.value,
    stageFingerprints,
    stageInheritance,
  };

  deps.protocols.freeze(projectId, finalFrozen);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'PROTOCOL_FROZEN',
    entityType: 'protocol_version',
    entityId: finalFrozen.id,
    payloadJson: JSON.stringify({
      semver: finalFrozen.semver,
      contentSha256: finalFrozen.contentSha256,
      frozenAt: finalFrozen.frozenAt,
      stageSettingsSnapshot,
      stageFingerprints,
      stageInheritance,
    }),
    createdAt: deps.clock.nowIso(),
  });
  return ok(enrichProtocolVersion(finalFrozen));
}

export function diffProjectProtocolVersions(
  deps: ProtocolUseCaseDeps,
  projectId: string,
  baseVersionId: string,
  targetVersionId: string
): Result<ProtocolDiffResult> {
  const base = deps.protocols.findById(projectId, baseVersionId);
  if (!base) return err('NOT_FOUND', `Base protocol version not found (id: ${baseVersionId}).`);
  if (targetVersionId === 'docs') {
    const seedPack = deps.protocolSeedLoader.loadDocsSeedPack();
    const docsProtoRes = createInitialProtocolVersion({
      id: 'docs-target', projectId, semver: base.semver,
      criteria: DEFAULT_ELIGIBILITY_CRITERIA, prompts: seedPack.prompts,
      stage1to3Schemas: seedPack.stage1to3Schemas, codebook: seedPack.codebook,
      qaThresholds: DEFAULT_QA_THRESHOLDS, createdAt: deps.clock.nowIso(),
    });
    if (!docsProtoRes.ok) return docsProtoRes;
    return ok(diffProtocolVersions(base, docsProtoRes.value));
  }
  const target = deps.protocols.findById(projectId, targetVersionId);
  if (!target) return err('NOT_FOUND', `Target protocol version not found (id: ${targetVersionId}).`);
  return ok(diffProtocolVersions(base, target));
}

export function discardProtocolDraft(
  deps: ProtocolUseCaseDeps,
  projectId: string,
  protocolVersionId: string,
  input?: { readonly confirmSemver?: string; readonly reason?: string }
): Result<{ readonly discardedId: string; readonly semver: string }> {
  const project = deps.projects.findById(projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const existing = deps.protocols.findById(projectId, protocolVersionId);
  if (!existing) {
    return err('NOT_FOUND', `Protocol version not found (id: ${protocolVersionId}).`);
  }
  const references = deps.protocols.countReferences(projectId, protocolVersionId);
  const check = canDiscardProtocolDraft(existing, references, input?.confirmSemver);
  if (!check.ok) return check;

  deps.protocols.deleteDraft(projectId, protocolVersionId);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'PROTOCOL_DRAFT_DISCARDED',
    entityType: 'protocol_version',
    entityId: existing.id,
    payloadJson: JSON.stringify({
      versionId: existing.id,
      versionNumber: existing.versionNumber,
      semver: existing.semver,
      contentSha256: existing.contentSha256,
      reason: input?.reason?.trim() || 'Discarded by researcher',
    }),
    createdAt: deps.clock.nowIso(),
  });

  return ok({ discardedId: existing.id, semver: existing.semver });
}
