import type { ConsistencyRule } from '@slr-magic/contracts';
import type { ServiceTier } from '../screening/types';
import type { Result } from '../shared/result';
import { err, ok } from '../shared/result';
import { canonicalJsonStringify, sha256Hex } from '../shared/sha256';
import {
  type Codebook,
  type Stage4ResponseSchema,
  validateCodebook,
} from './codebook-types';
import {
  renderCodebookPromptBlock,
  renderStage4SystemPrompt,
} from './codebook-renderer';
import type {
  ProtocolStageLineage,
  StageFingerprints,
} from './protocol-lineage';

export type ProtocolStatus = 'DRAFT' | 'FROZEN' | 'SUPERSEDED';
export type CriterionStage = 'STAGE_1_TA' | 'STAGE_2_FT' | 'STAGE_1_2_BOTH';

export interface EligibilityCriterion {
  readonly code: string;
  readonly stage: CriterionStage;
  readonly title: string;
  readonly excludeIf: string;
}

export interface StagePromptPair {
  readonly systemPrompt: string;
  readonly userPrompt: string;
}

export interface ProtocolPrompts {
  readonly stage1: StagePromptPair;
  readonly stage2: StagePromptPair;
  readonly stage3: StagePromptPair;
  readonly stage4: StagePromptPair;
}

export interface ProtocolSchemas {
  readonly stage1: Record<string, unknown>;
  readonly stage2: Record<string, unknown>;
  readonly stage3: Record<string, unknown>;
  readonly stage4: Stage4ResponseSchema;
}

export interface QaThresholds {
  readonly highMin: number;
  readonly moderateMin: number;
}

export interface ProtocolStageGroupSnapshot {
  readonly stageGroup: 'STAGE_1' | 'STAGES_2_4' | 'STAGE_4';
  readonly modelId: string;
  readonly serviceTier: ServiceTier;
  readonly thinkingLevel: 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
  readonly maxOutputTokens: number;
  readonly stream?: boolean;
  readonly settingsVersionId: string;
  readonly version: number;
}

export interface ProtocolStageSettingsSnapshot {
  readonly stage1: ProtocolStageGroupSnapshot;
  readonly stages24: ProtocolStageGroupSnapshot;
  readonly stage4?: ProtocolStageGroupSnapshot;
}

export interface ProtocolVersion {
  readonly id: string;
  readonly projectId: string;
  readonly versionNumber: number;
  readonly semver: string;
  readonly status: ProtocolStatus;
  readonly parentVersionId: string | null;
  readonly criteria: ReadonlyArray<EligibilityCriterion>;
  readonly prompts: ProtocolPrompts;
  readonly schemas: ProtocolSchemas;
  readonly codebook: Codebook;
  readonly consistencyRules?: readonly ConsistencyRule[];
  readonly vizTemplateYaml?: string | null;
  readonly qaThresholds: QaThresholds;
  readonly contentSha256: string;
  readonly changeNote: string;
  readonly createdAt: string;
  readonly frozenAt: string | null;
  readonly stageSettingsSnapshot: ProtocolStageSettingsSnapshot | null;
  readonly hashScheme?: 1 | 2;
  readonly stageFingerprints?: StageFingerprints | null;
  readonly stageInheritance?: ProtocolStageLineage | null;
}

export interface ProtocolComponentHashes {
  readonly overallSha256: string;
  readonly criteriaSha256: string;
  readonly codebookSha256: string;
  readonly renderedCodebookSha256: string;
  readonly qaThresholdsSha256: string;
  readonly stage1SystemSha256: string;
  readonly stage1UserSha256: string;
  readonly stage1SchemaSha256: string;
  readonly stage2SystemSha256: string;
  readonly stage2UserSha256: string;
  readonly stage2SchemaSha256: string;
  readonly stage3SystemSha256: string;
  readonly stage3UserSha256: string;
  readonly stage3SchemaSha256: string;
  readonly stage4SystemTemplateSha256: string;
  readonly stage4SystemRenderedSha256: string;
  readonly stage4UserSha256: string;
  readonly stage4SchemaSha256: string;
  readonly stageSettingsSha256?: string;
}

export const DEFAULT_QA_THRESHOLDS: QaThresholds = {
  highMin: 6.0, moderateMin: 4.0,
};

export const DEFAULT_ELIGIBILITY_CRITERIA: ReadonlyArray<EligibilityCriterion> = [
  { code: 'EC-1', stage: 'STAGE_1_2_BOTH', title: 'Publication type or language', excludeIf: 'Not a primary study (review, survey, mapping, bibliometric, editorial, position paper, erratum, retraction), or not in English. At full text also: only an abstract, poster or extended abstract without the study\'s methods and results, or a retracted paper (D6).' },
  { code: 'EC-2', stage: 'STAGE_1_TA', title: 'Out-of-scope asset or domain', excludeIf: 'The twin does not represent a physical or biological asset in an engineering, agricultural or environmental setting (human health/body; twins of networks or computing systems; purely informational systems; visualisation-only BIM/VR/metaverse twins).' },
  { code: 'EC-3', stage: 'STAGE_1_TA', title: 'No model-based twin', excludeIf: 'No model-based twin: concept without implemented evaluation, data mirror/dashboard, perception-only, or prediction of network/computing state.' },
  { code: 'EC-4', stage: 'STAGE_2_FT', title: 'No model-based twin of the asset', excludeIf: 'No executable model of the asset producing forecasts, unmeasured-state estimates, diagnoses or control decisions from operational data.' },
  { code: 'EC-5', stage: 'STAGE_2_FT', title: 'No physical counterpart in the loop', excludeIf: 'Twin not connected at runtime to a physical counterpart (real asset, physical testbed, or real-time HIL plant emulator); pure simulation, SIL or dataset replay.' },
  { code: 'EC-6', stage: 'STAGE_2_FT', title: 'No runtime metric on the edge hardware', excludeIf: 'No runtime metric (value + unit) measured on the edge hardware.' },
  { code: 'EC-7', stage: 'STAGE_2_FT', title: 'Edge hardware not identified, or not edge', excludeIf: 'Edge hardware that runs the twin not identified (model or specification), or only laptop/PC/workstation/server/cloud hardware runs it, including servers called "edge servers" (D7).' },
  { code: 'EC-8', stage: 'STAGE_2_FT', title: 'Twin not executed at the edge', excludeIf: 'No part of the twin model executes on edge hardware during operation.' },
  { code: 'EC-9', stage: 'STAGE_2_FT', title: 'Not an implemented, describable system', excludeIf: 'No implemented prototype, or the twin model is an undescribed closed commercial service.' },
];

const SEMVER_REGEX = /^\d+\.\d+\.\d+$/;

function normalizeCodebookForHash(codebook: Codebook): Omit<Codebook, 'content_sha256'> {
  const { content_sha256: _ignored, ...rest } = codebook;
  return rest;
}

export function computeCodebookSha256(codebook: Codebook): string {
  return sha256Hex(canonicalJsonStringify(normalizeCodebookForHash(codebook)));
}

export function computeProtocolComponentHashes(input: {
  readonly semver: string;
  readonly criteria: ReadonlyArray<EligibilityCriterion>;
  readonly prompts: ProtocolPrompts;
  readonly schemas: ProtocolSchemas;
  readonly codebook: Codebook;
  readonly consistencyRules?: readonly ConsistencyRule[];
  readonly vizTemplateYaml?: string | null;
  readonly qaThresholds: QaThresholds;
  readonly stageSettingsSnapshot?: ProtocolStageSettingsSnapshot | null;
  readonly hashScheme?: 1 | 2;
}): ProtocolComponentHashes {
  const criteriaSha256 = sha256Hex(canonicalJsonStringify(input.criteria));
  const codebookSha256 = computeCodebookSha256(input.codebook);
  const renderedCodebook = renderCodebookPromptBlock(input.codebook);
  const renderedCodebookSha256 = sha256Hex(renderedCodebook);
  const qaThresholdsSha256 = sha256Hex(
    canonicalJsonStringify(input.qaThresholds)
  );
  const stage4SystemRendered = renderStage4SystemPrompt(
    input.prompts.stage4.systemPrompt,
    input.codebook
  );

  const isScheme2 = input.hashScheme === 2;
  let stageSettingsSha256: string | undefined;

  const extras: Record<string, unknown> = {};
  if (input.consistencyRules && input.consistencyRules.length > 0) extras.consistencyRules = input.consistencyRules;
  if (input.vizTemplateYaml) extras.vizTemplateYaml = input.vizTemplateYaml;

  const basePayload: Record<string, unknown> = {
    semver: input.semver,
    criteria: input.criteria,
    prompts: input.prompts,
    schemas: input.schemas,
    codebook: normalizeCodebookForHash(input.codebook),
    qaThresholds: input.qaThresholds,
    ...extras,
  };
  if (isScheme2 && input.stageSettingsSnapshot) {
    const s1 = input.stageSettingsSnapshot.stage1;
    const s24 = input.stageSettingsSnapshot.stages24;
    const s4 = input.stageSettingsSnapshot.stage4 ?? s24;
    const mapStage = (s: { modelId: string; serviceTier: string; thinkingLevel: string; maxOutputTokens: number; stream?: boolean }, defaultStream: boolean) => ({
      modelId: s.modelId, serviceTier: s.serviceTier, thinkingLevel: s.thinkingLevel, maxOutputTokens: s.maxOutputTokens, stream: Boolean(s.stream ?? defaultStream),
    });
    const canonicalSettings = {
      stage1: mapStage(s1, false),
      stage2: mapStage(s24, false),
      stage3: mapStage(s24, false),
      stage4: mapStage(s4, true),
    };
    stageSettingsSha256 = sha256Hex(canonicalJsonStringify(canonicalSettings));
    basePayload.stageSettings = canonicalSettings;
  }
  const overallPayload = basePayload;

  const overallSha256 = sha256Hex(canonicalJsonStringify(overallPayload));

  return {
    overallSha256,
    criteriaSha256,
    codebookSha256,
    renderedCodebookSha256,
    qaThresholdsSha256,
    stage1SystemSha256: sha256Hex(input.prompts.stage1.systemPrompt),
    stage1UserSha256: sha256Hex(input.prompts.stage1.userPrompt),
    stage1SchemaSha256: sha256Hex(canonicalJsonStringify(input.schemas.stage1)),
    stage2SystemSha256: sha256Hex(input.prompts.stage2.systemPrompt),
    stage2UserSha256: sha256Hex(input.prompts.stage2.userPrompt),
    stage2SchemaSha256: sha256Hex(canonicalJsonStringify(input.schemas.stage2)),
    stage3SystemSha256: sha256Hex(input.prompts.stage3.systemPrompt),
    stage3UserSha256: sha256Hex(input.prompts.stage3.userPrompt),
    stage3SchemaSha256: sha256Hex(canonicalJsonStringify(input.schemas.stage3)),
    stage4SystemTemplateSha256: sha256Hex(input.prompts.stage4.systemPrompt),
    stage4SystemRenderedSha256: sha256Hex(stage4SystemRendered),
    stage4UserSha256: sha256Hex(input.prompts.stage4.userPrompt),
    stage4SchemaSha256: sha256Hex(canonicalJsonStringify(input.schemas.stage4)),
    ...(stageSettingsSha256 ? { stageSettingsSha256 } : {}),
  };
}

export function validateProtocolContent(input: {
  readonly semver: string;
  readonly criteria: ReadonlyArray<EligibilityCriterion>;
  readonly prompts: ProtocolPrompts;
  readonly codebook: Codebook;
  readonly consistencyRules?: readonly ConsistencyRule[];
  readonly vizTemplateYaml?: string | null;
  readonly qaThresholds: QaThresholds;
}): Result<void> {
  if (!SEMVER_REGEX.test(input.semver.trim())) {
    return err(
      'VALIDATION_ERROR',
      `Invalid semver "${input.semver}". Expected MAJOR.MINOR.PATCH (e.g. 1.0.0).`
    );
  }
  if (input.criteria.length === 0) {
    return err(
      'VALIDATION_ERROR',
      'Protocol must define at least one eligibility criterion.'
    );
  }
  for (const c of input.criteria) {
    if (!c.code.trim() || !c.title.trim() || !c.excludeIf.trim()) {
      return err(
        'VALIDATION_ERROR',
        `Criterion "${c.code || '<unnamed>'}" requires code, title, and excludeIf.`
      );
    }
  }
  if (
    input.qaThresholds.moderateMin <= 0 ||
    input.qaThresholds.highMin <= input.qaThresholds.moderateMin
  ) {
    return err(
      'VALIDATION_ERROR',
      'QA thresholds must satisfy 0 < moderateMin < highMin.'
    );
  }
  const stages: ReadonlyArray<keyof ProtocolPrompts> = [
    'stage1',
    'stage2',
    'stage3',
    'stage4',
  ];
  for (const s of stages) {
    const pair = input.prompts[s];
    if (!pair.systemPrompt.trim() || !pair.userPrompt.trim()) {
      return err(
        'VALIDATION_ERROR',
        `Prompt configuration for ${s} must have non-empty systemPrompt and userPrompt.`
      );
    }
  }
  if (!input.prompts.stage4.systemPrompt.includes('{{codebook_rendered}}')) {
    return err(
      'VALIDATION_ERROR',
      'Stage 4 system prompt must contain the {{codebook_rendered}} placeholder.'
    );
  }
  const cbValidation = validateCodebook(input.codebook);
  if (!cbValidation.ok) {
    return cbValidation;
  }
  return ok(undefined);
}
