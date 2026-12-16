import { z } from 'zod';
import type { DomainErrorCode } from '@/domain/shared/result';
import { getDefaultContainer } from '@/infra/container';
import { HttpEmbeddingRunner } from '@/infra/llm/embedding-client';
import {
  exportEdgeCasesToGroundTruth,
  harvestEdgeCasesFromProject,
  listEdgeCases,
  pinEdgeCase,
  removeEdgeCase,
  runTrapFinderOnProject,
  type EdgeCaseUseCaseDeps,
} from '@/application/use-cases/edge-case-use-cases';

const StageSchema = z.enum(['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4']);

const PostBodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('pin'),
    item: z.unknown(),
  }),
  z.object({
    action: z.literal('remove'),
    edgeCaseId: z.string().min(1),
  }),
  z.object({
    action: z.literal('harvest'),
    stage: StageSchema,
  }),
  z.object({
    action: z.literal('export_ground_truth'),
    stage: StageSchema,
    name: z.string().optional(),
  }),
  z.object({
    action: z.literal('find_traps'),
    stage: StageSchema,
    datasetId: z.string().optional(),
    embeddingProfileId: z.string().optional(),
    limit: z.number().int().positive().optional(),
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
  const res = listEdgeCases(container, projectId);
  if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
  return Response.json({ edgeCases: res.value });
}

export async function POST(
  request: Request,
  props: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id: projectId } = await props.params;
  const rawBody: unknown = await request.json().catch(() => null);
  const parsed = PostBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json({ error: 'Invalid edge-case request payload.', issues: parsed.error.issues }, { status: 400 });
  }
  const container = await getDefaultContainer();
  const deps: EdgeCaseUseCaseDeps = {
    ...container,
    embeddingRunner: new HttpEmbeddingRunner(container.vaultSession),
  };
  const body = parsed.data;

  if (body.action === 'pin') {
    const res = pinEdgeCase(deps, projectId, body.item);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json({ edgeCases: res.value }, { status: 201 });
  }
  if (body.action === 'remove') {
    const res = removeEdgeCase(deps, projectId, body.edgeCaseId);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json({ edgeCases: res.value });
  }
  if (body.action === 'harvest') {
    const res = harvestEdgeCasesFromProject(deps, projectId, { stage: body.stage });
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json(res.value);
  }
  if (body.action === 'export_ground_truth') {
    const res = exportEdgeCasesToGroundTruth(deps, projectId, body);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json({ dataset: res.value }, { status: 201 });
  }
  const res = await runTrapFinderOnProject(deps, projectId, body);
  if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
  return Response.json(res.value);
}
