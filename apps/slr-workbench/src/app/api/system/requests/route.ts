import crypto from 'node:crypto';
import { getDefaultContainer } from '@/infra/container';
import { generateUlid } from '@/domain/shared/ulid';
import {
  evaluateWorkerLiveness,
  type WorkerHeartbeat,
} from '@/domain/worker/heartbeat';
import type { GeminiRequestKind } from '@/domain/worker/gemini-requests-types';

export async function POST(request: Request): Promise<Response> {
  const container = await getDefaultContainer();
  const heartbeat = container.appSettings.get<WorkerHeartbeat>('worker.heartbeat');
  const workerStatus = evaluateWorkerLiveness(heartbeat, Date.now());

  if (!workerStatus.online) {
    return Response.json(
      { ok: false, error: 'Start the worker first' },
      { status: 400 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    kind?: GeminiRequestKind;
    projectId?: string | null;
    payload?: Record<string, unknown>;
  };

  if (!body.kind || !body.payload) {
    return Response.json(
      { ok: false, error: 'Missing kind or payload.' },
      { status: 400 }
    );
  }

  const reqRecord = container.geminiRequests.enqueueRequest({
    id: generateUlid(Date.now(), crypto.randomBytes(10)),
    projectId: body.projectId ?? null,
    kind: body.kind,
    payloadJson: JSON.stringify(body.payload),
    createdAt: container.clock.nowIso(),
  });

  return Response.json({ ok: true, request: reqRecord }, { status: 201 });
}

export async function GET(request: Request): Promise<Response> {
  const container = await getDefaultContainer();
  const url = new URL(request.url);
  const id = url.searchParams.get('id');
  const projectId = url.searchParams.get('projectId');

  if (id) {
    const record = container.geminiRequests.getRequest(id);
    if (!record) {
      return Response.json({ ok: false, error: 'Request not found' }, { status: 404 });
    }
    return Response.json({ ok: true, request: record });
  }

  if (projectId) {
    const activeOnly = url.searchParams.get('activeOnly') === 'true';
    const records = activeOnly
      ? container.geminiRequests.listActiveRequestsByProject(projectId)
      : container.geminiRequests.listRequestsByProject(projectId);
    return Response.json({ ok: true, requests: records });
  }

  return Response.json({ ok: false, error: 'Missing id or projectId' }, { status: 400 });
}
