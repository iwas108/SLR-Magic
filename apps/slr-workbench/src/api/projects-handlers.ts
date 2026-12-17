import { PdfishConfigSchema } from '@slr-magic/contracts';
import { z } from 'zod';
import { getDefaultContainer } from '@/infra/container';
import {
  createProject,
  deleteProject,
  listProjectsWithSummary,
  renameProject,
} from '@/application/use-cases/project-use-cases';
import { createProtocolFromStarterTemplate } from '@/application/use-cases/custom-protocol-use-cases';
import type { StarterTemplateId } from '@/domain/protocol/protocol-starter-templates';

const CreateProjectSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  domainContext: z.string().optional(),
  starterTemplateId: z.enum(['blank_generic', 'pico_clinical', 'cs_engineering', 'social_science', 'legacy_docs_seed']).optional(),
  pdfishConfig: PdfishConfigSchema.optional(),
  hostingMode: z.enum(['loopback', 'lan']).optional(),
});

const UpdateProjectSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  domainContext: z.string().optional(),
  pdfishConfig: PdfishConfigSchema.optional(),
  hostingMode: z.enum(['loopback', 'lan']).optional(),
});

export async function handleListProjects(): Promise<Response> {
  const container = await getDefaultContainer();
  const projects = listProjectsWithSummary(container);
  return Response.json({ projects });
}

export async function handleCreateProject(request: Request): Promise<Response> {
  const raw: unknown = await request.json().catch(() => null);
  const parsed = CreateProjectSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid request body: project name is required.' },
      { status: 400 }
    );
  }

  const container = await getDefaultContainer();
  const result = createProject(container, parsed.data);
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: 400 });
  }
  if (parsed.data.starterTemplateId) {
    createProtocolFromStarterTemplate(container, result.value.id, {
      templateId: parsed.data.starterTemplateId as StarterTemplateId,
      domainContext: parsed.data.domainContext,
    });
  }
  return Response.json({ project: result.value }, { status: 201 });
}

export async function handleUpdateProject(
  request: Request,
  projectId: string
): Promise<Response> {
  const raw: unknown = await request.json().catch(() => null);
  const parsed = UpdateProjectSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid request body: project name is required.' },
      { status: 400 }
    );
  }

  const container = await getDefaultContainer();
  const result = renameProject(container, {
    projectId,
    name: parsed.data.name,
    description: parsed.data.description,
    domainContext: parsed.data.domainContext,
    pdfishConfig: parsed.data.pdfishConfig,
    hostingMode: parsed.data.hostingMode,
  });
  if (!result.ok) {
    const status = result.error.includes('not found') ? 404 : 400;
    return Response.json({ error: result.error }, { status });
  }
  return Response.json({ project: result.value });
}

export async function handleDeleteProject(
  projectId: string,
  request?: Request
): Promise<Response> {
  const container = await getDefaultContainer();
  const deleteLocalPdfs = request
    ? new URL(request.url).searchParams.get('deleteLocalPdfs') === '1'
    : false;
  const result = deleteProject(container, { projectId, deleteLocalPdfs });
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: 404 });
  }
  return Response.json(result.value);
}
