import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import {
  DEFAULT_ELIGIBILITY_CRITERIA,
  DEFAULT_QA_THRESHOLDS,
} from '@/domain/protocol/protocol-version';
import {
  createAmendedDraftProtocolVersion,
  createInitialProtocolVersion,
  type SemverBumpKind,
  type UpdateDraftProtocolPatch,
  updateDraftProtocolVersion,
} from '@/domain/protocol/protocol-lifecycle';
import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  ClockPort,
  ProjectRepositoryPort,
  ProtocolRepositoryPort,
  ProtocolSeedLoaderPort,
} from '../ports';
import type { ScreeningRepositoryPort } from '../ports/screening-ports';
import { enrichProtocolVersion, type ProtocolVersionDto } from './protocol-dto';
import { fillMissingStage4Snapshot } from './protocol-stage-snapshot';
export {
  discardProtocolDraft,
  diffProjectProtocolVersions,
  freezeProtocol,
} from './protocol-freeze-use-cases';
export {
  exportProtocolPackage,
  type ProtocolExportFormat,
  type ProtocolExportResult,
} from './protocol-export-use-cases';
export type { ProtocolVersionDto } from './protocol-dto';

export interface ProtocolUseCaseDeps {
  readonly clock: ClockPort;
  readonly projects: ProjectRepositoryPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly protocolSeedLoader: ProtocolSeedLoaderPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly screening?: ScreeningRepositoryPort;
  readonly appSettings?: AppSettingsRepositoryPort;
}

function recordProtocolAudit(
  deps: ProtocolUseCaseDeps,
  projectId: string,
  eventType: string,
  entityId: string,
  payload: Record<string, unknown>
): void {
  deps.auditEvents.insertProjectScoped(projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType,
    entityType: 'protocol_version',
    entityId,
    payloadJson: JSON.stringify(payload),
    createdAt: deps.clock.nowIso(),
  });
}

export function listProtocolVersions(
  deps: ProtocolUseCaseDeps,
  projectId: string
): Result<{ readonly versions: ReadonlyArray<ProtocolVersionDto> }> {
  const project = deps.projects.findById(projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const versions = deps.protocols
    .listByProject(projectId)
    .map(enrichProtocolVersion);
  return ok({ versions });
}

export function seedProtocolFromDocs(
  deps: ProtocolUseCaseDeps,
  projectId: string
): Result<ProtocolVersionDto> {
  const project = deps.projects.findById(projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const existing = deps.protocols.listByProject(projectId);
  if (existing.length > 0) {
    return err(
      'CONFLICT',
      `Project "${project.name}" already has ${existing.length} protocol version(s).`
    );
  }

  const seedPack = deps.protocolSeedLoader.loadDocsSeedPack();
  const id = generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
  const createdResult = createInitialProtocolVersion({
    id,
    projectId,
    semver: '1.0.0',
    criteria: DEFAULT_ELIGIBILITY_CRITERIA,
    prompts: seedPack.prompts,
    stage1to3Schemas: seedPack.stage1to3Schemas,
    codebook: seedPack.codebook,
    qaThresholds: DEFAULT_QA_THRESHOLDS,
    changeNote: 'Initial protocol seeded from specification documents',
    createdAt: deps.clock.nowIso(),
  });
  if (!createdResult.ok) return createdResult;

  deps.protocols.insert(projectId, createdResult.value);
  recordProtocolAudit(
    deps,
    projectId,
    'PROTOCOL_SEEDED_FROM_DOCS',
    createdResult.value.id,
    { semver: createdResult.value.semver, contentSha256: createdResult.value.contentSha256 }
  );

  return ok(enrichProtocolVersion(createdResult.value));
}

export function getProtocolVersion(
  deps: ProtocolUseCaseDeps,
  projectId: string,
  protocolVersionId: string
): Result<ProtocolVersionDto> {
  const version = deps.protocols.findById(projectId, protocolVersionId);
  if (!version) {
    return err(
      'NOT_FOUND',
      `Protocol version not found (id: ${protocolVersionId}).`
    );
  }
  return ok(enrichProtocolVersion(version));
}

export function updateProtocolDraft(
  deps: ProtocolUseCaseDeps,
  projectId: string,
  protocolVersionId: string,
  patch: UpdateDraftProtocolPatch
): Result<ProtocolVersionDto> {
  const existing = deps.protocols.findById(projectId, protocolVersionId);
  if (!existing) {
    return err(
      'NOT_FOUND',
      `Protocol version not found (id: ${protocolVersionId}).`
    );
  }
  const stageSettingsSnapshot = fillMissingStage4Snapshot(
    deps.screening,
    projectId,
    patch.stageSettingsSnapshot !== undefined
      ? patch.stageSettingsSnapshot
      : existing.stageSettingsSnapshot
  );
  const updatedResult = updateDraftProtocolVersion(existing, {
    ...patch,
    stageSettingsSnapshot,
    hashScheme: 2,
  });
  if (!updatedResult.ok) return updatedResult;

  deps.protocols.updateDraft(projectId, updatedResult.value);
  recordProtocolAudit(
    deps,
    projectId,
    'PROTOCOL_DRAFT_UPDATED',
    updatedResult.value.id,
    {
      semver: updatedResult.value.semver,
      contentSha256: updatedResult.value.contentSha256,
    }
  );
  return ok(enrichProtocolVersion(updatedResult.value));
}

function executeCreateDraft(
  deps: ProtocolUseCaseDeps,
  projectId: string,
  parentVersionId: string,
  input: {
    readonly bumpKind?: SemverBumpKind;
    readonly changeNote: string;
    readonly fromDocs?: boolean;
  }
): Result<ProtocolVersionDto> {
  const parent = deps.protocols.findById(projectId, parentVersionId);
  if (!parent) {
    return err('NOT_FOUND', `Parent protocol version not found (id: ${parentVersionId}).`);
  }
  if (parent.status === 'SUPERSEDED') {
    return err('CONFLICT', `Cannot create draft from SUPERSEDED protocol version v${parent.semver} (id: ${parent.id}).`);
  }
  const allVersions = deps.protocols.listByProject(projectId);
  const openDraft = allVersions.find((v) => v.status === 'DRAFT' && v.id !== parent.id);
  if (openDraft) {
    return err('CONFLICT', `Project already has an open draft protocol version (id: ${openDraft.id}). At most one open draft is allowed.`);
  }

  const maxVersionNumber = allVersions.reduce((max, v) => (v.versionNumber > max ? v.versionNumber : max), 0);
  const id = generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
  const seedPack = input.fromDocs ? deps.protocolSeedLoader.loadDocsSeedPack() : null;

  const stageSettingsSnapshot = parent.stageSettingsSnapshot
    ? fillMissingStage4Snapshot(deps.screening, projectId, parent.stageSettingsSnapshot)
    : null;

  const draftParams = {
    id, nextVersionNumber: maxVersionNumber + 1, bumpKind: input.bumpKind,
    changeNote: input.changeNote, createdAt: deps.clock.nowIso(),
    criteria: input.fromDocs && seedPack ? DEFAULT_ELIGIBILITY_CRITERIA : parent.criteria,
    prompts: input.fromDocs && seedPack ? seedPack.prompts : parent.prompts,
    stage1to3Schemas: input.fromDocs && seedPack ? seedPack.stage1to3Schemas : parent.schemas,
    codebook: input.fromDocs && seedPack ? seedPack.codebook : parent.codebook,
    qaThresholds: parent.qaThresholds,
    stageSettingsSnapshot,
    hashScheme: 2 as const,
  };

  const amendedResult = createAmendedDraftProtocolVersion(parent, draftParams);
  if (!amendedResult.ok) return amendedResult;

  deps.protocols.supersedeAndInsert(
    projectId,
    parent.status === 'DRAFT' ? parent.id : null,
    amendedResult.value
  );
  recordProtocolAudit(
    deps, projectId,
    input.fromDocs ? 'PROTOCOL_DRAFT_CREATED_FROM_DOCS' : 'PROTOCOL_AMENDED_DRAFT_CREATED',
    amendedResult.value.id,
    { parentVersionId: parent.id, semver: amendedResult.value.semver }
  );
  return ok(enrichProtocolVersion(amendedResult.value));
}

export function createDraftFromParent(
  deps: ProtocolUseCaseDeps,
  projectId: string,
  parentVersionId: string,
  input: { readonly bumpKind?: SemverBumpKind; readonly changeNote: string }
): Result<ProtocolVersionDto> {
  return executeCreateDraft(deps, projectId, parentVersionId, { ...input, fromDocs: false });
}

export function createDraftFromDocs(
  deps: ProtocolUseCaseDeps,
  projectId: string,
  parentVersionId: string,
  input: { readonly bumpKind?: SemverBumpKind; readonly changeNote: string }
): Result<ProtocolVersionDto> {
  return executeCreateDraft(deps, projectId, parentVersionId, { ...input, fromDocs: true });
}

export function createAmendedProtocolDraft(
  deps: ProtocolUseCaseDeps,
  projectId: string,
  parentVersionId: string,
  input: { readonly bumpKind?: SemverBumpKind; readonly changeNote: string; readonly source?: 'parent' | 'docs' }
): Result<ProtocolVersionDto> {
  return executeCreateDraft(deps, projectId, parentVersionId, {
    bumpKind: input.bumpKind,
    changeNote: input.changeNote,
    fromDocs: input.source === 'docs',
  });
}

