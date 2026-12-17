import {
  CodebookDefinitionSchema,
  ConsistencyRuleSchema,
  type CodebookDefinition,
  type ConsistencyRule,
} from '@slr-magic/contracts';
import type { Codebook } from '@/domain/protocol/codebook-types';
import { generateStage4ResponseSchema } from '@/domain/protocol/codebook-renderer';
import {
  buildDefaultStagePromptsForDomain,
  convertContractsCodebookToIdeCodebook,
} from '@/domain/protocol/contracts-codebook-adapter';
import type { ResearchQuestionItem } from '@/domain/project/workflow-config';
import {
  buildStarterTemplateBlueprint,
  STARTER_TEMPLATE_SUMMARIES,
  type StarterTemplateId,
} from '@/domain/protocol/protocol-starter-templates';
import { createInitialProtocolVersion } from '@/domain/protocol/protocol-lifecycle';
import {
  DEFAULT_QA_THRESHOLDS,
  type EligibilityCriterion,
  type ProtocolPrompts,
  type ProtocolSchemas,
  type QaThresholds,
} from '@/domain/protocol/protocol-version';

const GENERIC_ELIGIBILITY_CRITERIA: readonly EligibilityCriterion[] = [
  { code: 'EC-1', stage: 'STAGE_1_2_BOTH', title: 'Non-primary or non-English study', excludeIf: 'Secondary review, editorial, abstract-only, or not written in English.' },
  { code: 'EC-2', stage: 'STAGE_1_TA', title: 'Out-of-scope topic', excludeIf: 'Study does not address the core topic defined in the review protocol.' },
  { code: 'EC-3', stage: 'STAGE_2_FT', title: 'Insufficient empirical evidence', excludeIf: 'Full text lacks verifiable methods, data, or findings.' },
];
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import { enrichProtocolVersion, type ProtocolVersionDto } from './protocol-dto';
import { seedProtocolFromDocs, type ProtocolUseCaseDeps } from './protocol-use-cases';
import {
  buildDynamicStage1Schema,
  buildDynamicStage2Schema,
  buildDynamicStage3Schema,
} from '@/domain/protocol/stage-schema-builder';
import {
  parseQaRubricFromStage3Prompt,
  type QaRubricItem,
} from '@/domain/protocol/qa-rubric-policy';

export interface CreateCustomProtocolInput {
  readonly semver?: string;
  readonly codebook?: Codebook;
  readonly codebookDefinition?: CodebookDefinition;
  readonly codebookId?: string;
  readonly unitOfAnalysis?: string;
  readonly criteria?: ReadonlyArray<EligibilityCriterion>;
  readonly researchQuestions?: ReadonlyArray<{ readonly id: string; readonly question: string }>;
  readonly prompts?: ProtocolPrompts;
  readonly qaItems?: ReadonlyArray<QaRubricItem>;
  readonly qaThresholds?: QaThresholds;
  readonly consistencyRules?: ReadonlyArray<ConsistencyRule>;
  readonly vizTemplateYaml?: string | null;
  readonly changeNote?: string;
}

export function createCustomProtocol(
  deps: ProtocolUseCaseDeps,
  projectId: string,
  input: CreateCustomProtocolInput
): Result<ProtocolVersionDto> {
  const project = deps.projects.findById(projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }

  let resolvedCodebook: Codebook;
  if (input.codebook) {
    resolvedCodebook = input.codebook;
  } else if (input.codebookDefinition) {
    const parsedDef = CodebookDefinitionSchema.safeParse(input.codebookDefinition);
    if (!parsedDef.success) {
      return err('VALIDATION_ERROR', `Invalid codebookDefinition: ${parsedDef.error.message}`);
    }
    resolvedCodebook = convertContractsCodebookToIdeCodebook(parsedDef.data, {
      codebookId: input.codebookId ?? `${project.domainContext ?? 'general'}_codebook`,
      unitOfAnalysis: input.unitOfAnalysis ?? 'Included primary study',
    });
  } else {
    return err('VALIDATION_ERROR', 'Either codebook or codebookDefinition is required.');
  }

  const parsedRules: ConsistencyRule[] = [];
  for (const rawRule of input.consistencyRules ?? []) {
    const res = ConsistencyRuleSchema.safeParse(rawRule);
    if (!res.success) {
      return err('VALIDATION_ERROR', `Invalid consistency rule: ${res.error.message}`);
    }
    parsedRules.push(res.data);
  }

  const criteria =
    input.criteria && input.criteria.length > 0
      ? input.criteria
      : GENERIC_ELIGIBILITY_CRITERIA;
  const prompts =
    input.prompts ??
    buildDefaultStagePromptsForDomain({
      domainContext: project.domainContext ?? 'general',
      researchQuestions: input.researchQuestions ?? [],
      criteria,
    });
  const qaItems =
    input.qaItems && input.qaItems.length > 0
      ? input.qaItems
      : parseQaRubricFromStage3Prompt(prompts.stage3.systemPrompt);
  const stage4Schema = generateStage4ResponseSchema(resolvedCodebook);
  const schemas: ProtocolSchemas = {
    stage1: buildDynamicStage1Schema(criteria),
    stage2: buildDynamicStage2Schema(criteria, 50),
    stage3: buildDynamicStage3Schema(qaItems),
    stage4: stage4Schema,
  };

  const existing = deps.protocols.listByProject(projectId);
  const nextVersionNumber =
    existing.reduce((max: number, p: { readonly versionNumber: number }) => Math.max(max, p.versionNumber), 0) + 1;
  const id = generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
  const created = createInitialProtocolVersion({
    id,
    projectId,
    semver: input.semver ?? `${nextVersionNumber}.0.0`,
    criteria,
    prompts,
    stage1to3Schemas: schemas,
    codebook: resolvedCodebook,
    qaThresholds: input.qaThresholds ?? DEFAULT_QA_THRESHOLDS,
    changeNote: input.changeNote ?? `Custom protocol created for ${project.domainContext ?? 'general'}`,
    createdAt: deps.clock.nowIso(),
  });
  if (!created.ok) return created;

  const withV2Fields = {
    ...created.value,
    versionNumber: nextVersionNumber,
    consistencyRules: parsedRules,
    vizTemplateYaml: input.vizTemplateYaml ?? null,
  };

  deps.protocols.insert(projectId, withV2Fields);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'CUSTOM_PROTOCOL_CREATED',
    entityType: 'protocol_version',
    entityId: withV2Fields.id,
    payloadJson: JSON.stringify({
      semver: withV2Fields.semver,
      domainContext: project.domainContext ?? 'general',
      rulesCount: parsedRules.length,
    }),
    createdAt: deps.clock.nowIso(),
  });

  return ok(enrichProtocolVersion(withV2Fields));
}

export function createProtocolFromStarterTemplate(
  deps: ProtocolUseCaseDeps,
  projectId: string,
  input: {
    readonly templateId: StarterTemplateId;
    readonly semver?: string;
    readonly changeNote?: string;
    readonly domainContext?: string;
    readonly researchQuestions?: ReadonlyArray<ResearchQuestionItem>;
  }
): Result<ProtocolVersionDto> {
  if (input.templateId === 'legacy_docs_seed') {
    return seedProtocolFromDocs(deps, projectId);
  }
  const blueprint = buildStarterTemplateBlueprint(input.templateId, {
    domainContext: input.domainContext,
    researchQuestions: input.researchQuestions,
  });
  const res = createCustomProtocol(deps, projectId, {
    semver: input.semver,
    codebook: blueprint.codebook,
    criteria: blueprint.criteria,
    prompts: blueprint.prompts,
    qaItems: blueprint.qaItems,
    qaThresholds: blueprint.qaThresholds,
    changeNote: input.changeNote ?? blueprint.changeNote,
  });
  if (res.ok && deps.appSettings) {
    const summary = STARTER_TEMPLATE_SUMMARIES.find((s) => s.id === input.templateId);
    const wfKey = `project.${projectId}.workflow_config.v2`;
    const existingWf = deps.appSettings.get<Record<string, unknown>>(wfKey);
    if (!existingWf && summary) {
      deps.appSettings.set(
        wfKey,
        {
          reviewType: summary.defaultReviewType,
          domainContext: input.domainContext ?? 'general',
          enabledStages: {
            stage1: true,
            stage2: true,
            stage3: summary.defaultReviewType !== 'SCOPING_REVIEW',
            stage4: true,
            snowballing: true,
          },
          researchQuestions: input.researchQuestions ?? [{ id: 'RQ1', text: 'Primary research question' }],
          updatedAt: deps.clock.nowIso(),
        },
        deps.clock.nowIso()
      );
    }
  }
  return res;
}
