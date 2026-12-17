import {
  handleCreateProject,
  handleListProjects,
} from '@/api/projects-handlers';

export async function GET(): Promise<Response> {
  return handleListProjects();
}

export async function POST(request: Request): Promise<Response> {
  return handleCreateProject(request);
}
