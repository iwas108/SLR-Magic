import { z } from 'zod';
import {
  HumanDecisionSchema,
  ModelConsistencyRunSchema,
  ProvenanceBadgeSchema,
  QuoteSpanSchema,
} from './hitl.js';
import { ProtocolAmendmentSchema, ProtocolDefinitionSchema } from './protocol.js';
import { DistributionScopeSchema, EmbeddedPdfEntrySchema } from './container.js';

export const SCHEMA_VERSION_V2 = '2.0.0' as const;

export const ProvenanceSummarySchema = z.object({
  totalIncluded: z.number().int().nonnegative(),
  humanVerifiedCount: z.number().int().nonnegative(),
  humanSupervisedUnanimousCount: z.number().int().nonnegative(),
  pendingCount: z.number().int().nonnegative(),
});

export type ProvenanceSummary = z.infer<typeof ProvenanceSummarySchema>;

export const PortablePaperRecordV2Schema = z.object({
  id: z.string().min(1),
  canonicalDoi: z.string().nullable(),
  title: z.string().min(1),
  authors: z.array(z.string()),
  year: z.number().int().nullable(),
  venue: z.string().nullable(),
  provenanceBadge: ProvenanceBadgeSchema,
  finalDecision: z.string().min(1),
  finalStage: z.number().int().min(1).max(4),
  extracted: z.record(z.string(), z.unknown()).default({}),
  quality: z.record(z.string(), z.unknown()).default({}),
  verifiedQuotes: z.array(QuoteSpanSchema).optional(),
  rationale: z.string().optional(),
});

export type PortablePaperRecordV2 = z.infer<typeof PortablePaperRecordV2Schema>;

export const SlrReviewBundleV2Schema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION_V2),
  format: z.literal('slr-review'),
  projectId: z.string().min(1),
  protocol: ProtocolDefinitionSchema,
  stage: z.number().int().min(1).max(4).default(1),
  reviewerSlotId: z.string().min(1),
  blindedRecords: z.array(
    z.object({
      paperId: z.string().min(1),
      title: z.string().min(1),
      abstract: z.string().default(''),
      year: z.number().int().nullable(),
      doi: z.string().nullable(),
    })
  ),
  decisions: z.array(HumanDecisionSchema).default([]),
  distributionScope: DistributionScopeSchema.optional(),
  embeddedPdfs: z.array(EmbeddedPdfEntrySchema).optional(),
  bundleSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  exportedAt: z.string().min(1),
});

export type SlrReviewBundleV2 = z.infer<typeof SlrReviewBundleV2Schema>;

export const SignedConsensusBundleV2Schema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION_V2),
  format: z.literal('slr-review-consensus'),
  projectId: z.string().min(1),
  protocolVersionId: z.string().min(1),
  stage: z.number().int().min(1).max(4),
  reviewerIds: z.array(z.string().min(1)).min(2),
  decisions: z.array(HumanDecisionSchema),
  bundleSha256: z.string().regex(/^[a-f0-9]{64}$/),
  signedAt: z.string().min(1),
});

export type SignedConsensusBundleV2 = z.infer<typeof SignedConsensusBundleV2Schema>;

export const WorkbenchMirrorMetaSchema = z
  .object({
    projectName: z.string().min(1),
    protocolSemver: z.string().min(1),
    codebookVersion: z.string().min(1),
    variant: z.enum(['full', 'light']),
    exportedAt: z.string().min(1),
    dataBlockSha256: z.string(),
    withheldRecordCount: z.number().int().nonnegative(),
    includeHumanNotes: z.boolean(),
    recordCount: z.number().int().nonnegative(),
    studyCount: z.number().int().nonnegative(),
  })
  .passthrough();

export const WorkbenchMirrorPayloadV2Schema = z
  .object({
    schemaVersion: z.literal('slr-workbench-archive/2.0'),
    meta: WorkbenchMirrorMetaSchema,
    project: z.object({ id: z.string().min(1), name: z.string().min(1) }).passthrough(),
    protocols: z.object({ versions: z.array(z.unknown()) }).passthrough(),
    prisma: z.object({ metrics: z.record(z.string(), z.unknown()), svg: z.string() }).passthrough(),
    journey: z.record(z.string(), z.unknown()),
    twinAnatomy: z.record(z.string(), z.unknown()),
    records: z.record(z.string(), z.unknown()),
    review: z.record(z.string(), z.unknown()),
    validation: z.record(z.string(), z.unknown()),
    coding: z.record(z.string(), z.unknown()),
    reportExports: z.record(z.string(), z.string()),
    runs: z.array(z.unknown()),
    workflowConfig: z.unknown().nullable().optional(),
    codebookMetrics: z.unknown().optional(),
    hitlSummary: z
      .object({
        provenanceSummary: ProvenanceSummarySchema,
        consistencyRuns: z.array(z.unknown()),
      })
      .optional(),
  })
  .passthrough();

export type WorkbenchMirrorPayloadV2 = z.infer<typeof WorkbenchMirrorPayloadV2Schema>;

export const SlrViewerSnapshotV2Schema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION_V2),
  format: z.literal('slr-viewer'),
  projectId: z.string().min(1),
  projectTitle: z.string().min(1),
  domainContext: z.string().min(1),
  protocol: ProtocolDefinitionSchema,
  amendments: z.array(ProtocolAmendmentSchema).default([]),
  provenanceSummary: ProvenanceSummarySchema,
  prismaCounts: z.record(z.string(), z.number().int().nonnegative()),
  records: z.array(PortablePaperRecordV2Schema),
  consistencyRuns: z.array(ModelConsistencyRunSchema).default([]),
  workbench: WorkbenchMirrorPayloadV2Schema.optional(),
  distributionScope: DistributionScopeSchema.optional(),
  embeddedPdfs: z.array(EmbeddedPdfEntrySchema).optional(),
  dataBlockSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  exportedAt: z.string().min(1),
});

export type SlrViewerSnapshotV2 = z.infer<typeof SlrViewerSnapshotV2Schema>;

export const SlrArchiveV2Schema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION_V2),
  format: z.literal('slr-archive'),
  project: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    domainContext: z.string().min(1),
    createdAt: z.string().min(1),
  }),
  protocols: z.array(ProtocolDefinitionSchema).min(1),
  amendments: z.array(ProtocolAmendmentSchema).default([]),
  records: z.array(PortablePaperRecordV2Schema),
  decisions: z.array(HumanDecisionSchema).default([]),
  consistencyRuns: z.array(ModelConsistencyRunSchema).default([]),
  distributionScope: DistributionScopeSchema.optional(),
  embeddedPdfs: z.array(EmbeddedPdfEntrySchema).optional(),
  exportedAt: z.string().min(1),
});

export type SlrArchiveV2 = z.infer<typeof SlrArchiveV2Schema>;
