import { getDefaultContainer } from '@/infra/container';
import { workerProcessManager } from '@/infra/worker/worker-process-manager';

export async function POST(req: Request): Promise<Response> {
  const container = await getDefaultContainer();
  const secrets = container.vaultSession.getUnlockedSecrets();
  let action = 'start';
  try {
    const body = (await req.json()) as { action?: string } | null;
    if (body?.action === 'restart') {
      action = 'restart';
    }
  } catch {
    // Body is optional
  }

  const res =
    action === 'restart'
      ? await workerProcessManager.restartWorker(secrets, container)
      : workerProcessManager.startWorker(secrets, container);

  if (!res.ok) {
    return Response.json({ ok: false, error: res.error ?? 'Failed to start worker.' }, { status: 400 });
  }
  return Response.json({ ok: true, pid: res.pid });
}

export async function DELETE(): Promise<Response> {
  const container = await getDefaultContainer();
  workerProcessManager.stopWorker(container);
  return Response.json({ ok: true });
}
