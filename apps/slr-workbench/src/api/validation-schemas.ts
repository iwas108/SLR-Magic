import { z } from 'zod';
import {
  DISAGREEMENT_LABELS,
  SAMPLE_STAGES,
  SAMPLE_TYPES,
} from '@/domain/validation/types';

export const ExclusionCodeEnum = z.enum([
  'NONE',
  'EC-1',
  'EC-2',
  'EC-3',
  'EC-4',
  'EC-5',
  'EC-6',
  'EC-7',
  'EC-8',
  'EC-9',
]);

export const PostValidationActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('draw_sample'),
    sampleType: z.enum(SAMPLE_TYPES),
    stage: z.enum(SAMPLE_STAGES).optional(),
    targetSize: z.number().int().min(1),
    seed: z.string(),
  }),
  z.object({
    action: z.literal('submit_blind_decision'),
    sampleId: z.string().min(1),
    recordId: z.string().min(1),
    decision: z.enum(['INCLUDE', 'EXCLUDE']),
    exclusionCodes: z.array(z.string().trim().min(1).max(64)).optional(),
    rationale: z.string().optional(),
  }),
  z.object({
    action: z.literal('classify_v1_disagreement'),
    recordId: z.string().min(1),
    stage: z.enum(['STAGE_1', 'STAGE_2']),
    disagreementLabel: z.enum(DISAGREEMENT_LABELS).optional(),
    notes: z.string().optional(),
  }),
  z.object({
    action: z.literal('promote_audit_false_negative'),
    recordId: z.string().min(1),
    sampleId: z.string().optional(),
    stage: z.enum(['STAGE_1', 'STAGE_2']).optional(),
    rationale: z.string().optional(),
  }),
  z.object({
    action: z.literal('seed_blind_coding_sample'),
    targetSize: z.number().int().min(1).optional(),
    seed: z.string().optional(),
  }),
  z.object({
    action: z.literal('draw_stage2_pilot'),
    seed: z.string().optional(),
    overrideReason: z.string().optional(),
  }),
  z.object({
    action: z.literal('draw_independent_core_sample'),
    seed: z.string().optional(),
    targetSize: z.number().int().min(1).max(30).optional(),
    excludedRecordIds: z.array(z.string()).optional(),
    excludedQueries: z.array(z.string()).optional(),
    allowRedraw: z.boolean().optional(),
    poolScope: z.enum(['ALL_STAGE2_INCLUDES', 'OTHER_METHODS_ONLY']).optional(),
    confirmIncompletePool: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('replace_ineligible_independent_core_draws'),
  }),
  z.object({
    action: z.literal('supersede_independent_core_sample'),
    decisionId: z.string().min(1).max(32).optional(),
    reason: z.string().min(1).max(1000),
    enablePreDrawLock: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('restore_blind_overwritten_reviews'),
    mode: z.enum(['dry_run', 'apply']),
  }),
]);
