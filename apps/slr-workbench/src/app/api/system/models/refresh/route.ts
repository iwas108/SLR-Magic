import crypto from 'node:crypto';
import { getDefaultContainer } from '@/infra/container';
import { generateUlid } from '@/domain/shared/ulid';
import {
  evaluateWorkerLiveness,
  type WorkerHeartbeat,
} from '@/domain/worker/heartbeat';

export async function POST(): Promise<Response> {
  const container = await getDefaultContainer();
  const heartbeat = container.appSettings.get<WorkerHeartbeat>('worker.heartbeat');
  const workerStatus = evaluateWorkerLiveness(heartbeat, Date.now());
  if (!workerStatus.online) {
    return Response.json({ error: 'Start the worker first' }, { status: 400 });
  }

  const req = container.geminiRequests.enqueueRequest({
    id: generateUlid(Date.now(), crypto.randomBytes(10)),
    kind: 'REFRESH_MODELS',
    payloadJson: JSON.stringify({}),
    createdAt: container.clock.nowIso(),
  });

  return Response.json({ ok: true, requestId: req.id });
}
