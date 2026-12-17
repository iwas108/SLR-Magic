import { z } from 'zod';
import type { DomainErrorCode } from '@/domain/shared/result';
import { getDefaultContainer } from '@/infra/container';
import { listModelProfiles } from '@/application/use-cases/model-profiles-use-cases';
import {
  addPromptLabCandidate,
  createPromptLabExperiment,
  deletePromptLabExperiment,
  listPromptLabExperiments,
  promotePromptLabCandidateToProtocol,
  type PromptLabUseCaseDeps,
} from '@/application/use-cases/prompt-lab-use-cases';
import {
  evaluatePromptLabCandidate,
  runPromptLabCriticLoop,
} from '@/application/use-cases/prompt-lab-critic-use-cases';

const StageSchema = z.enum(['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4']);

const PostBodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create_experiment'),
    name: z.string().min(1),
    stage: StageSchema,
    groundTruthDatasetId: z.string().min(1),
    protocolVersionId: z.string().optional(),
  }),
  z.object({
    action: z.literal('add_candidate'),
    experimentId: z.string().min(1),
    label: z.string().min(1),
    systemPrompt: z.string().min(1),
    userPrompt: z.string().min(1),
    parentVersionId: z.string().nullable().optional(),
  }),
  z.object({
    action: z.literal('evaluate'),
    experimentId: z.string().min(1),
    candidateId: z.string().min(1),
    modelProfileId: z.string().min(1),
    maxItems: z.number().int().positive().optional(),
    splitMode: z.enum(['ALL', 'TRAIN', 'HOLDOUT']).optional(),
  }),
  z.object({
    action: z.literal('critic_loop'),
    experimentId: z.string().min(1),
    baseCandidateId: z.string().min(1),
    evaluatorProfileId: z.string().min(1),
    criticProfileId: z.string().optional(),
    config: z.unknown().optional(),
    maxItems: z.number().int().positive().optional(),
    splitMode: z.enum(['ALL', 'TRAIN', 'HOLDOUT']).optional(),
  }),
  z.object({
    action: z.literal('promote'),
    experimentId: z.string().min(1),
    candidateId: z.string().min(1),
    changeNote: z.string().optional(),
    bumpKind: z.enum(['patch', 'minor', 'major']).optional(),
  }),
  z.object({
    action: z.literal('delete_experiment'),
    experimentId: z.string().min(1),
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
  const res = listPromptLabExperiments(container, projectId);
  if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
  const protocolVersions = container.protocols.listByProject(projectId).map((v) => ({
    id: v.id,
    semver: v.semver,
    status: v.status,
  }));
  return Response.json({
    experiments: res.value,
    modelProfiles: listModelProfiles(container),
    protocolVersions,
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
    return Response.json(
      { error: 'Invalid Prompt Lab request payload.', issues: parsed.error.issues },
      { status: 400 }
    );
  }
  const container = await getDefaultContainer();
  const deps: PromptLabUseCaseDeps = { ...container, modelRunner: container.modelRouter };
  const body = parsed.data;

  if (body.action === 'create_experiment') {
    const res = createPromptLabExperiment(deps, projectId, body);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json({ experiment: res.value }, { status: 201 });
  }
  if (body.action === 'add_candidate') {
    const res = addPromptLabCandidate(deps, projectId, body.experimentId, body);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json({ experiment: res.value });
  }
  if (body.action === 'evaluate') {
    const res = await evaluatePromptLabCandidate(deps, projectId, body.experimentId, body);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json(res.value);
  }
  if (body.action === 'critic_loop') {
    const res = await runPromptLabCriticLoop(deps, projectId, body.experimentId, body);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json(res.value);
  }
  if (body.action === 'promote') {
    const res = promotePromptLabCandidateToProtocol(deps, projectId, body.experimentId, body);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
    return Response.json(res.value);
  }
  const res = deletePromptLabExperiment(deps, projectId, body.experimentId);
  if (!res.ok) return Response.json({ error: res.error }, { status: mapStatus(res.code) });
  return Response.json(res.value);
}
