import { z } from 'zod';
import { getModelProfileById } from '@/application/use-cases/model-profiles-use-cases';
import { validateModelProfileInput } from '@/domain/llm/model-profile-policy';
import { getDefaultContainer } from '@/infra/container';

const TestModelRequestSchema = z.object({
  profileId: z.string().trim().optional(),
  profile: z.record(z.string(), z.unknown()).optional(),
  samplePrompt: z.string().optional(),
  systemPrompt: z.string().optional(),
  responseSchema: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(request: Request): Promise<Response> {
  const raw: unknown = await request.json().catch(() => null);
  const parsed = TestModelRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: 'Invalid model test payload.' },
      { status: 400 }
    );
  }

  const container = await getDefaultContainer();
  let resolvedProfile = parsed.data.profileId
    ? getModelProfileById(container, parsed.data.profileId)
    : null;

  if (!resolvedProfile && parsed.data.profile) {
    const validated = validateModelProfileInput(parsed.data.profile, 'draft-test');
    if (!validated.ok) {
      return Response.json({ ok: false, error: validated.error }, { status: 400 });
    }
    resolvedProfile = validated.value;
  }

  if (!resolvedProfile) {
    return Response.json(
      { ok: false, error: 'Provide a valid profileId or inline profile to test.' },
      { status: 404 }
    );
  }

  const result = await container.modelRouter.testModelProfile({
    profile: resolvedProfile,
    samplePrompt: parsed.data.samplePrompt,
    systemPrompt: parsed.data.systemPrompt,
    responseSchema: parsed.data.responseSchema,
  });

  return Response.json({ ok: result.ok, result });
}
