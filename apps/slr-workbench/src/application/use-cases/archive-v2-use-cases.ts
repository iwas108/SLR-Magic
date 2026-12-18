import {
  SCHEMA_VERSION_V2,
  SlrArchiveV2Schema,
  type HumanDecision,
  type ModelConsistencyRun,
  type SlrArchiveV2,
} from '@slr-magic/contracts';
import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  ClockPort,
  IdentificationRepositoryPort,
  ProjectRepositoryPort,
  ProtocolRepositoryPort,
  ProtocolSeedLoaderPort,
} from '@/application/ports';
import type { CodingRepositoryPort } from '@/application/ports/coding-ports';
import type { HitlDecisionRepositoryPort } from '@/application/ports/hitl-ports';
import type { ModelConsistencyRepositoryPort } from '@/application/ports/model-consistency-ports';
import type { ScreeningRepositoryPort } from '@/application/ports/screening-ports';
import { createCustomProtocol } from '@/application/use-cases/custom-protocol-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { freezeProtocol } from '@/application/use-cases/protocol-use-cases';
import { initProjectStageSettings } from '@/application/use-cases/stage-settings-use-cases';
import { renderQaRubricIntoStage3Prompt } from '@/domain/protocol/qa-rubric-policy';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import {
  mapContractCriteriaToEligibility,
  resolveWorkflowRqs,
  toContractAmendment,
  toPortableRecord,
  toProtocolDefinition,
} from './archive-v2-mappers';
export { exportSlrViewerSnapshotV2 } from './viewer-snapshot-v2-use-case';

export interface ArchiveV2Deps {
  readonly projects: ProjectRepositoryPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly protocolSeedLoader: ProtocolSeedLoaderPort;
  readonly identification: IdentificationRepositoryPort;
  readonly hitlDecisions: HitlDecisionRepositoryPort;
  readonly appSettings: AppSettingsRepositoryPort;
  readonly coding?: CodingRepositoryPort;
  readonly screening?: ScreeningRepositoryPort;
  readonly consistencyRuns?: ModelConsistencyRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly clock: ClockPort;
}

export function exportSlrArchiveV2(
  deps: ArchiveV2Deps,
  projectId: string,
): Result<SlrArchiveV2> {
  const project = deps.projects.findById(projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (${projectId}).`);
  }
  const domainContext = project.domainContext ?? 'general';
  const rawProtocols = deps.protocols.listByProject(projectId);
  if (rawProtocols.length === 0) {
    return err('CONFLICT', 'Cannot export .slr-archive v2.0 without at least one protocol.');
  }

  const workflowRqs = resolveWorkflowRqs(deps, projectId);
  const protocols = rawProtocols.map((p) => toProtocolDefinition(p, domainContext, workflowRqs));
  const amendments = deps.coding ? deps.coding.listAmendments(projectId).map(toContractAmendment) : [];
  const rawRecords = deps.identification.listRecords(projectId);
  const decisions: HumanDecision[] = [];
  const consistencyRuns: ModelConsistencyRun[] = [];

  for (const p of rawProtocols) {
    for (const stage of [1, 2, 3, 4]) {
      decisions.push(...deps.hitlDecisions.listByProtocolStage(projectId, p.id, stage));
    }
    if (deps.consistencyRuns) {
      consistencyRuns.push(...deps.consistencyRuns.listByProtocolStage(projectId, p.id));
    }
  }

  const provenanceRank = (badge: HumanDecision['provenanceBadge']): number =>
    badge === 'HUMAN_VERIFIED' ? 3 : badge === 'HUMAN_SUPERVISED_UNANIMOUS' ? 2 : 1;
  const decisionByPaper = new Map<string, HumanDecision>();
  for (const d of decisions) {
    const prev = decisionByPaper.get(d.paperId);
    if (
      !prev ||
      d.stage > prev.stage ||
      (d.stage === prev.stage && provenanceRank(d.provenanceBadge) >= provenanceRank(prev.provenanceBadge))
    ) {
      decisionByPaper.set(d.paperId, d);
    }
  }

  const archive: SlrArchiveV2 = SlrArchiveV2Schema.parse({
    schemaVersion: SCHEMA_VERSION_V2,
    format: 'slr-archive',
    project: {
      id: project.id,
      name: project.name,
      domainContext,
      createdAt: project.createdAt,
    },
    protocols,
    amendments,
    records: rawRecords.map((r) => toPortableRecord(r, decisionByPaper.get(r.id))),
    decisions,
    consistencyRuns,
    exportedAt: deps.clock.nowIso(),
  });

  return ok(archive);
}

export function importSlrArchiveV2(
  deps: ArchiveV2Deps,
  rawPayload: unknown,
): Result<{
  readonly projectId: string;
  readonly importedRecords: number;
  readonly importedProtocols: number;
  readonly importedDecisions: number;
  readonly recordIdMap: Readonly<Record<string, string>>;
}> {
  const parsed = SlrArchiveV2Schema.safeParse(rawPayload);
  if (!parsed.success) {
    return err(
      'VALIDATION_ERROR',
      `Invalid .slr-archive v2.0 payload: ${parsed.error.issues.map((i) => i.message).join('; ')}`,
    );
  }
  const archive = parsed.data;
  const now = deps.clock.nowIso();
  const existing = deps.projects.findById(archive.project.id);
  const projectId = existing
    ? generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10))
    : archive.project.id;

  deps.projects.insert({
    id: projectId,
    name: existing ? `${archive.project.name} (Imported)` : archive.project.name,
    description: `Imported .slr-archive v${archive.schemaVersion}`,
    domainContext: archive.project.domainContext,
    createdAt: archive.project.createdAt,
    updatedAt: now,
  });
  if (deps.screening) {
    initProjectStageSettings({ screening: deps.screening }, projectId);
  }

  const protoIdMap = new Map<string, string>();
  let importedProtocols = 0;
  for (const proto of archive.protocols) {
    const created = createCustomProtocol(deps, projectId, {
      codebookDefinition: proto.codebook,
      researchQuestions: proto.researchQuestions,
      criteria: mapContractCriteriaToEligibility(proto),
      consistencyRules: proto.consistencyRules,
      vizTemplateYaml: proto.vizTemplateYaml ?? null,
    });
    if (!created.ok) {
      return err(created.code, created.error);
    }
    let draft = created.value;
    if (proto.qaThresholds) {
      draft = { ...draft, qaThresholds: proto.qaThresholds };
      deps.protocols.updateDraft(projectId, draft);
    }
    if (proto.qaRubric && proto.qaRubric.length > 0) {
      const updatedUser = renderQaRubricIntoStage3Prompt(
        draft.prompts.stage3.userPrompt,
        proto.qaRubric.map(({ options: _opts, ...q }) => q),
      );
      draft = {
        ...draft,
        prompts: { ...draft.prompts, stage3: { ...draft.prompts.stage3, userPrompt: updatedUser } },
      };
      deps.protocols.updateDraft(projectId, draft);
    }
    protoIdMap.set(proto.id, created.value.id);
    importedProtocols += 1;

    if (proto.status === 'FROZEN') {
      const frozen = freezeProtocol(deps, projectId, created.value.id);
      if (!frozen.ok) {
        return err(frozen.code, frozen.error);
      }
    }
  }

  const recordIdMap = new Map<string, string>();
  let importedRecords = 0;
  for (const rec of archive.records) {
    const res = createManualRecord(deps, projectId, {
      title: rec.title,
      authors: rec.authors.join('; '),
      year: rec.year !== null ? String(rec.year) : '',
      venue: rec.venue ?? undefined,
      doi: rec.canonicalDoi ?? undefined,
      abstract: '',
    });
    if (!res.ok) {
      return err(res.code, res.error);
    }
    if (res.value.recordId) {
      recordIdMap.set(rec.id, res.value.recordId);
      importedRecords += 1;
    }
  }

  let importedDecisions = 0;
  for (const d of archive.decisions) {
    const mappedProtoId = protoIdMap.get(d.protocolVersionId);
    const mappedPaperId = recordIdMap.get(d.paperId);
    if (!mappedProtoId || !mappedPaperId) {
      continue;
    }
    deps.hitlDecisions.insertDecision(projectId, {
      ...d,
      id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
      projectId,
      protocolVersionId: mappedProtoId,
      paperId: mappedPaperId,
    });
    importedDecisions += 1;
  }

  if (deps.coding) {
    for (const a of archive.amendments) {
      const mappedProto = protoIdMap.get(a.protocolVersionId) ?? a.protocolVersionId;
      deps.coding.insertAmendment(projectId, {
        id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
        projectId,
        fromProtocolVersion: mappedProto,
        toProtocolVersion: mappedProto,
        fieldId: a.fieldPath,
        fromCode: String(a.previousValue ?? ''),
        newCode: String(a.newValue ?? ''),
        newLabel: String(a.newValue ?? ''),
        affectedRecordsCount: 0,
        rationale: a.rationale,
        author: a.author,
        createdAt: a.createdAt,
      });
    }
  }

  if (deps.consistencyRuns) {
    for (const run of archive.consistencyRuns) {
      const mappedProtoId = protoIdMap.get(run.protocolVersionId) ?? run.protocolVersionId;
      deps.consistencyRuns.insertRun(projectId, {
        ...run,
        id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
        projectId,
        protocolVersionId: mappedProtoId,
        summaryJson: JSON.stringify(run),
      });
    }
  }

  deps.auditEvents.insertProjectScoped(projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'ARCHIVE_V2_IMPORTED',
    entityType: 'project',
    entityId: projectId,
    payloadJson: JSON.stringify({
      sourceProjectId: archive.project.id,
      protocols: importedProtocols,
      records: importedRecords,
      decisions: importedDecisions,
    }),
    createdAt: now,
  });

  return ok({
    projectId,
    importedRecords,
    importedProtocols,
    importedDecisions,
    recordIdMap: Object.fromEntries(recordIdMap),
  });
}
