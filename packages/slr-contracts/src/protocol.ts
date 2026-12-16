import { z } from 'zod';

export const CodebookFieldTypeSchema = z.enum([
  'enum',
  'multi_enum',
  'number_with_unit',
  'boolean',
  'string',
  'quote_anchored_text',
]);

export type CodebookFieldType = z.infer<typeof CodebookFieldTypeSchema>;

export const CodebookFieldSchema = z.object({
  key: z.string().min(1).regex(/^[a-z][a-z0-9_]*$/),
  label: z.string().min(1),
  description: z.string().min(1),
  type: CodebookFieldTypeSchema,
  required: z.boolean().default(true),
  enumValues: z.array(z.string().min(1)).optional(),
  unit: z.string().min(1).optional(),
  requireQuoteGrounding: z.boolean().default(true),
});

export type CodebookField = z.infer<typeof CodebookFieldSchema>;

export const CodebookDefinitionSchema = z.object({
  version: z.string().min(1),
  fields: z.array(CodebookFieldSchema).min(1),
});

export type CodebookDefinition = z.infer<typeof CodebookDefinitionSchema>;

export const ConsistencyRuleSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  expression: z.string().min(1),
  severity: z.enum(['ERROR', 'WARNING']).default('ERROR'),
});

export type ConsistencyRule = z.infer<typeof ConsistencyRuleSchema>;

export const QaRubricItemSchema = z.object({
  code: z.string().min(1),
  title: z.string().min(1),
  rubric: z.string().min(1),
  fatal: z.boolean().optional(),
  minScore: z.number().optional(),
  maxScore: z.number().positive().optional(),
  step: z.number().positive().optional(),
  options: z.array(z.union([z.number(), z.string()])).optional(),
});

export type QaRubricItemContract = z.infer<typeof QaRubricItemSchema>;

export const QaThresholdsSchema = z.object({
  highMin: z.number().positive(),
  moderateMin: z.number().positive(),
});

export type QaThresholdsContract = z.infer<typeof QaThresholdsSchema>;

export const ProtocolDefinitionSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  version: z.string().min(1),
  status: z.enum(['DRAFT', 'FROZEN']),
  domainContext: z.string().min(1),
  researchQuestions: z.array(z.object({ id: z.string().min(1), question: z.string().min(1) })).min(1),
  inclusionCriteria: z.array(z.object({ id: z.string().min(1), text: z.string().min(1) })).min(1),
  exclusionCriteria: z.array(z.object({ id: z.string().min(1), text: z.string().min(1) })).min(1),
  codebook: CodebookDefinitionSchema,
  consistencyRules: z.array(ConsistencyRuleSchema).default([]),
  qaRubric: z.array(QaRubricItemSchema).optional(),
  qaThresholds: QaThresholdsSchema.optional(),
  vizTemplateYaml: z.string().nullable().optional(),
  frozenAt: z.string().nullable().optional(),
  frozenHash: z.string().nullable().optional(),
});

export type ProtocolDefinition = z.infer<typeof ProtocolDefinitionSchema>;

export const ProtocolAmendmentSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  protocolVersionId: z.string().min(1),
  fieldPath: z.string().min(1),
  previousValue: z.unknown(),
  newValue: z.unknown(),
  rationale: z.string().min(1),
  author: z.string().min(1),
  createdAt: z.string().min(1),
});

export type ProtocolAmendment = z.infer<typeof ProtocolAmendmentSchema>;
