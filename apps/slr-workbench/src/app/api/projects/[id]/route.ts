import {
  handleDeleteProject,
  handleUpdateProject,
} from '@/api/projects-handlers';

export async function PATCH(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleUpdateProject(request, id);
}

export async function DELETE(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  return handleDeleteProject(id, request);
}
