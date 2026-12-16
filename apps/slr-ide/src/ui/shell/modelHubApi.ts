import type { ModelProfile } from '@slr-magic/contracts';
import type { ModelProfileTestResult } from '@/domain/llm/model-hub-types';

export async function fetchModelProfiles(): Promise<ModelProfile[] | null> {
  const res = await fetch('/api/system/model-profiles');
  if (!res.ok) return null;
  const data = (await res.json()) as { profiles?: ModelProfile[] };
  return data.profiles ?? [];
}

export async function saveModelProfile(draft: Record<string, unknown>): Promise<{
  ok: boolean;
  profile?: ModelProfile;
  profiles?: ModelProfile[];
  error?: string;
}> {
  const res = await fetch('/api/system/model-profiles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(draft),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    profile?: ModelProfile;
    profiles?: ModelProfile[];
    error?: string;
  };
  return {
    ok: Boolean(res.ok && data.ok && data.profile),
    profile: data.profile,
    profiles: data.profiles,
    error: data.error,
  };
}

export async function testDraftModelProfile(draft: Record<string, unknown>): Promise<{
  result?: ModelProfileTestResult;
  error?: string;
}> {
  const res = await fetch('/api/system/models/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile: draft }),
  });
  return (await res.json()) as { result?: ModelProfileTestResult; error?: string };
}

export async function deleteModelProfile(id: string): Promise<{
  ok: boolean;
  profiles?: ModelProfile[];
  error?: string;
}> {
  const res = await fetch(`/api/system/model-profiles?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  const data = (await res.json()) as {
    ok?: boolean;
    profiles?: ModelProfile[];
    error?: string;
  };
  return {
    ok: Boolean(res.ok && data.ok),
    profiles: data.profiles,
    error: data.error,
  };
}
