import type { Result } from '../shared/result';
import { err, ok } from '../shared/result';
import type { Codebook } from './codebook-types';
import { generateStage4ResponseSchema } from './codebook-renderer';
import { parseQaRubricFromStage3Prompt } from './qa-rubric-policy';
import {
  buildDynamicStage1Schema,
  buildDynamicStage2Schema,
  buildDynamicStage3Schema,
} from './stage-schema-builder';
import type { ConsistencyRule } from '@slr-magic/contracts';
import {
  computeCodebookSha256,
  computeProtocolComponentHashes,
  type EligibilityCriterion,
  type ProtocolPrompts,
  type ProtocolSchemas,
  type ProtocolStageSettingsSnapshot,
  type ProtocolStatus,
  type ProtocolVersion,
  type QaThresholds,
  validateProtocolContent,
} from './protocol-version';

export type SemverBumpKind = 'major' | 'minor' | 'patch';

export function bumpSemver(semver: string, kind: SemverBumpKind): string {
  const parts = semver.trim().split('.').map((p) => Number.parseInt(p, 10) || 0); // invariant-ok: parse int fallback for malformed semver
  const major = parts[0]!;
  const minor = parts[1] ?? 0; // invariant-ok: semver minor component defaults to 0
  const patch = parts[2] ?? 0; // invariant-ok: semver patch component defaults to 0
  if (kind === 'major') return `${major + 1}.0.0`;
  if (kind === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function buildVersionArtifacts(params: {
  readonly semver: string;
  readonly status: ProtocolStatus;
  readonly criteria: ReadonlyArray<EligibilityCriterion>;
  readonly prompts: ProtocolPrompts;
  readonly baseSchemas: {
    readonly stage1: Record<string, unknown>;
    readonly stage2: Record<string, unknown>;
    readonly stage3: Record<string, unknown>;
  };
  readonly rawCodebook: Codebook;
  readonly qaThresholds: QaThresholds;
  readonly consistencyRules?: readonly ConsistencyRule[];
  readonly vizTemplateYaml?: string | null;
  readonly stageSettingsSnapshot?: ProtocolStageSettingsSnapshot | null;
  readonly hashScheme?: 1 | 2;
}): {
  readonly codebook: Codebook;
  readonly schemas: ProtocolSchemas;
  readonly contentSha256: string;
} {
  const stampedCodebook: Codebook = { ...params.rawCodebook, version: params.rawCodebook.version, status: params.status };
  const codebook: Codebook = { ...stampedCodebook, content_sha256: computeCodebookSha256(stampedCodebook) };
  const schemas: ProtocolSchemas = {
    stage1: params.baseSchemas.stage1,
    stage2: params.baseSchemas.stage2,
    stage3: params.baseSchemas.stage3,
    stage4: generateStage4ResponseSchema(codebook),
  };
  const hashes = computeProtocolComponentHashes({
    semver: params.semver, criteria: params.criteria, prompts: params.prompts, schemas, codebook,
    consistencyRules: params.consistencyRules, vizTemplateYaml: params.vizTemplateYaml,
    qaThresholds: params.qaThresholds, stageSettingsSnapshot: params.stageSettingsSnapshot, hashScheme: params.hashScheme,
  });
  return { codebook, schemas, contentSha256: hashes.overallSha256 };
}

export interface CreateInitialProtocolInput {
  readonly id: string;
  readonly projectId: string;
  readonly semver?: string;
  readonly criteria: ReadonlyArray<EligibilityCriterion>;
  readonly prompts: ProtocolPrompts;
  readonly stage1to3Schemas: { readonly stage1: Record<string, unknown>; readonly stage2: Record<string, unknown>; readonly stage3: Record<string, unknown> };
  readonly codebook: Codebook;
  readonly qaThresholds: QaThresholds;
  readonly changeNote?: string;
  readonly createdAt: string;
  readonly stageSettingsSnapshot?: ProtocolStageSettingsSnapshot | null;
  readonly hashScheme?: 1 | 2;
}

export function createInitialProtocolVersion(
  input: CreateInitialProtocolInput
): Result<ProtocolVersion> {
  const semver = (input.semver ?? '1.0.0').trim();
  const validation = validateProtocolContent({
    semver, criteria: input.criteria, prompts: input.prompts,
    codebook: input.codebook, qaThresholds: input.qaThresholds,
  });
  if (!validation.ok) return validation;

  const hashScheme = input.hashScheme ?? 2;
  const artifacts = buildVersionArtifacts({
    semver, status: 'DRAFT', criteria: input.criteria, prompts: input.prompts,
    baseSchemas: input.stage1to3Schemas, rawCodebook: input.codebook,
    qaThresholds: input.qaThresholds,
    stageSettingsSnapshot: input.stageSettingsSnapshot,
    hashScheme,
  });

  return ok({
    id: input.id,
    projectId: input.projectId,
    versionNumber: 1,
    semver,
    status: 'DRAFT',
    parentVersionId: null,
    criteria: input.criteria,
    prompts: input.prompts,
    schemas: artifacts.schemas,
    codebook: artifacts.codebook,
    qaThresholds: input.qaThresholds,
    contentSha256: artifacts.contentSha256,
    changeNote: (
      input.changeNote ?? 'Initial protocol seeded from specification documents'
    ).trim(),
    createdAt: input.createdAt,
    frozenAt: null,
    stageSettingsSnapshot: input.stageSettingsSnapshot ?? null,
    hashScheme,
  });
}

export interface UpdateDraftProtocolPatch {
  readonly semver?: string; readonly criteria?: ReadonlyArray<EligibilityCriterion>;
  readonly prompts?: ProtocolPrompts; readonly codebook?: Codebook; readonly qaThresholds?: QaThresholds;
  readonly consistencyRules?: readonly ConsistencyRule[]; readonly vizTemplateYaml?: string | null;
  readonly stageSettingsSnapshot?: ProtocolStageSettingsSnapshot | null;
  readonly hashScheme?: 1 | 2; readonly changeNote?: string;
}

export function updateDraftProtocolVersion(
  existing: ProtocolVersion,
  patch: UpdateDraftProtocolPatch
): Result<ProtocolVersion> {
  if (existing.status === 'FROZEN') {
    return err(
      'CONFLICT',
      `Protocol version v${existing.semver} (id: ${existing.id}) is FROZEN and immutable. Create a new draft version to make changes.`
    );
  }
  if (existing.status === 'SUPERSEDED') {
    return err(
      'CONFLICT',
      `Protocol version v${existing.semver} (id: ${existing.id}) is SUPERSEDED and cannot be edited.`
    );
  }

  const semver = (patch.semver ?? existing.semver).trim();
  const criteria = patch.criteria ?? existing.criteria;
  const prompts = patch.prompts ?? existing.prompts;
  const rawCodebook = patch.codebook ?? existing.codebook;
  const qaThresholds = patch.qaThresholds ?? existing.qaThresholds;
  const stageSettingsSnapshot = patch.stageSettingsSnapshot !== undefined ? patch.stageSettingsSnapshot : existing.stageSettingsSnapshot;
  const hashScheme = patch.hashScheme ?? 2;
  const changeNote = patch.changeNote !== undefined ? patch.changeNote.trim() : existing.changeNote;

  const validation = validateProtocolContent({
    semver,
    criteria,
    prompts,
    codebook: rawCodebook,
    qaThresholds,
  });
  if (!validation.ok) {
    return validation;
  }

  const consistencyRules = patch.consistencyRules ?? existing.consistencyRules;
  const vizTemplateYaml = patch.vizTemplateYaml !== undefined ? patch.vizTemplateYaml : existing.vizTemplateYaml;
  const criteriaChanged = patch.criteria !== undefined && JSON.stringify(patch.criteria) !== JSON.stringify(existing.criteria);
  const stage3PromptChanged =
    patch.prompts !== undefined && patch.prompts.stage3.systemPrompt !== existing.prompts.stage3.systemPrompt;
  const nextBaseSchemas = {
    stage1: criteriaChanged ? buildDynamicStage1Schema(criteria) : existing.schemas.stage1,
    stage2: criteriaChanged ? buildDynamicStage2Schema(criteria) : existing.schemas.stage2,
    stage3: stage3PromptChanged
      ? (() => {
          const qaItems = parseQaRubricFromStage3Prompt(prompts.stage3.systemPrompt);
          return qaItems.length > 0 ? buildDynamicStage3Schema(qaItems) : existing.schemas.stage3;
        })()
      : existing.schemas.stage3,
  };
  const artifacts = buildVersionArtifacts({
    semver, status: 'DRAFT', criteria, prompts, baseSchemas: nextBaseSchemas,
    rawCodebook, qaThresholds, consistencyRules, vizTemplateYaml, stageSettingsSnapshot, hashScheme,
  });

  return ok({
    ...existing, semver, criteria, prompts, schemas: artifacts.schemas, codebook: artifacts.codebook,
    qaThresholds, consistencyRules, vizTemplateYaml, contentSha256: artifacts.contentSha256,
    changeNote, stageSettingsSnapshot, hashScheme,
  });
}

export function freezeProtocolVersion(
  existing: ProtocolVersion,
  frozenAtIso: string,
  stageSettingsSnapshot?: ProtocolStageSettingsSnapshot | null
): Result<ProtocolVersion> {
  if (existing.status === 'FROZEN') {
    return err('CONFLICT', `Protocol version v${existing.semver} (id: ${existing.id}) is already FROZEN.`);
  }
  if (existing.status === 'SUPERSEDED') {
    return err('CONFLICT', `Protocol version v${existing.semver} (id: ${existing.id}) is SUPERSEDED and cannot be frozen.`);
  }

  if (!stageSettingsSnapshot) {
    return err('VALIDATION_ERROR', 'Cannot freeze protocol: project stage settings snapshot is required.');
  }

  const validation = validateProtocolContent({
    semver: existing.semver, criteria: existing.criteria, prompts: existing.prompts,
    codebook: existing.codebook, qaThresholds: existing.qaThresholds,
  });
  if (!validation.ok) return validation;

  const hashScheme = existing.hashScheme ?? 2;
  const artifacts = buildVersionArtifacts({
    semver: existing.semver, status: 'FROZEN', criteria: existing.criteria,
    prompts: existing.prompts, baseSchemas: existing.schemas,
    rawCodebook: existing.codebook, qaThresholds: existing.qaThresholds,
    consistencyRules: existing.consistencyRules, vizTemplateYaml: existing.vizTemplateYaml,
    stageSettingsSnapshot, hashScheme,
  });

  return ok({
    ...existing, status: 'FROZEN', codebook: artifacts.codebook,
    schemas: artifacts.schemas, contentSha256: artifacts.contentSha256,
    frozenAt: frozenAtIso, stageSettingsSnapshot, hashScheme,
  });
}

export function createAmendedDraftProtocolVersion(
  parent: ProtocolVersion,
  params: {
    readonly id: string; readonly nextVersionNumber: number; readonly bumpKind?: SemverBumpKind;
    readonly changeNote: string; readonly createdAt: string; readonly criteria?: ReadonlyArray<EligibilityCriterion>;
    readonly prompts?: ProtocolPrompts;
    readonly stage1to3Schemas?: { readonly stage1: Record<string, unknown>; readonly stage2: Record<string, unknown>; readonly stage3: Record<string, unknown> };
    readonly codebook?: Codebook; readonly qaThresholds?: QaThresholds;
    readonly stageSettingsSnapshot?: ProtocolStageSettingsSnapshot | null; readonly hashScheme?: 1 | 2;
  }
): Result<ProtocolVersion> {
  if (parent.status === 'SUPERSEDED') {
    return err('CONFLICT', `Cannot create draft from SUPERSEDED protocol version v${parent.semver} (id: ${parent.id}).`);
  }
  if (!params.changeNote.trim()) {
    return err('VALIDATION_ERROR', 'A change note is required when creating a new protocol draft version.');
  }

  const nextSemver = parent.status === 'FROZEN'
    ? bumpSemver(parent.semver, params.bumpKind ?? 'minor')
    : parent.semver;
  const criteria = params.criteria ?? parent.criteria;
  const prompts = params.prompts ?? parent.prompts;
  const baseSchemas = params.stage1to3Schemas ?? parent.schemas;
  const rawCodebook = params.codebook ?? parent.codebook;
  const qaThresholds = params.qaThresholds ?? parent.qaThresholds;
  const stageSettingsSnapshot = params.stageSettingsSnapshot !== undefined ? params.stageSettingsSnapshot : parent.stageSettingsSnapshot;
  const hashScheme = params.hashScheme ?? 2;

  const consistencyRules = parent.consistencyRules;
  const vizTemplateYaml = parent.vizTemplateYaml ?? null;
  const artifacts = buildVersionArtifacts({
    semver: nextSemver, status: 'DRAFT', criteria, prompts, baseSchemas, rawCodebook,
    qaThresholds, consistencyRules, vizTemplateYaml, stageSettingsSnapshot, hashScheme,
  });

  return ok({
    id: params.id, projectId: parent.projectId, versionNumber: params.nextVersionNumber, semver: nextSemver,
    status: 'DRAFT', parentVersionId: parent.id, criteria, prompts, schemas: artifacts.schemas,
    codebook: artifacts.codebook, qaThresholds, consistencyRules, vizTemplateYaml,
    contentSha256: artifacts.contentSha256, changeNote: params.changeNote.trim(),
    createdAt: params.createdAt, frozenAt: null, stageSettingsSnapshot, hashScheme,
  });
}
