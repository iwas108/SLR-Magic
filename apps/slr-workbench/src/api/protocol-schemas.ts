import { z } from 'zod';

export const CriterionSchema = z.object({
  code: z.string(),
  stage: z.enum(['STAGE_1_TA', 'STAGE_2_FT', 'STAGE_1_2_BOTH']),
  title: z.string(),
  excludeIf: z.string(),
});

export const StagePromptSchema = z.object({
  systemPrompt: z.string(),
  userPrompt: z.string(),
});

export const PromptsSchema = z.object({
  stage1: StagePromptSchema,
  stage2: StagePromptSchema,
  stage3: StagePromptSchema,
  stage4: StagePromptSchema,
});

export const QaThresholdsSchema = z.object({
  highMin: z.number(),
  moderateMin: z.number(),
});

export const PostProtocolSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('seed_from_docs'),
  }),
  z.object({
    action: z.literal('amend_draft'),
    parentVersionId: z.string(),
    bumpKind: z.enum(['major', 'minor', 'patch']).optional(),
    changeNote: z.string(),
    source: z.enum(['parent', 'docs']).optional(),
  }),
  z.object({
    action: z.literal('create_custom'),
    semver: z.string().optional(),
    codebookDefinition: z.record(z.unknown()).optional(),
    codebookId: z.string().optional(),
    unitOfAnalysis: z.string().optional(),
    criteria: z.array(CriterionSchema).optional(),
    changeNote: z.string().optional(),
  }),
  z.object({
    action: z.literal('create_from_template'),
    templateId: z.enum([
      'blank_generic',
      'pico_clinical',
      'cs_engineering',
      'social_science',
      'legacy_docs_seed',
    ]),
    semver: z.string().optional(),
    changeNote: z.string().optional(),
    domainContext: z.string().optional(),
    researchQuestions: z
      .array(z.object({ id: z.string(), text: z.string() }))
      .optional(),
  }),
]);

const ConsistencyRuleInputSchema = z.object({
  id: z.string().min(1),
  description: z.string(),
  expression: z.string().min(1),
  severity: z.enum(['ERROR', 'WARNING']).optional(),
});

export const PatchProtocolSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('freeze'),
  }),
  z.object({
    action: z.literal('update_draft'),
    semver: z.string().optional(),
    criteria: z.array(CriterionSchema).optional(),
    prompts: PromptsSchema.optional(),
    qaThresholds: QaThresholdsSchema.optional(),
    codebook: z.record(z.unknown()).optional(),
    consistencyRules: z.array(ConsistencyRuleInputSchema).optional(),
    changeNote: z.string().optional(),
  }),
]);

export const ExportFormatSchema = z.enum([
  'json',
  'markdown',
  'codebook_csv',
  'codebook_md',
  'prisma_p',
]);
