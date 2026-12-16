import { z } from 'zod';

export const ProvenanceBadgeSchema = z.enum([
  'HUMAN_VERIFIED',
  'HUMAN_SUPERVISED_UNANIMOUS',
  'PENDING',
]);

export type ProvenanceBadge = z.infer<typeof ProvenanceBadgeSchema>;

export const GroundingStatusSchema = z.enum([
  'VERIFIED',
  'PARTIAL',
  'UNVERIFIED',
]);

export type GroundingStatus = z.infer<typeof GroundingStatusSchema>;

export const HitlTrackSchema = z.enum([
  'TRACK_A_BLIND',
  'TRACK_B_CALIBRATION',
  'TRACK_B_ADJUDICATION',
  'TRACK_B_SUPERVISED',
]);

export type HitlTrack = z.infer<typeof HitlTrackSchema>;

export const TrackBVerificationModeSchema = z.enum([
  'RAPID_PROOF_VERIFY',
  'SUPERVISED_SAMPLE_SIGN_OFF',
]);

export type TrackBVerificationMode = z.infer<typeof TrackBVerificationModeSchema>;

export const QuoteSpanSchema = z.object({
  fieldKey: z.string().min(1),
  pageNumber: z.number().int().min(1),
  quoteText: z.string().min(1),
  verified: z.boolean(),
});

export type QuoteSpan = z.infer<typeof QuoteSpanSchema>;

export const LlmProposalSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  paperId: z.string().min(1),
  protocolVersionId: z.string().min(1),
  stage: z.number().int().min(1).max(4),
  modelProfileId: z.string().min(1),
  runGroupId: z.string().min(1),
  authority: z.literal('PROPOSAL'),
  decision: z.string().nullable(),
  rationale: z.string(),
  extracted: z.record(z.string(), z.unknown()).default({}),
  quality: z.record(z.string(), z.unknown()).default({}),
  quoteSpans: z.array(QuoteSpanSchema).default([]),
  groundingStatus: GroundingStatusSchema,
  schemaValid: z.boolean(),
  costUsd: z.number().min(0),
  createdAt: z.string().min(1),
});

export type LlmProposal = z.infer<typeof LlmProposalSchema>;

export const HumanDecisionSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  paperId: z.string().min(1),
  protocolVersionId: z.string().min(1),
  reviewerId: z.string().min(1),
  track: HitlTrackSchema,
  stage: z.number().int().min(1).max(4),
  decision: z.string().min(1),
  rationale: z.string(),
  extracted: z.record(z.string(), z.unknown()).default({}),
  quality: z.record(z.string(), z.unknown()).default({}),
  verifiedQuotes: z.array(QuoteSpanSchema).default([]),
  provenanceBadge: ProvenanceBadgeSchema,
  signedAt: z.string().min(1),
});

export type HumanDecision = z.infer<typeof HumanDecisionSchema>;

export const ModelConsistencyRunSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  protocolVersionId: z.string().min(1),
  stage: z.number().int().min(1).max(4),
  runGroupId: z.string().min(1),
  modelProfileIds: z.array(z.string().min(1)).min(2),
  fleissKappa: z.number().nullable(),
  krippendorffAlpha: z.number().nullable(),
  percentAgreement: z.number().min(0).max(1),
  quoteGroundingRate: z.number().min(0).max(1),
  createdAt: z.string().min(1),
});

export type ModelConsistencyRun = z.infer<typeof ModelConsistencyRunSchema>;
