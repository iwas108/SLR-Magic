import { z } from 'zod';
import type { DomainErrorCode } from '@/domain/shared/result';
import { getDefaultContainer } from '@/infra/container';
import {
  drawRollingQcBatch,
  getRollingQcState,
  promoteRollingQcFalseNegative,
  recordRollingQcReview,
  updateRollingQcConfig,
} from '@/application/use-cases/rolling-qc-use-cases';

const StageSchema = z.enum(['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4']);

const PostBodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update_config'),
    config: z.unknown(),
  }),
  z.object({
    action: z.literal('draw_batch'),
    stage: StageSchema,
    sampleSize: z.number().int().positive().optional(),
    seed: z.string().optional(),
    excludeAlreadySampled: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('record_review'),
    batchId: z.string().min(1),
    recordId: z.string().min(1),
    humanDecision: z.enum(['INCLUDE', 'EXCLUDE']),
    humanRationale: z.string().optional(),
  }),
  z.object({
    action: z.literal('promote_fn'),
    batchId: z.string().min(1),
    recordId: z.string().min(1),
    rationale: z.string().optional(),
  }),
]);

function mapStatus(code: DomainErrorCode): number {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'CONFLICT') return 409;
  if (code === 'UNAUTHORIZED') return 401;
  return 400;
}

export async function GET(
  _request: Request,
  props: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id: projectId } = await props.params;
  const container = await getDefaultContainer();
  const res = getRollingQcState(container, projectId);
  if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
  return Response.json(res.value);
}

export async function POST(
  request: Request,
  props: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id: projectId } = await props.params;
  const rawBody: unknown = await request.json().catch(() => null);
  const parsed = PostBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json({ error: 'Invalid Rolling QC request payload.', issues: parsed.error.issues }, { status: 400 });
  }
  const container = await getDefaultContainer();
  const body = parsed.data;

  if (body.action === 'update_config') {
    const res = updateRollingQcConfig(container, projectId, body.config);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json({ config: res.value });
  }
  if (body.action === 'draw_batch') {
    const res = drawRollingQcBatch(container, projectId, body);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json(res.value, { status: 201 });
  }
  if (body.action === 'record_review') {
    const res = recordRollingQcReview(container, projectId, body.batchId, body);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json(res.value);
  }
  const res = promoteRollingQcFalseNegative(container, projectId, body.batchId, body.recordId, body.rationale);
  if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
  return Response.json(res.value, { status: 201 });
}
