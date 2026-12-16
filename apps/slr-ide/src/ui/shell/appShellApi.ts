import type { SystemStatusUiDto } from '@/ui/types';

export async function fetchSystemStatus(): Promise<SystemStatusUiDto | null> {
  const res = await fetch('/api/system/status');
  if (!res.ok) return null;
  return (await res.json()) as SystemStatusUiDto;
}

export async function patchSystemTheme(theme: 'light' | 'dark'): Promise<void> {
  await fetch('/api/system/status', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ theme }),
  });
}

export async function controlBackgroundWorker(action: 'start' | 'restart' | 'stop'): Promise<{
  ok: boolean;
  error?: string;
}> {
  if (action === 'stop') {
    const res = await fetch('/api/system/worker', { method: 'DELETE' });
    return { ok: res.ok };
  }
  const res = await fetch('/api/system/worker', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  });
  if (res.ok) return { ok: true };
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  return { ok: false, error: data.error };
}
