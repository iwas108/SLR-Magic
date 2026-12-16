import { PdfishConfigSchema } from '@slr-magic/contracts';
import { z } from 'zod';
import { getDefaultContainer } from '@/infra/container';
import {
  createProject,
  deleteProject,
  listProjects,
  renameProject,
} from '@/application/use-cases/project-use-cases';

const CreateProjectSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  domainContext: z.string().optional(),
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
  const projects = listProjects(container);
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
  projectId: string
): Promise<Response> {
  const container = await getDefaultContainer();
  const result = deleteProject(container, { projectId });
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: 404 });
  }
  return Response.json(result.value);
}
