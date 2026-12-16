import { z } from 'zod';
import {
  getProjectWorkflowConfig,
  updateProjectWorkflowConfig,
} from '@/application/use-cases/project-workflow-use-cases';
import { STARTER_TEMPLATE_SUMMARIES } from '@/domain/protocol/protocol-starter-templates';
import { getDefaultContainer } from '@/infra/container';

const UpdateWorkflowConfigSchema = z.object({
  reviewType: z
    .enum(['SYSTEMATIC_REVIEW', 'SCOPING_REVIEW', 'RAPID_REVIEW', 'MAPPING_STUDY'])
    .optional(),
  domainContext: z.string().optional(),
  enabledStages: z
    .object({
      stage1: z.boolean().optional(),
      stage2: z.boolean().optional(),
      stage3: z.boolean().optional(),
      stage4: z.boolean().optional(),
      snowballing: z.boolean().optional(),
    })
    .optional(),
  researchQuestions: z
    .array(
      z.object({
        id: z.string(),
        text: z.string(),
      })
    )
    .optional(),
  starterTemplateId: z.string().optional(),
});

export async function GET(
  _request: Request,
  props: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await props.params;
  const container = await getDefaultContainer();
  const res = getProjectWorkflowConfig(container, id);
  if (!res.ok) {
    return Response.json({ error: res.error }, { status: 404 });
  }
  return Response.json({
    config: res.value,
    templates: STARTER_TEMPLATE_SUMMARIES,
  });
}

export async function PATCH(
  request: Request,
  props: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await props.params;
  const raw: unknown = await request.json().catch(() => null);
  const parsed = UpdateWorkflowConfigSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid project workflow configuration payload.' },
      { status: 400 }
    );
  }
  const container = await getDefaultContainer();
  const res = updateProjectWorkflowConfig(container, id, parsed.data);
  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : 400;
    return Response.json({ error: res.error }, { status });
  }
  return Response.json({ ok: true, config: res.value });
}
