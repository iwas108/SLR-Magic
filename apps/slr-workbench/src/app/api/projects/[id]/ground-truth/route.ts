import { z } from 'zod';
import type { DomainErrorCode } from '@/domain/shared/result';
import { getDefaultContainer } from '@/infra/container';
import {
  createGroundTruthDataset,
  deleteGroundTruthDataset,
  listGroundTruthDatasets,
  removeGroundTruthItem,
  syncGroundTruthFromHumanDecisions,
  upsertGroundTruthItem,
} from '@/application/use-cases/ground-truth-use-cases';

const StageSchema = z.enum(['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4']);
const SourceSchema = z.enum([
  'MANUAL', 'CSV_IMPORT', 'JSON_IMPORT',
  'TRACK_A_CONSENSUS', 'TRACK_B_CALIBRATION', 'HUMAN_REVIEW_SYNC',
]);

const PostBodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create'),
    name: z.string().min(1),
    description: z.string().optional(),
    stage: StageSchema,
    source: SourceSchema.optional(),
    items: z.array(z.unknown()).optional(),
    csvText: z.string().optional(),
  }),
  z.object({
    action: z.literal('sync_human'),
    name: z.string().optional(),
    stage: StageSchema,
    protocolVersionId: z.string().optional(),
    includeTrackA: z.boolean().optional(),
    includeTrackB: z.boolean().optional(),
    includeReviewDecisions: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('upsert_item'),
    datasetId: z.string().min(1),
    item: z.unknown(),
  }),
  z.object({
    action: z.literal('remove_item'),
    datasetId: z.string().min(1),
    itemId: z.string().min(1),
  }),
  z.object({
    action: z.literal('delete'),
    datasetId: z.string().min(1),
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
  const res = listGroundTruthDatasets(container, projectId);
  if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
  return Response.json({ datasets: res.value });
}

export async function POST(
  request: Request,
  props: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id: projectId } = await props.params;
  const rawBody: unknown = await request.json().catch(() => null);
  const parsed = PostBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid ground-truth request payload.', issues: parsed.error.issues },
      { status: 400 }
    );
  }
  const container = await getDefaultContainer();
  const body = parsed.data;

  if (body.action === 'create') {
    const res = createGroundTruthDataset(container, projectId, body);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json({ dataset: res.value }, { status: 201 });
  }
  if (body.action === 'sync_human') {
    const res = syncGroundTruthFromHumanDecisions(container, projectId, body);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json(res.value, { status: 201 });
  }
  if (body.action === 'upsert_item') {
    const res = upsertGroundTruthItem(container, projectId, body.datasetId, body.item);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json({ dataset: res.value });
  }
  if (body.action === 'remove_item') {
    const res = removeGroundTruthItem(container, projectId, body.datasetId, body.itemId);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json({ dataset: res.value });
  }
  const res = deleteGroundTruthDataset(container, projectId, body.datasetId);
  if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
  return Response.json(res.value);
}
