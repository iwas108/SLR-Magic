import {
  applyHumanCodingExactMappings,
  previewHumanCodingMigration,
} from '@/application/use-cases/coding-human-migration-use-cases';
import { getDefaultContainer } from '@/infra/container';
import { z } from 'zod';

const PostMigrationSchema = z.object({
  action: z.literal('apply'),
  recordIds: z.array(z.string().min(1)).optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  const container = await getDefaultContainer();
  const project = container.projects.findById(id);
  if (!project) {
    return Response.json({ error: `Project ${id} not found.` }, { status: 404 });
  }
  const preview = previewHumanCodingMigration(container, id);
  return Response.json(preview, { status: 200 });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id } = await context.params;
  const raw: unknown = await request.json().catch(() => null);
  const parsed = PostMigrationSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid migration request body' },
      { status: 400 }
    );
  }
  const container = await getDefaultContainer();
  const project = container.projects.findById(id);
  if (!project) {
    return Response.json({ error: `Project ${id} not found.` }, { status: 404 });
  }
  try {
    const result = applyHumanCodingExactMappings(container, id, parsed.data.recordIds);
    return Response.json(result, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ error: message }, { status: 400 });
  }
}
