import { z } from 'zod';
import type { DomainErrorCode } from '@/domain/shared/result';
import { getDefaultContainer } from '@/infra/container';
import { listModelProfiles } from '@/application/use-cases/model-profiles-use-cases';
import { listGroundTruthDatasets } from '@/application/use-cases/ground-truth-use-cases';
import { listEdgeCases } from '@/application/use-cases/edge-case-use-cases';
import {
  deleteConsistencyBenchRun,
  listConsistencyBenchRuns,
  runInterModelMatrixBench,
  runIntraModelStabilityBench,
  type ConsistencyBenchDeps,
} from '@/application/use-cases/consistency-bench-use-cases';
import { runSameClassConsistencyEvaluation } from '@/application/use-cases/model-consistency-use-cases';

const StageSchema = z.enum(['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4']);
const SourceSchema = z.enum(['EDGE_CASES', 'GROUND_TRUTH']);

const PostBodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('run_intra'),
    name: z.string().min(1),
    stage: StageSchema,
    sourceKind: SourceSchema,
    datasetId: z.string().optional(),
    modelProfileId: z.string().min(1),
    repeatCount: z.number().int().min(2).max(10),
    temperatureOverride: z.number().min(0).max(2).optional(),
    maxItems: z.number().int().positive().optional(),
  }),
  z.object({
    action: z.literal('run_inter'),
    name: z.string().min(1),
    stage: StageSchema,
    sourceKind: SourceSchema,
    datasetId: z.string().optional(),
    modelProfileIds: z.array(z.string().min(1)).min(2),
    enforceSamePeerClass: z.boolean().optional(),
    maxItems: z.number().int().positive().optional(),
  }),
  z.object({
    action: z.literal('delete'),
    runId: z.string().min(1),
  }),
  z.object({
    action: z.literal('run_same_class_track_b'),
    protocolVersionId: z.string().min(1),
    stage: z.number().int().min(1).max(4),
    paperIds: z.array(z.string().min(1)).min(1),
    modelProfileIds: z.array(z.string().min(1)).min(2),
    systemPrompt: z.string().min(1),
    responseSchema: z.record(z.string(), z.unknown()),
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
  const runsRes = listConsistencyBenchRuns(container, projectId);
  if (!runsRes.ok) return Response.json({ error: runsRes.error }, { status: mapStatus(runsRes.code) });
  const dsRes = listGroundTruthDatasets(container, projectId);
  const ecRes = listEdgeCases(container, projectId);
  return Response.json({
    runs: runsRes.value,
    modelProfiles: listModelProfiles(container),
    datasets: dsRes.ok ? dsRes.value : [],
    edgeCases: ecRes.ok ? ecRes.value : [],
  });
}

export async function POST(
  request: Request,
  props: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id: projectId } = await props.params;
  const rawBody: unknown = await request.json().catch(() => null);
  const parsed = PostBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json({ error: 'Invalid consistency bench payload.', issues: parsed.error.issues }, { status: 400 });
  }
  const container = await getDefaultContainer();
  const deps: ConsistencyBenchDeps = { ...container, modelRunner: container.modelRouter };
  const body = parsed.data;

  if (body.action === 'run_intra') {
    const res = await runIntraModelStabilityBench(deps, projectId, body);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json({ run: res.value }, { status: 201 });
  }
  if (body.action === 'run_inter') {
    const res = await runInterModelMatrixBench(deps, projectId, body);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json({ run: res.value }, { status: 201 });
  }
  if (body.action === 'run_same_class_track_b') {
    const profiles = listModelProfiles(container).filter((p) => body.modelProfileIds.includes(p.id));
    const res = await runSameClassConsistencyEvaluation(container, { ...body, projectId, profiles });
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json(res.value, { status: 201 });
  }
  const res = deleteConsistencyBenchRun(deps, projectId, body.runId);
  if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
  return Response.json(res.value);
}
