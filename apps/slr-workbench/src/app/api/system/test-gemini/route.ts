import crypto from 'node:crypto';
import { getDefaultContainer } from '@/infra/container';
import { generateUlid } from '@/domain/shared/ulid';
import {
  evaluateWorkerLiveness,
  type WorkerHeartbeat,
} from '@/domain/worker/heartbeat';

export async function POST(request: Request): Promise<Response> {
  const container = await getDefaultContainer();
  const heartbeat = container.appSettings.get<WorkerHeartbeat>('worker.heartbeat');
  const workerStatus = evaluateWorkerLiveness(heartbeat, Date.now());
  if (!workerStatus.online) {
    return Response.json(
      { error: 'Start the worker first', stage: 'offline' },
      { status: 400 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    modelId?: string;
    serviceTier?: 'standard' | 'flex';
    thinkingLevel?: 'OFF' | 'LOW' | 'MEDIUM' | 'HIGH';
  };
  const modelId =
    body.modelId || container.screening.listLatestApiModels()[0]?.modelId;
  if (!modelId) {
    return Response.json(
      { error: 'No model specified or available', stage: 'count' },
      { status: 400 }
    );
  }
  const serviceTier = body.serviceTier === 'flex' ? 'flex' : 'standard';
  const thinkingLevel = body.thinkingLevel ?? 'HIGH';

  const req = container.geminiRequests.enqueueRequest({
    id: generateUlid(Date.now(), crypto.randomBytes(10)),
    kind: 'CONNECTION_TEST',
    payloadJson: JSON.stringify({ modelId, serviceTier, thinkingLevel }),
    createdAt: container.clock.nowIso(),
  });

  return Response.json({ ok: true, requestId: req.id });
}

export async function GET(): Promise<Response> {
  const container = await getDefaultContainer();
  const tests = container.screening.listRecentConnectionTests(5);
  return Response.json({ tests });
}
