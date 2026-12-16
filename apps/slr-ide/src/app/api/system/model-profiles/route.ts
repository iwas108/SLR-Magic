import {
  deleteModelProfile,
  listModelProfiles,
  upsertModelProfile,
} from '@/application/use-cases/model-profiles-use-cases';
import { PROVIDER_PRESETS } from '@/domain/llm/model-profile-policy';
import { getDefaultContainer } from '@/infra/container';

export async function GET(): Promise<Response> {
  const container = await getDefaultContainer();
  const profiles = listModelProfiles(container);
  return Response.json({ profiles, presets: PROVIDER_PRESETS });
}

export async function POST(request: Request): Promise<Response> {
  const body: unknown = await request.json().catch(() => null);
  const container = await getDefaultContainer();
  const res = upsertModelProfile(container, body);
  if (!res.ok) {
    return Response.json({ ok: false, error: res.error }, { status: 400 });
  }
  return Response.json({
    ok: true,
    profile: res.value,
    profiles: listModelProfiles(container),
  });
}

export async function DELETE(request: Request): Promise<Response> {
  const url = new URL(request.url);
  let id = url.searchParams.get('id')?.trim() ?? '';
  if (!id) {
    const body = (await request.json().catch(() => null)) as { id?: string } | null;
    id = body?.id?.trim() ?? '';
  }
  if (!id) {
    return Response.json(
      { ok: false, error: 'Model profile ID is required.' },
      { status: 400 }
    );
  }
  const container = await getDefaultContainer();
  const res = deleteModelProfile(container, id);
  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : 400;
    return Response.json({ ok: false, error: res.error }, { status });
  }
  return Response.json({
    ok: true,
    deletedId: res.value.deletedId,
    profiles: listModelProfiles(container),
  });
}
