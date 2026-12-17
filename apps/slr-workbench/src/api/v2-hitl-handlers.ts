import { QuoteSpanSchema, TrackBVerificationModeSchema } from '@slr-magic/contracts';
import { z } from 'zod';
import {
  computeTrackAInterRaterAgreement,
  importSignedTrackAConsensus,
} from '@/application/use-cases/hitl-track-a-use-cases';
import {
  handleEstimateTrackABundle,
  handleExportTrackABundle,
  parseMultipartTrackARequest,
} from './v2-hitl-track-a-export';
import {
  adjudicateOrVerifyPaperTrackB,
  exportAuthoritativeCohort,
  recordTrackBBlindCalibration,
  revealProposalsAfterCalibration,
  signOffSupervisedUnanimousTrackB,
} from '@/application/use-cases/hitl-track-b-use-cases';
import { getDefaultContainer } from '@/infra/container';
import {
  badRequest,
  failureResponse,
  notFound,
  parseBody,
  resultResponse,
} from './v2-route-helpers';

const Stage = z.number().int().min(1).max(4);
const Ids = z.array(z.string().min(1));
const Json = z.record(z.string(), z.unknown());
const Bundle = Json;

const TrackABodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('estimate_blinded_bundle'),
    stage: Stage,
    paperIds: Ids.optional(),
    sampleId: z.string().min(1).optional(),
  }),
  z.object({
    action: z.literal('export_blinded_bundle'),
    protocolVersionId: z.string().min(1),
    stage: Stage,
    reviewerSlotId: z.string().min(1),
    paperIds: Ids.optional(),
    sampleId: z.string().min(1).optional(),
    compress: z.boolean().optional(),
    embedPdfs: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('compute_irr'),
    protocolVersionId: z.string().min(1),
    stage: Stage,
    reviewerBundles: z.array(Bundle).min(2),
  }),
  z.object({
    action: z.literal('import_consensus'),
    bundle: Bundle,
    cohortPaperIds: Ids.optional(),
  }),
]);

/** POST: Track A (H >= 2 humans) blinded export, IRR computation, signed consensus import. */
export async function handleTrackA(request: Request, projectId: string): Promise<Response> {
  const ct = request.headers.get('content-type') ?? '';
  let parsedData: z.infer<typeof TrackABodySchema>;
  if (ct.includes('multipart/form-data')) {
    const rawMp = await parseMultipartTrackARequest(request);
    const mpParsed = TrackABodySchema.safeParse(rawMp);
    if (!mpParsed.success) {
      return badRequest(`Invalid Track A multipart payload: ${mpParsed.error.message}`);
    }
    parsedData = mpParsed.data;
  } else {
    const body = await parseBody(request, TrackABodySchema);
    if (!body.ok) return body.response;
    parsedData = body.data;
  }
  const container = await getDefaultContainer();
  const data = parsedData;

  switch (data.action) {
    case 'estimate_blinded_bundle':
      return handleEstimateTrackABundle(container, projectId, data);
    case 'export_blinded_bundle':
      return handleExportTrackABundle(container, projectId, data);
    case 'compute_irr':
      return resultResponse(
        computeTrackAInterRaterAgreement(container, {
          projectId,
          protocolVersionId: data.protocolVersionId,
          stage: data.stage,
          reviewerBundles: data.reviewerBundles,
        })
      );
    case 'import_consensus':
      return resultResponse(
        importSignedTrackAConsensus(container, {
          projectId,
          bundle: data.bundle,
          cohortPaperIds: data.cohortPaperIds,
        }),
        201
      );
  }
}

const Extras = {
  extracted: Json.optional(),
  quality: Json.optional(),
  verifiedQuotes: z.array(QuoteSpanSchema).optional(),
};
const Scope = { protocolVersionId: z.string().min(1), stage: Stage };
const Reviewer = {
  reviewerId: z.string().min(1),
  decision: z.string().min(1),
  rationale: z.string().min(1),
};

const TrackBBodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('calibrate'), ...Scope, ...Reviewer, ...Extras, paperId: z.string().min(1) }),
  z.object({
    action: z.literal('reveal_proposals'),
    ...Scope,
    runGroupId: z.string().min(1),
    reviewerId: z.string().min(1),
    calibrationPaperIds: Ids.min(1),
  }),
  z.object({ action: z.literal('adjudicate'), ...Scope, ...Reviewer, ...Extras, paperId: z.string().min(1) }),
  z.object({
    action: z.literal('sign_off_supervised'),
    ...Scope,
    runGroupId: z.string().min(1),
    mode: TrackBVerificationModeSchema,
    auditedSampleIds: Ids,
    reviewerId: z.string().min(1),
    signOffNote: z.string().min(1),
    cohortPaperIds: Ids,
  }),
]);

/** POST: Track B blind calibration -> reveal -> adjudication -> supervised sign-off. */
export async function handleTrackBAction(request: Request, projectId: string): Promise<Response> {
  const body = await parseBody(request, TrackBBodySchema);
  if (!body.ok) return body.response;
  const container = await getDefaultContainer();
  const data = body.data;

  switch (data.action) {
    case 'calibrate':
      return resultResponse(
        recordTrackBBlindCalibration(container, { ...data, projectId }),
        201
      );
    case 'reveal_proposals':
      return resultResponse(
        revealProposalsAfterCalibration(container, { ...data, projectId })
      );
    case 'adjudicate':
      return resultResponse(
        adjudicateOrVerifyPaperTrackB(container, { ...data, projectId }),
        201
      );
    case 'sign_off_supervised':
      return resultResponse(
        signOffSupervisedUnanimousTrackB(container, { ...data, projectId })
      );
  }
}

const CohortQuerySchema = z.object({
  protocolVersionId: z.string().min(1),
  stage: z.coerce.number().int().min(1).max(4),
});

/**
 * GET: authoritative cohort (`hitl_decisions` only) with provenance counts.
 * AI `llm_proposals` are never returned here; they are only revealed after blind calibration.
 */
export async function handleTrackBCohort(request: Request, projectId: string): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const query = CohortQuerySchema.safeParse({
    protocolVersionId: params.get('protocolVersionId') ?? '',
    stage: params.get('stage') ?? '',
  });
  if (!query.success) {
    return badRequest('protocolVersionId and stage (1-4) query parameters are required.');
  }
  const container = await getDefaultContainer();
  if (!container.projects.findById(projectId)) {
    return notFound(`Project not found (${projectId}).`);
  }
  if (!container.protocols.findById(projectId, query.data.protocolVersionId)) {
    return notFound(`Protocol version not found (${query.data.protocolVersionId}).`);
  }
  const explicit = params.get('cohortPaperIds');
  const cohortPaperIds = explicit
    ? explicit.split(',').map((s) => s.trim()).filter((s) => s.length > 0)
    : container.identification
        .listRecords(projectId)
        .filter((r) => r.canonicalIntoId === null)
        .map((r) => r.id);

  const result = exportAuthoritativeCohort(container, {
    projectId,
    protocolVersionId: query.data.protocolVersionId,
    stage: query.data.stage,
    cohortPaperIds,
  });
  if (!result.ok) return failureResponse(result);
  return Response.json({ ...result.value, cohortSize: cohortPaperIds.length });
}
