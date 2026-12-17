import {
  HumanDecisionSchema,
  ProtocolDefinitionSchema,
  SCHEMA_VERSION_V2,
  SignedConsensusBundleV2Schema,
  SlrReviewBundleV2Schema,
  type DistributionScope,
  type EmbeddedPdfEntry,
  type ProvenanceSummary,
  type SlrReviewBundleV2,
} from '@slr-magic/contracts';
import type { AppSettingsRepositoryPort } from '@/application/ports';
import { computeReviewBundleSha256 } from '@/domain/hitl/hitl-governance';
import { convertIdeCodebookToContractsCodebook } from '@/domain/protocol/contracts-codebook-adapter';
import { parseQaRubricFromStage3Prompt } from '@/domain/protocol/qa-rubric-policy';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import { exportAuthoritativeCohort, type HitlUseCaseDeps } from './hitl-shared';
import { getProjectWorkflowConfig } from './project-workflow-use-cases';

export {
  computeTrackAInterRaterAgreement,
  type TrackAAgreementSummary,
} from './hitl-track-a-irr';

/**
 * Exports a strictly blinded `.slr-review` v2.0 bundle containing zero AI outputs
 * and zero peer human decisions.
 */
export function exportBlindedReviewBundleV2(
  deps: Pick<HitlUseCaseDeps, 'projects' | 'protocols' | 'identification' | 'auditEvents' | 'clock'> & {
    readonly appSettings?: AppSettingsRepositoryPort;
  },
  input: {
    readonly projectId: string;
    readonly protocolVersionId: string;
    readonly stage: number;
    readonly reviewerSlotId: string;
    readonly paperIds: readonly string[];
    readonly exportedAt?: string;
    readonly distributionScope?: DistributionScope;
    readonly embeddedPdfs?: readonly EmbeddedPdfEntry[];
  }
): Result<SlrReviewBundleV2> {
  const project = deps.projects.findById(input.projectId);
  if (!project) return err('NOT_FOUND', `Project not found (${input.projectId}).`);

  const protocol = deps.protocols.findById(input.projectId, input.protocolVersionId);
  if (!protocol) return err('NOT_FOUND', `Protocol version not found (${input.protocolVersionId}).`);
  if (protocol.status !== 'FROZEN') {
    return err('CONFLICT', 'Track A blinded review bundles require a FROZEN protocol version.');
  }
  if (!input.reviewerSlotId.trim() || input.paperIds.length === 0) {
    return err('VALIDATION_ERROR', 'reviewerSlotId and at least one paperId are required.');
  }

  const allRecords = deps.identification.listRecords(input.projectId);
  const recordById = new Map(allRecords.map((r) => [r.id, r]));
  const blindedRecords: SlrReviewBundleV2['blindedRecords'] = [];

  for (const paperId of input.paperIds) {
    const rec = recordById.get(paperId);
    if (!rec) {
      return err('NOT_FOUND', `Record ${paperId} not found in project ${input.projectId}.`);
    }
    blindedRecords.push({
      paperId: rec.id,
      title: rec.title,
      abstract: rec.abstract,
      year: rec.year,
      doi: rec.doiNorm ?? rec.doi ?? null,
    });
  }

  const stageCriteria = protocol.criteria.filter((c) => {
    if (input.stage === 1) return c.stage === 'STAGE_1_TA' || c.stage === 'STAGE_1_2_BOTH';
    if (input.stage === 2) return c.stage === 'STAGE_2_FT' || c.stage === 'STAGE_1_2_BOTH';
    return true;
  });
  const effectiveCriteria = stageCriteria.length > 0 ? stageCriteria : protocol.criteria;
  const exclusionCriteria =
    effectiveCriteria.length > 0
      ? effectiveCriteria.map((c) => ({ id: c.code, text: `${c.title}: ${c.excludeIf}` }))
      : [{ id: 'EC1', text: 'Violates frozen protocol exclusion criteria' }];

  const workflowRqs = deps.appSettings
    ? (() => {
        const cfg = getProjectWorkflowConfig({ projects: deps.projects, appSettings: deps.appSettings }, input.projectId);
        return cfg.ok ? cfg.value.researchQuestions.filter((rq) => rq.text.trim().length > 0) : [];
      })()
    : [];
  const researchQuestions =
    workflowRqs.length > 0
      ? workflowRqs.map((rq) => ({ id: rq.id, question: rq.text }))
      : [{ id: 'RQ1', question: `Protocol ${protocol.semver} review` }];

  const qaRubric = parseQaRubricFromStage3Prompt(protocol.prompts.stage3.systemPrompt);

  const contractsProtocol = ProtocolDefinitionSchema.parse({
    id: protocol.id,
    projectId: input.projectId,
    version: protocol.semver,
    status: 'FROZEN',
    domainContext: project.domainContext,
    researchQuestions,
    inclusionCriteria: [{ id: 'IC1', text: 'Meets frozen protocol inclusion criteria' }],
    exclusionCriteria,
    codebook: convertIdeCodebookToContractsCodebook(protocol.codebook),
    consistencyRules: [...(protocol.consistencyRules ?? [])],
    ...(qaRubric.length > 0 ? { qaRubric } : {}),
    qaThresholds: protocol.qaThresholds,
    vizTemplateYaml: protocol.vizTemplateYaml ?? null,
    frozenAt: protocol.frozenAt,
    frozenHash: protocol.contentSha256,
  });

  const exportedAt = input.exportedAt ?? deps.clock.nowIso();
  const basePayload = {
    schemaVersion: SCHEMA_VERSION_V2,
    format: 'slr-review' as const,
    projectId: input.projectId,
    protocol: contractsProtocol,
    stage: input.stage,
    reviewerSlotId: input.reviewerSlotId.trim(),
    blindedRecords,
    decisions: [],
    ...(input.distributionScope ? { distributionScope: input.distributionScope } : {}),
    ...(input.embeddedPdfs && input.embeddedPdfs.length > 0 ? { embeddedPdfs: [...input.embeddedPdfs] } : {}),
    exportedAt,
  };
  const bundleSha256 = computeReviewBundleSha256(basePayload);
  const bundle = SlrReviewBundleV2Schema.parse({ ...basePayload, bundleSha256 });

  deps.auditEvents.insertProjectScoped(input.projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'HITL_TRACK_A_BUNDLE_EXPORTED',
    entityType: 'protocol_version',
    entityId: protocol.id,
    payloadJson: JSON.stringify({
      reviewerSlotId: bundle.reviewerSlotId,
      stage: input.stage,
      recordCount: blindedRecords.length,
    }),
    createdAt: deps.clock.nowIso(),
  });

  return ok(bundle);
}

/** Imports a signed Track A consensus bundle (`HUMAN_VERIFIED`) strictly scoped to `projectId`. */
export function importSignedTrackAConsensus(
  deps: Pick<HitlUseCaseDeps, 'projects' | 'protocols' | 'hitlDecisions' | 'auditEvents' | 'clock'>,
  input: {
    readonly projectId: string;
    readonly bundle: unknown;
    readonly cohortPaperIds?: readonly string[];
  }
): Result<{ readonly importedCount: number; readonly provenanceSummary: ProvenanceSummary }> {
  if (!deps.projects.findById(input.projectId)) {
    return err('NOT_FOUND', `Project not found (${input.projectId}).`);
  }
  const parsed = SignedConsensusBundleV2Schema.safeParse(input.bundle);
  if (!parsed.success) {
    return err('VALIDATION_ERROR', `Invalid signed consensus bundle: ${parsed.error.message}`);
  }
  const consensus = parsed.data;
  if (consensus.projectId !== input.projectId) {
    return err('VALIDATION_ERROR', 'Consensus bundle projectId does not match target project.');
  }
  const actualSha = computeReviewBundleSha256(consensus as unknown as Record<string, unknown>);
  if (actualSha !== consensus.bundleSha256) {
    return err('VALIDATION_ERROR', 'Consensus bundle SHA-256 verification failed.');
  }

  const protocol = deps.protocols.findById(input.projectId, consensus.protocolVersionId);
  if (!protocol) return err('NOT_FOUND', `Protocol version not found (${consensus.protocolVersionId}).`);
  if (protocol.status !== 'FROZEN') {
    return err('CONFLICT', 'Signed Track A consensus can only be imported for a FROZEN protocol.');
  }

  for (const d of consensus.decisions) {
    const validated = HumanDecisionSchema.parse({
      ...d,
      projectId: input.projectId,
      protocolVersionId: consensus.protocolVersionId,
      track: 'TRACK_A_BLIND',
      stage: consensus.stage,
      provenanceBadge: 'HUMAN_VERIFIED',
    });
    deps.hitlDecisions.upsertDecision(input.projectId, validated);
  }

  deps.auditEvents.insertProjectScoped(input.projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'HITL_TRACK_A_CONSENSUS_IMPORTED',
    entityType: 'protocol_version',
    entityId: consensus.protocolVersionId,
    payloadJson: JSON.stringify({
      stage: consensus.stage,
      reviewerCount: consensus.reviewerIds.length,
      importedCount: consensus.decisions.length,
    }),
    createdAt: deps.clock.nowIso(),
  });

  const cohortIds = input.cohortPaperIds ?? consensus.decisions.map((d) => d.paperId);
  const summaryRes = exportAuthoritativeCohort(deps, {
    projectId: input.projectId,
    protocolVersionId: consensus.protocolVersionId,
    stage: consensus.stage,
    cohortPaperIds: cohortIds,
  });
  if (!summaryRes.ok) return summaryRes;

  return ok({
    importedCount: consensus.decisions.length,
    provenanceSummary: summaryRes.value.provenanceSummary,
  });
}
